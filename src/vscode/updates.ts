import * as vscode from "vscode";
import { promises as fs } from "node:fs";
import path from "node:path";
import { loadTranslationPack } from "../core/translation";
import { rulesHash } from "../core/scanner";
import { replaceFileInBatches } from "../core/replacement";
import { TOOL_VERSION } from "../core/constants";
import { detectLatestExtension } from "../core/detector";
import { findLatestBackup, finalizeBackup, readTranslationSource } from "../core/backup";
import { sha256, sha256File, writeFileAtomic, writeJson } from "../utils/storage";
import { configuration, offlineOnly, runtimeOptions, setCatalog } from "./configuration";
import { isRestored, runManualPatch } from "./automation";
import { outputChannel, reloadPages } from "./ui";
import { refreshPatchStatus } from "./status-bar";

const repo = "shanjiancaofu/claude-code-vscode-zh-cn";
const interval = 6 * 60 * 60 * 1000;
const key = "zhCN.catalog";
interface Cache { version: string; hash: string; engine: string }
let busy = false;

function newer(a: string, b: string): boolean {
  return /^\d+\.\d+\.\d+$/.test(a) && a.localeCompare(b, "en", { numeric: true }) > 0;
}

async function download(url: string): Promise<unknown> {
  if (offlineOnly()) throw new Error("仅使用内置词库，联网检查已停用。");
  const response = await fetch(url, { signal: AbortSignal.timeout(15000), redirect: "error" });
  if (!response.ok || !response.body) throw new Error(`下载失败 HTTP ${response.status}`);
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > 4 * 1024 * 1024) {
      await reader.cancel();
      throw new Error("更新文件超过 4 MB");
    }
    chunks.push(value);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

function cachePath(context: vscode.ExtensionContext, hash: string): string {
  if (!/^[a-f0-9]{64}$/.test(hash)) throw new Error("词库缓存标识无效");
  return path.join(context.globalStorageUri.fsPath, "translations", hash + ".json");
}

export async function showChangelog(context: vscode.ExtensionContext): Promise<void> {
  const file = vscode.Uri.joinPath(context.extensionUri, "CHANGELOG.md");
  const uri = await fs.access(file.fsPath).then(() => file, () => vscode.Uri.joinPath(context.extensionUri, "changelog.md"));
  await vscode.commands.executeCommand("markdown.showPreview", uri);
}

async function switchCatalog(context: vscode.ExtensionContext, next?: Cache): Promise<boolean> {
  const file = next && cachePath(context, next.hash);
  const pack = await loadTranslationPack(file);
  if (next && (offlineOnly() || sha256(JSON.stringify(pack)) !== next.hash)) {
    throw new Error("在线词库已停用或校验失败。");
  }
  const options = runtimeOptions();
  const target = !isRestored(context) && options.createBackup
    ? await detectLatestExtension(options.targetPath).catch(() => undefined) : undefined;
  const backup = target && await findLatestBackup(target);
  const entry = backup?.manifest.files.find(item => item.relativePath === "webview/index.js");
  let changed = false;
  if (target && backup && entry) {
    const live = path.join(target.path, entry.relativePath);
    const previous = await fs.readFile(live);
    if (sha256(previous) !== entry.sha256After) throw new Error("页面文件与备份记录不匹配，已停止更新。");
    const source = await readTranslationSource(target, "webview/index.js");
    const pipeline = { preRules: options.preTranslationRules, postRules: options.postTranslationRules };
    const result = await replaceFileInBatches(entry.relativePath, source, pack, pipeline, () => {});
    const hash = sha256(result.content);
    changed = hash !== entry.sha256After;
    const oldManifest = structuredClone(backup.manifest);
    if (next && offlineOnly()) throw new Error("已切换到离线模式。");
    if (await sha256File(live) !== entry.sha256After) throw new Error("扫描期间页面发生变化，请重试。");
    if (changed) await writeFileAtomic(live, result.content);
    try {
      entry.sha256After = hash;
      entry.replacementCount = result.count;
      backup.manifest.rulesHash = rulesHash(pack, pipeline);
      await finalizeBackup(backup);
      await context.globalState.update(key, next);
    } catch (error) {
      if (changed && await sha256File(live) === hash) await writeFileAtomic(live, previous);
      await finalizeBackup({ ...backup, manifest: oldManifest });
      throw error;
    }
  } else await context.globalState.update(key, next);
  setCatalog(next ? pack : undefined);
  await refreshPatchStatus();
  if (changed && configuration().get("autoReloadWebviews", true)) await reloadPages();
  return changed;
}

async function updateCatalog(context: vscode.ExtensionContext, quiet: boolean): Promise<string> {
  const raw = await download(`https://raw.githubusercontent.com/${repo}/main/translations/zh-CN.json`)
    .catch(() => download(`https://cdn.jsdelivr.net/gh/${repo}@main/translations/zh-CN.json`));
  const remote = raw as { locale?: string; meta?: { version?: string; targetExtension?: string; minExtensionVersion?: string }; ui?: Record<string, unknown> };
  if (remote?.locale !== "zh-CN" || remote.meta?.targetExtension !== "anthropic.claude-code" ||
      typeof remote.meta.version !== "string" || !/^\d+\.\d+\.\d+$/.test(remote.meta.version) ||
      !remote.ui || typeof remote.ui !== "object" || Array.isArray(remote.ui)) throw new Error("在线词库格式无效");
  const version = remote.meta.version;
  const minimum = remote.meta.minExtensionVersion;
  if (minimum !== undefined && (typeof minimum !== "string" || !/^\d+\.\d+\.\d+$/.test(minimum) || newer(minimum, TOOL_VERSION))) {
    throw new Error("此词库需要更新汉化插件");
  }
  const pack = await loadTranslationPack();
  const current = context.globalState.get<Cache>(key);
  if (!newer(version, current?.version ?? pack.meta.version)) return "简体中文词库已是最新。";
  // Online data may supply plain labels only. Never load remote code fragments or regexes.
  const overrides = new Map<string, string>();
  for (const [source, target] of Object.entries(remote.ui)) {
    if (typeof target !== "string" || !target.trim() || !source.trim()) throw new Error("在线词条无效");
    if (!/[\p{Script=Han}]/u.test(target) || /[\r\n`{}]/.test(source + target) ||
        source.length > 500 || target.length > 1000 || source in Object.prototype) continue;
    if (pack.skippedUi?.some(rule => !rule.regex && [source, JSON.stringify(source)].includes(rule.original))) continue;
    if (pack.ui[source] === target) continue;
    overrides.set(JSON.stringify(source), JSON.stringify(target));
    pack.ui[source] = target;
  }
  if (!overrides.size && !current) return "没有适用的固定文案更新。";
  for (const rule of pack.uiRules ?? []) {
    if (!rule.regex) rule.chinese = overrides.get(rule.original) ?? rule.chinese;
  }
  if (!quiet && await vscode.window.showInformationMessage(`发现简体中文词库 ${version}，切换到新版？`, "应用") !== "应用") return "已取消词库更新。";
  if (quiet && !configuration().get("autoUpdateTranslations", false)) return "已关闭自动更新。";
  pack.meta.version = version;
  const hash = sha256(JSON.stringify(pack));
  const file = cachePath(context, hash);
  await writeJson(file, pack);
  await loadTranslationPack(file);
  const changed = await switchCatalog(context, { version, hash, engine: TOOL_VERSION });
  return `已切换到简体中文词库 ${version}。${changed ? "已更新页面文件。" : "当前页面文件未修改。"}`;
}

export async function checkUpdates(context: vscode.ExtensionContext, quiet: boolean): Promise<void> {
  if (offlineOnly()) {
    if (!quiet) await vscode.window.showInformationMessage("正在使用内置词库。需要联网检查时，请先关闭「仅使用内置词库」。");
    return;
  }
  if (busy) return;
  busy = true;
  try {
    if (quiet) await context.globalState.update("zhCN.lastCheck", Date.now());
    const messages: string[] = [];
    let releaseUrl: vscode.Uri | undefined;
    if (!quiet) {
      try {
        const release = await download(`https://api.github.com/repos/${repo}/releases/latest`) as { tag_name: string };
        const version = release.tag_name.replace(/^v/, "");
        if (newer(version, TOOL_VERSION)) {
          releaseUrl = vscode.Uri.parse(`https://github.com/${repo}/releases/latest`);
          messages.push(`发现插件新版 ${version}。`);
        } else messages.push("未发现更新的插件版本。");
      } catch (error) { messages.push(`插件检查失败：${String(error)}`); }
    }
    try {
      await runManualPatch(async () => { messages.push(await updateCatalog(context, quiet)); });
    } catch (error) {
      if (quiet) throw error;
      messages.push(`词库更新失败：${String(error)}`);
    }
    if (!quiet) {
      const choice = await vscode.window.showInformationMessage(messages.join(" ") || "正在处理其他任务，请稍后再试。", ...(releaseUrl ? ["查看新版"] : []));
      if (choice && releaseUrl) await vscode.env.openExternal(releaseUrl);
    }
  } finally { busy = false; }
}

export async function resetCatalog(context: vscode.ExtensionContext): Promise<void> {
  if (await vscode.window.showWarningMessage("恢复内置词库并关闭自动词库更新？", { modal: true }, "恢复") !== "恢复") return;
  await runManualPatch(async () => {
    await switchCatalog(context);
    await configuration().update("autoUpdateTranslations", false, vscode.ConfigurationTarget.Global);
    void vscode.window.showInformationMessage("已恢复内置词库。");
  });
}

export async function initializeUpdates(context: vscode.ExtensionContext): Promise<void> {
  setCatalog();
  const cached = context.globalState.get<Cache>(key);
  if (cached && offlineOnly()) {
    try {
      await switchCatalog(context);
    } catch (error) {
      outputChannel().appendLine(`离线模式已启用，重建页面失败：${String(error)}`);
    }
  } else if (cached) {
    try {
      const file = cachePath(context, cached.hash);
      const pack = await loadTranslationPack(file);
      if (cached.engine !== TOOL_VERSION || cached.version !== pack.meta.version || sha256(JSON.stringify(pack)) !== cached.hash) {
        throw new Error("缓存不兼容或已损坏");
      }
      setCatalog(pack);
    } catch (error) {
      outputChannel().appendLine(`已切回内置词库：${String(error)}`);
      await switchCatalog(context).catch(error => outputChannel().appendLine(String(error)));
    }
  }
  const previous = context.globalState.get<string>("zhCN.version");
  await context.globalState.update("zhCN.version", TOOL_VERSION);
  if (previous && newer(TOOL_VERSION, previous) && configuration().get("showChangelogOnUpdate", true)) {
    void vscode.window.showInformationMessage(`Claude Code 汉化已升级至 ${TOOL_VERSION}。`, "查看更新日志")
      .then(choice => choice ? showChangelog(context) : undefined);
  }
  const check = () => {
    if (!offlineOnly() && configuration().get("autoUpdateTranslations", false) &&
        Date.now() - context.globalState.get<number>("zhCN.lastCheck", 0) >= interval) {
      void checkUpdates(context, true).catch(error => outputChannel().appendLine(String(error)));
    }
  };
  context.subscriptions.push(vscode.workspace.onDidChangeConfiguration(event => {
    if (!event.affectsConfiguration("claudeCodeZhCnPatch.offlineOnly") || !offlineOnly()) return;
    setCatalog();
    void runManualPatch(async () => {
      if (offlineOnly() && context.globalState.get(key)) await switchCatalog(context);
    }).catch(error => {
      void vscode.window.showWarningMessage(`已使用内置词库，页面重建失败：${String(error)}`);
    });
  }));
  const timer = setInterval(check, 60000);
  const startup = setTimeout(check, 10000);
  context.subscriptions.push({ dispose: () => { clearInterval(timer); clearTimeout(startup); } });
}

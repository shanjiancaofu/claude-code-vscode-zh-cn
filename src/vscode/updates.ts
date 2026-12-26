import * as vscode from "vscode";
import { promises as fs } from "node:fs";
import path from "node:path";
import { loadTranslationPack } from "../core/translation";
import { authenticateCatalog, rebuildCatalog } from "../core/catalog-update";
import { TOOL_VERSION } from "../core/constants";
import { detectLatestExtension } from "../core/detector";
import { sha256, writeJson } from "../utils/storage";
import { configuration, offlineOnly, runtimeOptions, setCatalog } from "./configuration";
import { isRestored, runManualPatch } from "./automation";
import { outputChannel, refreshAfterPatch } from "./ui";
import { refreshPatchStatus } from "./status-bar";

const repo = "shanjiancaofu/claude-code-vscode-zh-cn";
const interval = 6 * 60 * 60 * 1000;
const retryDelay = 5 * 60 * 1000;
let retryAfter = 0;
const key = "zhCN.catalog";
const pendingKey = "zhCN.pendingCatalog";
interface Cache { version: string; hash: string; engine: string; signature: string }
let busy = false;

function newer(a: string, b: string): boolean {
  return /^\d+\.\d+\.\d+$/.test(a) && a.localeCompare(b, "en", { numeric: true }) > 0;
}

function newerCatalog(a: { version: string; updatedAt?: string }, b: { version: string; updatedAt?: string }): boolean {
  if (a.version !== b.version) return newer(a.version, b.version);
  return Date.parse(a.updatedAt ?? "") > (b.updatedAt ? Date.parse(b.updatedAt) : 0);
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

async function switchCatalog(context: vscode.ExtensionContext, next?: Cache, preserveCache = false,
  canApply = () => true): Promise<boolean> {
  const file = next && cachePath(context, next.hash);
  const pack = await loadTranslationPack(file);
  if (next && (offlineOnly() || sha256(JSON.stringify(pack)) !== next.hash)) {
    throw new Error("在线词库已停用或校验失败。");
  }
  if (next) await authenticateCatalog(pack, next.signature);
  const options = runtimeOptions();
  const target = !isRestored(context) && options.createBackup
    ? await detectLatestExtension(options.targetPath).catch(() => undefined) : undefined;
  const commit = async () => {
    if (!canApply() || (next && offlineOnly())) throw new Error("词库更新已停用");
    if (!preserveCache) await context.globalState.update(key, next);
  };
  let changed: string[] = [];
  if (target) {
    changed = await rebuildCatalog(target, pack, { ...options, automatic: true }, commit, () => canApply() && (!next || !offlineOnly()));
  } else await commit();
  setCatalog(next ? pack : undefined);
  await refreshPatchStatus();
  await refreshAfterPatch(changed);
  return changed.length > 0;
}

async function fetchCatalog(base: string) {
  const [raw, signature] = await Promise.all([download(base), download(base + ".sig")]);
  const hash = await authenticateCatalog(raw, signature);
  return { raw, signature: signature as string, hash };
}

function checkMinimum(minimum: unknown): void {
  if (minimum !== undefined && (typeof minimum !== "string" || !/^\d+\.\d+\.\d+$/.test(minimum) || newer(minimum, TOOL_VERSION))) {
    throw new Error("此词库需要更新汉化插件");
  }
}

export async function applyPendingCatalog(context: vscode.ExtensionContext): Promise<void> {
  const pending = context.globalState.get<Cache>(pendingKey);
  const enabled = () => !offlineOnly() && configuration().get("autoUpdateTranslations", true) && !isRestored(context);
  if (!pending || !enabled()) return;
  try {
    const pack = await loadTranslationPack(cachePath(context, pending.hash));
    checkMinimum((pack.meta as { minExtensionVersion?: unknown }).minExtensionVersion);
    const current = runtimeOptions().catalog ?? await loadTranslationPack();
    if (pending.version !== pack.meta.version || await authenticateCatalog(pack, pending.signature) !== pending.hash) {
      throw new Error("待更新词库校验失败");
    }
    if (newerCatalog(pack.meta, current.meta)) {
      await switchCatalog(context, { ...pending, engine: TOOL_VERSION }, false, enabled);
    }
  } catch (error) {
    outputChannel().appendLine(`待更新词库未应用，继续使用本地词库：${String(error)}`);
    await context.globalState.update("zhCN.lastCheck", 0);
  }
  if (enabled() && context.globalState.get<Cache>(pendingKey)?.hash === pending.hash) {
    await context.globalState.update(pendingKey, undefined);
  }
}

async function updateCatalog(context: vscode.ExtensionContext, quiet: boolean): Promise<string> {
  const { raw, signature, hash } = await fetchCatalog(`https://raw.githubusercontent.com/${repo}/main/translations/zh-CN.json`)
    .catch(() => fetchCatalog(`https://cdn.jsdelivr.net/gh/${repo}@main/translations/zh-CN.json`));
  const remote = raw as { locale?: string; meta?: { version?: string; updatedAt?: string; targetExtension?: string; minExtensionVersion?: string }; ui?: Record<string, unknown> };
  if (remote?.locale !== "zh-CN" || remote.meta?.targetExtension !== "anthropic.claude-code" ||
      typeof remote.meta.version !== "string" || !/^\d+\.\d+\.\d+$/.test(remote.meta.version) ||
      !remote.ui || typeof remote.ui !== "object" || Array.isArray(remote.ui)) throw new Error("在线词库格式无效");
  const version = remote.meta.version;
  const updatedAt = remote.meta.updatedAt;
  if (updatedAt !== undefined && (typeof updatedAt !== "string" || !Number.isFinite(Date.parse(updatedAt)))) {
    throw new Error("在线词库更新日期无效");
  }
  checkMinimum(remote.meta.minExtensionVersion);
  const pack = await loadTranslationPack();
  const current = runtimeOptions().catalog;
  if (!newerCatalog({ version, updatedAt }, current?.meta ?? pack.meta)) return "简体中文词库已是最新。";
  const file = cachePath(context, hash);
  const pending = context.globalState.get<Cache>(pendingKey);
  if (quiet && pending?.hash === hash && await fs.access(file).then(() => true, () => false)) {
    return "新版词库已准备好。";
  }
  await writeJson(file, raw);
  const candidate = await loadTranslationPack(file);
  if (!candidate.uiRules?.length || !candidate.settings || !Object.keys(candidate.host).length ||
      !Object.keys(candidate.ui).length || !Object.keys(candidate.package).length) throw new Error("在线词库不完整");
  if (!quiet && await vscode.window.showInformationMessage(`发现简体中文词库 ${version}，切换到新版？`, "应用") !== "应用") return "已取消词库更新。";
  if (offlineOnly() || (quiet && !configuration().get("autoUpdateTranslations", true))) return "已关闭自动更新。";
  if (quiet) {
    await context.globalState.update(pendingKey, { version, hash, engine: TOOL_VERSION, signature });
    if (configuration().get("showNotifications", true)) {
      void vscode.window.showInformationMessage(`简体中文词库 ${version} 已下载，下次启动时自动使用。可继续当前工作。`);
    }
    return "新版词库已准备好。";
  }
  let changed: boolean | undefined;
  await runManualPatch(async () => {
    if (!offlineOnly() && (!quiet || configuration().get("autoUpdateTranslations", true))) {
      changed = await switchCatalog(context, { version, hash, engine: TOOL_VERSION, signature });
      await context.globalState.update(pendingKey, undefined);
    }
  });
  if (changed === undefined) throw new Error("当前操作繁忙或更新已停用，请稍后再试。");
  return `已切换到简体中文词库 ${version}。${changed ? "已更新扩展文件。" : "当前扩展文件未修改。"}`;
}

export async function checkUpdates(context: vscode.ExtensionContext, quiet: boolean): Promise<void> {
  if (offlineOnly()) {
    if (!quiet) await vscode.window.showInformationMessage("正在使用内置词库。需要联网检查时，请先关闭「仅使用内置词库」。");
    return;
  }
  if (busy) return;
  busy = true;
  try {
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
      messages.push(await updateCatalog(context, quiet));
      retryAfter = 0;
      if (quiet) await context.globalState.update("zhCN.lastCheck", Date.now());
    } catch (error) {
      retryAfter = Date.now() + retryDelay;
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
    await context.globalState.update(pendingKey, undefined);
    await configuration().update("autoUpdateTranslations", false, vscode.ConfigurationTarget.Global);
    void vscode.window.showInformationMessage("已恢复内置词库。");
  });
}

async function selectLocalCatalog(context: vscode.ExtensionContext, rebuild = false): Promise<void> {
  setCatalog();
  const cached = context.globalState.get<Cache>(key);
  if (cached && offlineOnly()) {
    try {
      await switchCatalog(context, undefined, true);
    } catch (error) {
      outputChannel().appendLine(`离线模式已启用，重建页面失败：${String(error)}`);
    }
  } else if (cached) {
    try {
      const file = cachePath(context, cached.hash);
      const pack = await loadTranslationPack(file);
      await authenticateCatalog(pack, cached.signature);
      if (cached.engine !== TOOL_VERSION || cached.version !== pack.meta.version || sha256(JSON.stringify(pack)) !== cached.hash) {
        throw new Error("缓存不兼容或已损坏");
      }
      const bundled = await loadTranslationPack();
      if (!newerCatalog(pack.meta, bundled.meta)) {
        await switchCatalog(context);
      } else if (rebuild) await switchCatalog(context, cached);
      else setCatalog(pack);
    } catch (error) {
      outputChannel().appendLine(`已切回内置词库：${String(error)}`);
      await switchCatalog(context).catch(error => outputChannel().appendLine(String(error)));
    }
  }
}

export async function initializeUpdates(context: vscode.ExtensionContext): Promise<void> {
  await selectLocalCatalog(context);
  const previous = context.globalState.get<string>("zhCN.version");
  await context.globalState.update("zhCN.version", TOOL_VERSION);
  if (previous && newer(TOOL_VERSION, previous) && configuration().get("showChangelogOnUpdate", true)) {
    const notes = await fs.readFile(path.join(context.extensionPath, "changelog.md"), "utf8")
      .catch(() => fs.readFile(path.join(context.extensionPath, "CHANGELOG.md"), "utf8")).catch(() => "");
    const summary = notes.split(/^## /m).find(section => section.startsWith(TOOL_VERSION + " "))
      ?.match(/^- .+$/gm)?.slice(0, 2).map(line => line.slice(2)).join(" ") ?? "";
    void vscode.window.showInformationMessage(`Claude Code 汉化已升级至 ${TOOL_VERSION}。${summary}`, "查看更新日志")
      .then(choice => choice ? showChangelog(context) : undefined);
  }
  const check = () => {
    if (!offlineOnly() && configuration().get("autoUpdateTranslations", true) && Date.now() >= retryAfter &&
        Date.now() - context.globalState.get<number>("zhCN.lastCheck", 0) >= interval) {
      void checkUpdates(context, true).catch(error => outputChannel().appendLine(String(error)));
    }
  };
  context.subscriptions.push(vscode.workspace.onDidChangeConfiguration(event => {
    if (event.affectsConfiguration("claudeCodeZhCnPatch.offlineOnly")) {
      void runManualPatch(() => selectLocalCatalog(context, true)).then(check).catch(error => {
        void vscode.window.showWarningMessage(`词库切换失败：${String(error)}`);
      });
    } else if (event.affectsConfiguration("claudeCodeZhCnPatch.autoUpdateTranslations")) check();
  }));
  const timer = setInterval(check, 60000);
  const startup = setTimeout(check, 8000);
  context.subscriptions.push({ dispose: () => { clearInterval(timer); clearTimeout(startup); } });
}

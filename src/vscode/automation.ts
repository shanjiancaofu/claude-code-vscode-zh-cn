import * as vscode from "vscode";
import path from "node:path";
import { watch } from "node:fs";
import { detectStagedExtension, inspectExtension } from "../core/detector";
import { verifyPendingHost } from "../core/backup";
import { TARGET_DIRECTORY_PREFIX, TARGET_EXTENSION_ID } from "../core/constants";
import { applyPatch } from "../core/patcher";
import { runtimeOptions, configuration } from "./configuration";
import { outputChannel, reloadPages, writeReport } from "./ui";
import { refreshPatchStatus, setPatchStatusError, setPatchStatusWorking } from "./status-bar";

let pending: NodeJS.Timeout | undefined;
let activeRun: Promise<void> | undefined;
let lastReportedError: string | undefined;
let manualBusy = false;
const pauseKey = "claudeCodeZhCnPatch.restored";

export function isRestored(context: vscode.ExtensionContext): boolean {
  return context.globalState.get<boolean>(pauseKey, false);
}

export async function rememberRestored(context: vscode.ExtensionContext, restored: boolean): Promise<void> {
  await context.globalState.update(pauseKey, restored ? true : undefined);
}

export async function runManualPatch(work: () => Promise<void>): Promise<void> {
  if (manualBusy) return;
  manualBusy = true;
  try {
    await activeRun;
    await work();
  } finally {
    manualBusy = false;
  }
}

function targetSignature(): string | undefined {
  const extensionId = configuration().get<string>("claudeCodeExtensionId", "Anthropic.claude-code");
  const target = vscode.extensions.getExtension(extensionId);
  if (!target) return undefined;
  const version = (target.packageJSON as { version?: unknown }).version;
  return `${target.extensionPath}:${String(version ?? "unknown")}`;
}

type Trigger = "startup" | "update" | "staged";
let stagedTimer: NodeJS.Timeout | undefined;
let disposed = false;

async function stagedTarget() {
  const current = vscode.extensions.getExtension(TARGET_EXTENSION_ID);
  if (!current || configuration().get<string>("customClaudeCodePath")?.trim()) return;
  return detectStagedExtension(current.extensionPath, current.packageJSON.version);
}

async function runAutomaticPatch(context: vscode.ExtensionContext, reason: Trigger): Promise<void> {
  if (disposed) return;
  if (manualBusy || activeRun) {
    if (reason !== "startup") schedule(context, reason, 1500);
    return;
  }
  if (context.globalState.get<boolean>(pauseKey)) {
    if (reason !== "staged") await refreshPatchStatus();
    return;
  }
  activeRun = (async () => {
    try {
      const options = runtimeOptions();
      const current = vscode.extensions.getExtension(TARGET_EXTENSION_ID);
      if (reason === "staged") {
        if (!configuration().get("autoApplyOnUpdate", true) || !options.createBackup) return;
        const target = await stagedTarget();
        if (!target) return;
        const report = await applyPatch({
          ...options, targetPath: target.path, automatic: true, onProgress: () => {},
          beforeWrite: async () => {
            if (disposed || context.globalState.get(pauseKey) || !configuration().get("autoApplyOnUpdate", true) ||
                !configuration().get("createBackup", true) || (await stagedTarget())?.path !== target.path) {
              throw new Error("待更新目录或自动汉化配置已变化。");
            }
          }
        });
        writeReport(report);
        return;
      }
      setPatchStatusWorking(reason === "startup" ? "正在执行启动汉化检查" : "正在处理 Claude Code 更新");
      if (current && current.extensionPath === options.targetPath) {
        const target = await inspectExtension(current.extensionPath);
        if (target && target.version === current.packageJSON.version &&
            !(await verifyPendingHost(target, () => current.activate()))) {
          setPatchStatusError("Claude Code 激活失败，已恢复主程序。");
          void vscode.window.showWarningMessage("Claude Code 激活失败，已恢复原始主程序，并暂停本版本的主程序自动汉化。", "重载窗口")
            .then(choice => choice && vscode.commands.executeCommand("workbench.action.reloadWindow"));
          return;
        }
      }
      if (!configuration().get(reason === "startup" ? "autoApplyOnStartup" : "autoApplyOnUpdate", true)) {
        await refreshPatchStatus();
        return;
      }
      if (options.createBackup === false) {
        await refreshPatchStatus();
        return;
      }
      const report = await applyPatch({ ...options, automatic: true, onProgress: setPatchStatusWorking });
      writeReport(report);
      lastReportedError = undefined;
      if (report.availableReplacements) {
        outputChannel().appendLine(`Automatic ${reason} patch applied: ${report.availableReplacements} replacements.`);
      }
      const changed = report.files.filter(file => file.sha256Before !== file.sha256After);
      const pageChanged = changed.some(file => file.relativePath === "webview/index.js");
      const refreshed = pageChanged && configuration().get<boolean>("autoReloadWebviews", true) && await reloadPages();
      if (changed.length && configuration().get<boolean>("showNotifications", true)) {
        const message = refreshed ? "汉化已更新，已刷新 Webview。"
          : "汉化已更新。";
        if (!refreshed || changed.some(file => file.relativePath !== "webview/index.js")) {
          const detail = refreshed ? "命令和设置的更改将在窗口重载后生效。" : "重载窗口后生效。";
          void vscode.window.showInformationMessage(message + detail, "重载窗口").then(choice => {
            if (choice) return vscode.commands.executeCommand("workbench.action.reloadWindow");
          });
        } else void vscode.window.showInformationMessage(message);
      }
      await refreshPatchStatus();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      outputChannel().appendLine(`Automatic ${reason} patch skipped: ${message}`);
      if (reason === "staged") return;
      if (message.includes("未检测到 Claude Code")) {
        await refreshPatchStatus();
      } else {
        setPatchStatusError(message);
        if (lastReportedError !== message) {
          lastReportedError = message;
          void vscode.window.showWarningMessage(
            `Claude Code 自动汉化未完成：${message}`,
            "查看日志",
            "打开设置"
          ).then(choice => {
            if (choice === "查看日志") outputChannel().show(true);
            if (choice === "打开设置") return vscode.commands.executeCommand("claudeCodeZhCnPatch.openSettings");
          });
        }
      }
    }
  })().finally(() => { activeRun = undefined; });
  return activeRun;
}

function schedule(context: vscode.ExtensionContext, reason: Trigger, delay: number): void {
  if (disposed) return;
  if (reason === "staged") {
    clearTimeout(stagedTimer);
    stagedTimer = setTimeout(() => void runAutomaticPatch(context, reason), delay);
    return;
  }
  if (pending) clearTimeout(pending);
  pending = setTimeout(() => {
    pending = undefined;
    void runAutomaticPatch(context, reason);
  }, delay);
}

export function registerAutomation(context: vscode.ExtensionContext): void {
  disposed = false;
  let observedTarget = targetSignature();
  context.subscriptions.push(vscode.extensions.onDidChange(() => {
    const currentTarget = targetSignature();
    const targetChanged = Boolean(currentTarget && currentTarget !== observedTarget);
    observedTarget = currentTarget;
    if (targetChanged && configuration().get<boolean>("autoApplyOnUpdate", true)) schedule(context, "update", 1500);
  }));
  const current = vscode.extensions.getExtension(TARGET_EXTENSION_ID);
  if (current) {
    try {
      const watcher = watch(path.dirname(current.extensionPath), { persistent: false }, (_, name) => {
        if (name === "extensions.json" || name?.startsWith(TARGET_DIRECTORY_PREFIX)) schedule(context, "staged", 3000);
      });
      watcher.on("error", error => outputChannel().appendLine(String(error)));
      context.subscriptions.push({ dispose: () => watcher.close() });
      schedule(context, "staged", 3000);
    } catch (error) {
      outputChannel().appendLine(String(error));
    }
  }
  context.subscriptions.push({ dispose: () => {
    disposed = true;
    clearTimeout(stagedTimer);
    clearTimeout(pending);
  } });
  void runAutomaticPatch(context, "startup");
}

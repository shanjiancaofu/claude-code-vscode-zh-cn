import * as vscode from "vscode";
import { applyPatch } from "../core/patcher";
import { runtimeOptions, configuration } from "./configuration";
import { outputChannel, reloadPages, writeReport } from "./ui";
import { refreshPatchStatus, setPatchStatusError, setPatchStatusWorking } from "./status-bar";

let pending: NodeJS.Timeout | undefined;
let activeRun: Promise<void> | undefined;
let lastReportedError: string | undefined;
let manualBusy = false;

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

async function runAutomaticPatch(reason: "startup" | "update"): Promise<void> {
  if (manualBusy || activeRun) {
    if (reason === "update") schedule(reason, 1500);
    return;
  }
  activeRun = (async () => {
    setPatchStatusWorking(reason === "startup" ? "正在执行启动汉化检查" : "正在处理 Claude Code 更新");
    try {
      const options = runtimeOptions();
      if (options.createBackup === false) {
        await refreshPatchStatus();
        return;
      }
      const report = await applyPatch({ ...options, onProgress: setPatchStatusWorking });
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
    } finally {
      activeRun = undefined;
    }
  })();
  return activeRun;
}

function schedule(reason: "startup" | "update", delay: number): void {
  if (pending) clearTimeout(pending);
  pending = setTimeout(() => {
    pending = undefined;
    void runAutomaticPatch(reason);
  }, delay);
}

export function registerAutomation(context: vscode.ExtensionContext): void {
  let observedTarget = targetSignature();
  context.subscriptions.push(vscode.extensions.onDidChange(() => {
    const currentTarget = targetSignature();
    const targetChanged = Boolean(currentTarget && currentTarget !== observedTarget);
    observedTarget = currentTarget;
    if (targetChanged && configuration().get<boolean>("autoApplyOnUpdate", true)) schedule("update", 1500);
  }));
  context.subscriptions.push({ dispose: () => pending && clearTimeout(pending) });
  if (configuration().get<boolean>("autoApplyOnStartup", true)) void runAutomaticPatch("startup");
  else void refreshPatchStatus();
}

import * as vscode from "vscode";
import { applyPatch } from "../core/patcher";
import { runtimeOptions, configuration } from "./configuration";
import { outputChannel, writeReport } from "./ui";
import { refreshPatchStatus, setPatchStatusError, setPatchStatusWorking } from "./status-bar";

let pending: NodeJS.Timeout | undefined;
let activeRun: Promise<void> | undefined;
let lastReportedError: string | undefined;

function targetSignature(): string | undefined {
  const extensionId = configuration().get<string>("claudeCodeExtensionId", "Anthropic.claude-code");
  const target = vscode.extensions.getExtension(extensionId);
  if (!target) return undefined;
  const version = (target.packageJSON as { version?: unknown }).version;
  return `${target.extensionPath}:${String(version ?? "unknown")}`;
}

async function runAutomaticPatch(reason: "startup" | "update"): Promise<void> {
  if (activeRun) return activeRun;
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
      if (report.availableReplacements && configuration().get<boolean>("showNotifications", true)) {
        const choice = await vscode.window.showInformationMessage(
          "Claude Code 中文补丁已自动更新。重新加载窗口后生效。",
          "立即重新加载"
        );
        if (choice === "立即重新加载") await vscode.commands.executeCommand("workbench.action.reloadWindow");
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
          const choice = await vscode.window.showWarningMessage(
            `Claude Code 自动汉化未完成：${message}`,
            "查看日志",
            "打开设置"
          );
          if (choice === "查看日志") outputChannel().show(true);
          if (choice === "打开设置") await vscode.commands.executeCommand("claudeCodeZhCnPatch.openSettings");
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
  if (configuration().get<boolean>("autoApplyOnStartup", true)) schedule("startup", 2000);
}

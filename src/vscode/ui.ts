import * as vscode from "vscode";
import { PatchReport, PatchStatus } from "../core/types";
import { configuration } from "./configuration";

export function withPatchProgress<T>(title: string, run: (report: (message: string) => void) => Promise<T>): Thenable<T> {
  return vscode.window.withProgress(
    { location: vscode.ProgressLocation.Notification, title },
    progress => run(message => progress.report({ message }))
  );
}

let channel: vscode.OutputChannel | undefined;

export function outputChannel(): vscode.OutputChannel {
  channel ??= vscode.window.createOutputChannel("Claude Code Zh-CN Patch");
  return channel;
}

export function writeReport(report: PatchReport): void {
  const output = outputChannel();
  output.appendLine(`[${report.createdAt}] ${report.operation}${report.dryRun ? " (dry-run)" : ""}`);
  output.appendLine(`Target: ${report.targetPath}`);
  output.appendLine(`Version: ${report.targetVersion}`);
  report.files.forEach(file => output.appendLine(`- ${file.relativePath}: ${file.replacementCount} replacements`));
  if (report.backupPath) output.appendLine(`Backup: ${report.backupPath}`);
  report.warnings.forEach(warning => output.appendLine(`Warning: ${warning}`));
  report.errors.forEach(error => output.appendLine(`Error: ${error}`));
  output.appendLine("");
}

export function writeStatus(status: PatchStatus): void {
  const output = outputChannel();
  output.appendLine("Claude Code Zh-CN Patch status");
  output.appendLine(`Path: ${status.target.path}`);
  output.appendLine(`Version: ${status.target.version}`);
  output.appendLine(`Patched: ${status.patched}`);
  output.appendLine(`Backup found: ${status.backupFound}`);
  output.appendLine(`Available replacements: ${status.availableReplacements}`);
  output.appendLine("");
}

export function disposeOutput(): void {
  channel?.dispose();
  channel = undefined;
}

export async function confirmApply(report: PatchReport, showPreview = true, createBackup = true): Promise<boolean> {
  const replacements = report.files.reduce((sum, file) => sum + file.replacementCount, 0);
  const detail = showPreview ? `并替换 ${replacements} 处 UI 文案` : "并应用中文 UI 补丁";
  const scope = report.files.some(file => file.relativePath === "package.json" && file.replacementCount > 0)
    ? "\n本次还会汉化 VS Code 命令面板中的 Claude Code 命令和设置页说明。VS Code 可能提示重新加载窗口。"
    : "\n本次不修改 VS Code 命令和设置清单。";
  const message = `检测到 Claude Code ${report.targetVersion}：\n${report.targetPath}\n\n${createBackup ? "将备份原始文件" + detail : "本次不会创建备份，恢复英文需要重新安装官方扩展"}。${scope}\n是否继续？`;
  const choice = await vscode.window.showWarningMessage(message, { modal: true }, "应用补丁", "查看详情");
  if (choice === "查看详情") {
    writeReport(report);
    outputChannel().show(true);
    return (await vscode.window.showWarningMessage("确认应用中文 UI 补丁？", { modal: true }, "应用补丁")) === "应用补丁";
  }
  return choice === "应用补丁";
}

export async function confirmRestore(targetPath: string): Promise<boolean> {
  const choice = await vscode.window.showWarningMessage(
    `将从最近备份恢复 Claude Code 原始文件：\n${targetPath}\n\n恢复后 UI 会回到英文原版。是否继续？`,
    { modal: true },
    "恢复"
  );
  return choice === "恢复";
}

export function hasClaudeTabs(): boolean {
  return vscode.window.tabGroups.all.some(group => group.tabs.some(tab =>
    tab.input instanceof vscode.TabInputWebview && /(?:^|-)claudeVSCodePanel$/i.test(tab.input.viewType)));
}

let deferred: vscode.Disposable | undefined;
let manualRefresh = false;

function cancelDeferred(): void {
  deferred?.dispose();
  deferred = undefined;
  manualRefresh = false;
}

export function registerRefresh(context: vscode.ExtensionContext): void {
  context.subscriptions.push({ dispose: cancelDeferred });
}

export async function reloadPages(manual = true): Promise<boolean> {
  if (hasClaudeTabs()) {
    manualRefresh ||= manual;
    deferred ??= vscode.window.tabGroups.onDidChangeTabs(() => {
      if (hasClaudeTabs()) return;
      const requested = manualRefresh;
      cancelDeferred();
      if (requested || configuration().get("autoReloadWebviews", true)) void reloadPages(requested);
    });
    return false;
  }
  cancelDeferred();
  try {
    await vscode.commands.executeCommand("workbench.action.webview.reloadWebviewAction");
    return true;
  } catch (error) {
    outputChannel().appendLine(`刷新 Webview 失败：${String(error)}`);
    return false;
  }
}

export async function refreshAfterPatch(files: string[], manual = false): Promise<void> {
  if (!files.includes("webview/index.js")) return;
  if (!manual && !configuration().get("autoReloadWebviews", true)) return;
  const refreshed = await reloadPages(manual);
  // VS Code may already show its own reload notification after a disk change.
  // Keep automatic deferred refresh silent while a Claude tab is open.
  if (deferred && !manual) return;
  if (refreshed || (!manual && !configuration().get("showNotifications", true))) return;
  if (deferred) {
    void vscode.window.showInformationMessage("汉化已写入。保存草稿后，关闭并重新打开 Claude 会话标签页即可使用新译文。");
  } else {
    void vscode.window.showWarningMessage("页面刷新失败，请重新打开 Claude 面板或会话标签页。");
  }
}

export function statusMessage(status: PatchStatus): string {
  return [
    `Claude Code ${status.target.version}`,
    status.patched ? "中文补丁：已应用" : "中文补丁：未应用",
    `备份：${status.backupFound ? "已找到" : "未找到"}`,
    `可替换文案：${status.availableReplacements}`,
    status.versionMismatch ? "警告：当前版本未经翻译表测试" : "版本：兼容"
  ].join(" · ");
}

export async function showStatus(status: PatchStatus): Promise<void> {
  const choice = await vscode.window.showInformationMessage(statusMessage(status), "查看详情");
  if (choice === "查看详情") await vscode.commands.executeCommand("claudeCodeZhCnPatch.report");
}

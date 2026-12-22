import * as vscode from "vscode";
import { applyPatch, reapplyPatch, restoreOriginalFiles } from "../core/patcher";
import { getStatus, latestReportPath, saveStatusReport, showLatestReport } from "../core/report";
import { confirmApply, confirmRestore, offerReload, outputChannel, writeReport, writeStatus, showStatus, withPatchProgress } from "./ui";
import { configuration, runtimeOptions } from "./configuration";
import { runManualPatch } from "./automation";
import { refreshPatchStatus, setPatchStatusError, setPatchStatusWorking } from "./status-bar";

async function handleError(error: unknown): Promise<void> {
  const message = error instanceof Error ? error.message : String(error);
  setPatchStatusError(message);
  outputChannel().appendLine(`Error: ${message}`);
  const choice = await vscode.window.showErrorMessage(`Claude Code Zh-CN Patch：${message}`, "打开设置", "查看日志");
  if (choice === "打开设置") await vscode.commands.executeCommand("workbench.action.openSettings", "claudeCodeZhCnPatch");
  if (choice === "查看日志") outputChannel().show(true);
}

async function showReportCommand(): Promise<void> {
  const report = await showLatestReport();
  if (!report) {
    await vscode.window.showInformationMessage("尚未生成补丁报告。");
    return;
  }
  writeReport(report);
  outputChannel().show(true);
  const document = await vscode.workspace.openTextDocument(vscode.Uri.file(latestReportPath()));
  await vscode.window.showTextDocument(document, { preview: true });
}

export function registerCommands(context: vscode.ExtensionContext): void {
  const register = (name: string, callback: () => Promise<void>) => {
    context.subscriptions.push(vscode.commands.registerCommand(name, async () => {
      try {
        if (["apply", "reapply", "restore", "restoreBeforeUninstall"].includes(name.split(".").pop()!)) {
          await runManualPatch(callback);
        } else await callback();
      } catch (error) {
        await handleError(error);
      }
    }));
  };

  register("claudeCodeZhCnPatch.apply", async () => {
    const options = runtimeOptions();
    const preview = await withPatchProgress("预览 Claude Code 汉化", onProgress =>
      applyPatch({ ...options, dryRun: true, onProgress }));
    writeReport(preview);
    if (!preview.availableReplacements) {
      await vscode.window.showInformationMessage("没有可应用的中文文案。补丁可能已应用，或当前 Claude Code 版本不兼容。");
      return;
    }
    if (!(await confirmApply(preview, configuration().get<boolean>("dryRunBeforeApply", true), options.createBackup))) return;
    const report = await withPatchProgress("应用 Claude Code 汉化", onProgress => applyPatch({ ...options, onProgress }));
    writeReport(report);
    if (!report.availableReplacements) {
      await refreshPatchStatus();
      return;
    }
    if (configuration().get<boolean>("showReportAfterPatch", true)) outputChannel().show(true);
    await refreshPatchStatus();
    await offerReload("中文补丁已应用。建议重新加载 VS Code 窗口以生效。", showReportCommand);
  });

  register("claudeCodeZhCnPatch.restore", async () => {
    const status = await getStatus(runtimeOptions());
    if (!(await confirmRestore(status.target.path))) return;
    const report = await restoreOriginalFiles({ mode: "vscode", targetPath: status.target.path });
    writeReport(report);
    if (configuration().get<boolean>("showReportAfterPatch", true)) outputChannel().show(true);
    await refreshPatchStatus();
    await offerReload("已恢复 Claude Code 原始文件。建议重新加载 VS Code 窗口。", showReportCommand);
  });

  register("claudeCodeZhCnPatch.restoreBeforeUninstall", async () => {
    const status = await getStatus(runtimeOptions());
    if (!(await confirmRestore(status.target.path))) return;
    const report = await restoreOriginalFiles({ mode: "vscode", targetPath: status.target.path });
    writeReport(report);
    await refreshPatchStatus();
    await vscode.window.showInformationMessage("原始文件已恢复，现在可以安全卸载本工具。", "打开扩展面板").then(async choice => {
      if (choice === "打开扩展面板") await vscode.commands.executeCommand("workbench.view.extensions");
    });
  });

  register("claudeCodeZhCnPatch.status", async () => {
    const status = await getStatus(runtimeOptions());
    writeStatus(status);
    await saveStatusReport(status);
    await showStatus(status);
    await refreshPatchStatus();
  });

  register("claudeCodeZhCnPatch.report", showReportCommand);
  register("claudeCodeZhCnPatch.openSettings", async () => {
    await vscode.commands.executeCommand("workbench.action.openSettings", "claudeCodeZhCnPatch");
  });
  register("claudeCodeZhCnPatch.reapply", async () => {
    setPatchStatusWorking("正在从可信备份重新生成中文补丁");
    const report = await withPatchProgress("重新应用 Claude Code 汉化", onProgress =>
      reapplyPatch({ ...runtimeOptions(), onProgress }));
    writeReport(report);
    if (!report.availableReplacements) {
      await vscode.window.showInformationMessage("当前翻译规则均已应用，无需重复修改。");
      await refreshPatchStatus();
      return;
    }
    await refreshPatchStatus();
    await offerReload("中文翻译规则已重新应用。建议重新加载 VS Code 窗口。", showReportCommand);
  });
}

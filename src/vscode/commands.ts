import * as vscode from "vscode";
import { applyPatch, reapplyPatch, restoreOriginalFiles } from "../core/patcher";
import { getStatus, latestReportPath, saveStatusReport, showLatestReport } from "../core/report";
import { confirmApply, confirmRestore, refreshAfterPatch, outputChannel, writeReport, writeStatus, showStatus, withPatchProgress } from "./ui";
import { configuration, runtimeOptions } from "./configuration";
import { rememberRestored, runManualPatch } from "./automation";
import { showResiduals } from "./residuals";
import { checkUpdates, resetCatalog, showChangelog } from "./updates";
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
        if (["apply", "refresh", "reapply", "restore", "restoreBeforeUninstall"].includes(name.split(".").pop()!)) {
          await runManualPatch(callback);
        } else await callback();
      } catch (error) {
        await handleError(error);
      }
    }));
  };

  register("claudeCodeZhCnPatch.scan", () => showResiduals(true));
  register("claudeCodeZhCnPatch.residuals", () => showResiduals(false));
  register("claudeCodeZhCnPatch.changelog", () => showChangelog(context));
  register("claudeCodeZhCnPatch.update", () => checkUpdates(context, false));
  register("claudeCodeZhCnPatch.resetCatalog", () => resetCatalog(context));

  register("claudeCodeZhCnPatch.refresh", async () => {
    const options = { ...runtimeOptions(), skipManifest: true };
    if (options.createBackup === false) {
      const preview = await applyPatch({ ...options, dryRun: true });
      if (preview.availableReplacements && !(await confirmApply(preview, true, false))) return;
    }
    const report = await withPatchProgress("汉化 Claude 界面并刷新", onProgress => applyPatch({ ...options, onProgress }));
    writeReport(report);
    await rememberRestored(context, false);
    await refreshAfterPatch(["webview/index.js"], true);
    await refreshPatchStatus();
  });

  register("claudeCodeZhCnPatch.apply", async () => {
    const options = runtimeOptions();
    const preview = await withPatchProgress("预览完整汉化", onProgress =>
      applyPatch({ ...options, dryRun: true, onProgress }));
    writeReport(preview);
    if (!preview.availableReplacements) {
      if (preview.files.every(file => file.sha256Before === file.sha256After) && (await getStatus(options)).patched) {
        await rememberRestored(context, false);
      }
      await vscode.window.showInformationMessage("没有可应用的中文文案。补丁可能已应用，或当前 Claude Code 版本不兼容。");
      return;
    }
    if (!(await confirmApply(preview, configuration().get<boolean>("dryRunBeforeApply", true), options.createBackup))) return;
    const report = await withPatchProgress("应用完整汉化", onProgress => applyPatch({ ...options, onProgress }));
    await rememberRestored(context, false);
    writeReport(report);
    if (!report.availableReplacements) {
      await refreshPatchStatus();
      return;
    }
    if (configuration().get<boolean>("showReportAfterPatch", true)) outputChannel().show(true);
    await refreshPatchStatus();
    await refreshAfterPatch(report.files.filter(f => f.sha256Before !== f.sha256After).map(f => f.relativePath));
  });

  register("claudeCodeZhCnPatch.restore", async () => {
    const status = await getStatus(runtimeOptions());
    if (!(await confirmRestore(status.target.path))) return;
    const report = await restoreOriginalFiles({ mode: "vscode", targetPath: status.target.path });
    await rememberRestored(context, true);
    writeReport(report);
    if (configuration().get<boolean>("showReportAfterPatch", true)) outputChannel().show(true);
    await refreshPatchStatus();
    await refreshAfterPatch(report.files.filter(f => f.sha256Before !== f.sha256After).map(f => f.relativePath));
    void vscode.window.showInformationMessage("已恢复英文并暂停自动汉化。选择「汉化 Claude 界面并刷新」即可恢复自动检查。");
  });

  register("claudeCodeZhCnPatch.restoreBeforeUninstall", async () => {
    const status = await getStatus(runtimeOptions());
    if (!(await confirmRestore(status.target.path))) return;
    const report = await restoreOriginalFiles({ mode: "vscode", targetPath: status.target.path });
    await rememberRestored(context, true);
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
    await rememberRestored(context, false);
    writeReport(report);
    await refreshPatchStatus();
    // Reapply can remove old translations even when no new rule matches.
    await refreshAfterPatch(["webview/index.js"]);
  });
}

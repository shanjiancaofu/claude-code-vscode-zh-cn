import * as vscode from "vscode";
import { getStatus } from "../core/report";
import { configuration, runtimeOptions } from "./configuration";
import { hasClaudeTabs, reloadPages } from "./ui";

let item: vscode.StatusBarItem | undefined;

export function setPatchStatusWorking(message = "正在检查 Claude 汉化状态"): void {
  if (!item) return;
  item.text = "$(sync~spin) Claude 汉化";
  item.tooltip = message;
  item.backgroundColor = undefined;
}

export function setPatchStatusError(message: string): void {
  if (!item) return;
  item.text = "$(error) Claude 汉化";
  item.tooltip = `中文补丁未完成：${message}`;
  item.backgroundColor = new vscode.ThemeColor("statusBarItem.errorBackground");
}

export function setPatchStatusPending(message: string): void {
  if (!item) return;
  item.text = "$(warning) Claude 汉化";
  item.tooltip = message;
  item.backgroundColor = new vscode.ThemeColor("statusBarItem.warningBackground");
}

export async function refreshPatchStatus(): Promise<void> {
  if (!item) return;
  setPatchStatusWorking();
  try {
    const status = await getStatus(runtimeOptions());
    item.backgroundColor = undefined;
    if (status.patched) {
      item.text = "$(check) Claude 汉化";
      item.tooltip = `Claude Code ${status.target.version} · 中文补丁已应用 · 备份已校验`;
    } else if (status.availableReplacements > 0) {
      item.text = "$(warning) Claude 汉化";
      item.tooltip = `Claude Code ${status.target.version} · 有 ${status.availableReplacements} 处翻译待应用`;
      item.backgroundColor = new vscode.ThemeColor("statusBarItem.warningBackground");
    } else {
      item.text = "$(question) Claude 汉化";
      item.tooltip = `Claude Code ${status.target.version} · 无可应用翻译，请查看状态报告`;
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (message.includes("未检测到 Claude Code")) {
      item.text = "$(circle-slash) Claude 汉化";
      item.tooltip = "未检测到 Claude Code VS Code 扩展";
      item.backgroundColor = undefined;
    } else {
      setPatchStatusError(message);
    }
  }
}

export function registerStatusBar(context: vscode.ExtensionContext): void {
  item = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
  item.command = "claudeCodeZhCnPatch.menu";
  const updateVisibility = () => {
    if (configuration().get<boolean>("showStatusBar", true)) item?.show();
    else item?.hide();
  };
  updateVisibility();
  context.subscriptions.push(item, { dispose: () => { item = undefined; } });
  context.subscriptions.push(vscode.commands.registerCommand("claudeCodeZhCnPatch.menu", async () => {
    const choice = await vscode.window.showQuickPick([
      { label: "$(globe) 汉化 Claude 界面并刷新", description: "聊天页面和通知，保留 VS Code 命令和设置清单", command: "claudeCodeZhCnPatch.refresh" },
      { label: "$(play) 应用完整汉化", description: "另外汉化 VS Code 命令和设置说明，可能提示重载", command: "claudeCodeZhCnPatch.apply" },
      { label: "$(sync) 重新应用规则", description: "从备份重做完整汉化，可能提示重载", command: "claudeCodeZhCnPatch.reapply" },
      { label: "$(info) 查看状态", command: "claudeCodeZhCnPatch.status" },
      { label: "$(output) 查看报告", command: "claudeCodeZhCnPatch.report" },
      { label: "$(search) 扫描漏翻", command: "claudeCodeZhCnPatch.scan" },
      { label: "$(list-unordered) 查看漏翻列表并跳转", command: "claudeCodeZhCnPatch.residuals" },
      { label: "$(cloud-download) 检查更新", command: "claudeCodeZhCnPatch.update" },
      { label: "$(history) 查看更新日志", command: "claudeCodeZhCnPatch.changelog" },
      { label: "$(archive) 恢复内置词库", command: "claudeCodeZhCnPatch.resetCatalog" },
      { label: "$(discard) 恢复原版", command: "claudeCodeZhCnPatch.restore" },
      { label: "$(gear) 打开设置", command: "claudeCodeZhCnPatch.openSettings" },
      ...hasClaudeTabs() ? [] : [{ label: "$(refresh) 刷新所有页面", description: "刷新所有 Webview，包括 Claude Code", command: "refreshPages" }],
      { label: "$(window) 重载窗口", command: "workbench.action.reloadWindow" }
    ], { placeHolder: "Claude Code 汉化操作" });
    if (choice?.command === "refreshPages") {
      if (!(await reloadPages())) await vscode.window.showInformationMessage("请保存草稿后重新打开 Claude 面板或会话标签页。");
    } else if (choice) await vscode.commands.executeCommand(choice.command);
  }));
  context.subscriptions.push(vscode.workspace.onDidChangeConfiguration(event => {
    if (event.affectsConfiguration("claudeCodeZhCnPatch.showStatusBar")) updateVisibility();
    if (event.affectsConfiguration("claudeCodeZhCnPatch.preTranslationRules") ||
        event.affectsConfiguration("claudeCodeZhCnPatch.postTranslationRules")) {
      setPatchStatusPending("翻译规则已更改，请点击并执行“重新应用规则”");
    } else if (event.affectsConfiguration("claudeCodeZhCnPatch")) {
      void refreshPatchStatus();
    }
  }));
  setPatchStatusWorking();
}

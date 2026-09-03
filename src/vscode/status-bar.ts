import * as vscode from "vscode";
import { getStatus } from "../core/status";
import { runtimeOptions } from "./configuration";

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
  item.command = "claudeCodeZhCnPatch.status";
  item.show();
  context.subscriptions.push(item, { dispose: () => { item = undefined; } });
  context.subscriptions.push(vscode.workspace.onDidChangeConfiguration(event => {
    if (event.affectsConfiguration("claudeCodeZhCnPatch.preTranslationRules") ||
        event.affectsConfiguration("claudeCodeZhCnPatch.postTranslationRules")) {
      setPatchStatusPending("翻译规则已更改，请点击并执行“重新应用规则”");
    } else if (event.affectsConfiguration("claudeCodeZhCnPatch")) {
      void refreshPatchStatus();
    }
  }));
  void refreshPatchStatus();
}

import * as vscode from "vscode";
import { registerCommands } from "./vscode/commands";
import { disposeOutput } from "./vscode/output";
import { registerAutomation } from "./vscode/automation";
import { registerStatusBar } from "./vscode/status-bar";

export function activate(context: vscode.ExtensionContext): void {
  registerCommands(context);
  registerStatusBar(context);
  registerAutomation(context);
}

export function deactivate(): void {
  disposeOutput();
}

import * as vscode from "vscode";
import { registerCommands } from "./vscode/commands";
import { disposeOutput } from "./vscode/ui";
import { registerAutomation } from "./vscode/automation";
import { registerStatusBar } from "./vscode/status-bar";
import { initializeUpdates } from "./vscode/updates";

export async function activate(context: vscode.ExtensionContext): Promise<void> {
  await initializeUpdates(context);
  registerCommands(context);
  registerStatusBar(context);
  registerAutomation(context);
}

export function deactivate(): void {
  disposeOutput();
}

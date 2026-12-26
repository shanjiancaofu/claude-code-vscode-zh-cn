import * as vscode from "vscode";
import { registerCommands } from "./vscode/commands";
import { disposeOutput, registerRefresh } from "./vscode/ui";
import { registerAutomation } from "./vscode/automation";
import { registerStatusBar } from "./vscode/status-bar";
import { applyPendingCatalog, initializeUpdates } from "./vscode/updates";

export async function activate(context: vscode.ExtensionContext): Promise<void> {
  registerRefresh(context);
  await initializeUpdates(context);
  registerCommands(context);
  registerStatusBar(context);
  registerAutomation(context, () => applyPendingCatalog(context));
}

export function deactivate(): void {
  disposeOutput();
}

import * as vscode from "vscode";
import { RuntimeOptions, TranslationRule } from "../core/types";

export function configuration(): vscode.WorkspaceConfiguration {
  return vscode.workspace.getConfiguration("claudeCodeZhCnPatch");
}

let activeCatalog: string | undefined;

export function setCatalog(file?: string): void {
  activeCatalog = file;
}

function configuredRules(name: "preTranslationRules" | "postTranslationRules"): TranslationRule[] {
  const rules = configuration().get<TranslationRule[]>(name, []);
  return rules.filter(rule => Boolean(rule?.original?.trim() && rule?.chinese));
}

export function configuredTargetPath(): string | undefined {
  const custom = configuration().get<string>("customClaudeCodePath")?.trim();
  if (custom) return custom;
  const extensionId = configuration().get<string>("claudeCodeExtensionId", "Anthropic.claude-code");
  return vscode.extensions.getExtension(extensionId)?.extensionPath;
}

export function runtimeOptions(): RuntimeOptions {
  return {
    mode: "vscode",
    translationPath: activeCatalog,
    targetPath: configuredTargetPath(),
    createBackup: configuration().get<boolean>("createBackup", true),
    preTranslationRules: configuredRules("preTranslationRules"),
    postTranslationRules: configuredRules("postTranslationRules")
  };
}

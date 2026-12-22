import * as vscode from "vscode";
import { RuntimeOptions, TranslationPack, TranslationRule } from "../core/types";

export function configuration(): vscode.WorkspaceConfiguration {
  return vscode.workspace.getConfiguration("claudeCodeZhCnPatch");
}

let activeCatalog: TranslationPack | undefined;

export function setCatalog(pack?: TranslationPack): void {
  activeCatalog = pack;
}

export function offlineOnly(): boolean {
  return configuration().get<boolean>("offlineOnly", false);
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
    catalog: offlineOnly() ? undefined : activeCatalog,
    targetPath: configuredTargetPath(),
    createBackup: configuration().get<boolean>("createBackup", true),
    preTranslationRules: configuredRules("preTranslationRules"),
    postTranslationRules: configuredRules("postTranslationRules")
  };
}

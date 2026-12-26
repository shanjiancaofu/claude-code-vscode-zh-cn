export type RuntimeMode = "cli" | "vscode";
export type PatchOperation = "apply" | "restore" | "status";

export interface RuntimeOptions {
  mode: RuntimeMode;
  dryRun?: boolean;
  createBackup?: boolean;
  automatic?: boolean;
  skipManifest?: boolean;
  beforeWrite?: () => Promise<void>;
  targetPath?: string;
  preTranslationRules?: TranslationRule[];
  postTranslationRules?: TranslationRule[];
  /** Validated local catalog selected by the extension or CLI. */
  translationPath?: string;
  /** In-memory snapshot of a verified cache. Omit to use the bundled file. */
  catalog?: TranslationPack;
  onProgress?: (message: string) => void;
}

export interface TranslationRule {
  original: string;
  chinese: string;
  regex?: boolean;
  flags?: string;
  replaceAll?: boolean;
}

export interface TranslationPipelineOptions {
  preRules?: TranslationRule[];
  postRules?: TranslationRule[];
}

export interface TargetExtensionInfo {
  name: string;
  version: string;
  path: string;
  packageJsonPath: string;
}

export type TranslationMap = Record<string, string>;

export interface RuleExpiry {
  expireAt: string;
  removeAt: string;
}

export interface SettingTextRule {
  key: string;
  field: "description" | "markdownDescription" | "enumDescriptions";
  original: string;
  chinese: string;
}

export interface TranslationPack {
  meta: {
    name: string;
    description: string;
    version: string;
    updatedAt?: string;
    targetExtension: string;
  };
  locale: string;
  testedExtensionVersion: string;
  ui: TranslationMap;
  uiRules?: TranslationRule[];
  absentUi?: Record<string, RuleExpiry>;
  absentSettings?: Record<string, RuleExpiry>;
  pending?: {
    webview?: TranslationMap;
    templates?: Array<TranslationRule & { sample: string }>;
    settings?: TranslationMap;
    settingEntries?: SettingTextRule[];
  };
  skippedUi?: Array<{ original: string; reason: string; regex?: boolean; flags?: string }>;
  host: TranslationMap;
  rawFragments: TranslationMap;
  package: TranslationMap;
  settings?: SettingsTranslationMap;
}

export interface SettingsTranslationMap {
  entries?: SettingTextRule[];
  descriptions?: TranslationMap;
  markdownDescriptions?: TranslationMap;
  enumDescriptions?: Record<string, string[]>;
  enumTexts?: Record<string, TranslationMap>;
  texts?: TranslationMap;
}

export interface PatchFileResult {
  relativePath: string;
  absolutePath: string;
  replacementCount: number;
  sha256Before: string;
  sha256After: string;
}

export interface BackupFileEntry extends PatchFileResult {
  backupPath: string;
}

export interface BackupManifest {
  hostCheck?: "pending" | "failed";
  rulesHash?: string;
  toolVersion: string;
  targetExtension: string;
  targetVersion: string;
  createdAt: string;
  targetPath: string;
  files: BackupFileEntry[];
}

export interface PatchReport {
  operation: PatchOperation;
  targetPath: string;
  targetVersion: string;
  createdAt: string;
  files: PatchFileResult[];
  backupPath?: string;
  dryRun?: boolean;
  patched?: boolean;
  backupFound?: boolean;
  availableReplacements?: number;
  warnings: string[];
  errors: string[];
}

export interface PatchStatus {
  target: TargetExtensionInfo;
  patched: boolean;
  backupFound: boolean;
  latestBackupAt?: string;
  versionMismatch: boolean;
  availableReplacements: number;
  files: PatchFileResult[];
}

export interface ReplacementResult {
  content: string;
  count: number;
}

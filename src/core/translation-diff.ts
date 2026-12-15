import { TranslationPack } from "./types";

export interface ReferenceTranslationRule {
  original: string;
  chinese: string;
}

export interface TranslationDiffItem {
  source: string;
  reference: string;
  current?: string;
  section?: string;
}

export interface TranslationDiffReport {
  referenceRules: number;
  currentSources: number;
  missing: TranslationDiffItem[];
  conflicts: TranslationDiffItem[];
  ipcSuspects: TranslationDiffItem[];
}

function unwrapJsonString(value: string): string {
  if (!value.startsWith("\"") || !value.endsWith("\"")) return value;
  try {
    const parsed = JSON.parse(value) as unknown;
    return typeof parsed === "string" ? parsed : value;
  } catch {
    return value;
  }
}

function looksLikeProtocolIdentifier(value: string): boolean {
  return /^[a-z][a-z0-9]*(?:_[a-z0-9]+)+$/.test(value);
}

export function compareTranslationRules(
  current: TranslationPack,
  referenceRules: ReferenceTranslationRule[]
): TranslationDiffReport {
  const currentBySource = new Map<string, { translation: string; section: string }>();
  for (const rule of current.uiRules ?? []) {
    const source = unwrapJsonString(rule.original);
    if (!currentBySource.has(source)) {
      currentBySource.set(source, { translation: unwrapJsonString(rule.chinese), section: "uiRules" });
    }
  }
  for (const section of ["ui", "host", "rawFragments", "package"] as const) {
    for (const [source, translation] of Object.entries(current[section])) {
      if (!currentBySource.has(source)) currentBySource.set(source, { translation, section });
    }
  }

  const missing: TranslationDiffItem[] = [];
  const conflicts: TranslationDiffItem[] = [];
  const ipcSuspects: TranslationDiffItem[] = [];
  const seen = new Set<string>();
  for (const rule of referenceRules) {
    const source = unwrapJsonString(rule.original);
    if (seen.has(source)) continue;
    seen.add(source);
    const reference = unwrapJsonString(rule.chinese);
    const existing = currentBySource.get(source);
    const item: TranslationDiffItem = {
      source,
      reference,
      current: existing?.translation,
      section: existing?.section
    };
    if (!existing) missing.push(item);
    else if (existing.translation !== reference) conflicts.push(item);
    if (looksLikeProtocolIdentifier(source)) ipcSuspects.push(item);
  }
  return {
    referenceRules: referenceRules.length,
    currentSources: currentBySource.size,
    missing,
    conflicts,
    ipcSuspects
  };
}

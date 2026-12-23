import path from "node:path";
import { RuleExpiry, SettingTextRule, TranslationMap, TranslationPack, TranslationRule } from "./types";
import { readJson } from "../utils/storage";

export function defaultTranslationPath(): string {
  const candidates = [
    path.resolve(__dirname, "../../translations/zh-CN.json"),
    path.resolve(__dirname, "../../../translations/zh-CN.json"),
    path.resolve(process.cwd(), "translations/zh-CN.json")
  ];
  return candidates.find(candidate => require("node:fs").existsSync(candidate)) ?? candidates[0];
}

function validateMap(name: string, map: unknown): asserts map is TranslationMap {
  if (!map || typeof map !== "object" || Array.isArray(map)) throw new Error(`翻译组 ${name} 必须是对象。`);
  for (const [source, target] of Object.entries(map)) {
    if (!source) throw new Error(`翻译组 ${name} 包含空 source。`);
    if (typeof target !== "string" || !target) throw new Error(`翻译 ${name}.${source} 的 target 无效。`);
  }
}

function validatePending(name: string, entries: unknown): void {
  if (!entries || typeof entries !== "object" || Array.isArray(entries)
      || Object.entries(entries).some(([source, target]) => !source || typeof target !== "string")) {
    throw new Error(`待译组 ${name} 无效。`);
  }
}

function validatePattern(rule: Pick<TranslationRule, "original" | "regex" | "flags">, location: string): void {
  if ((rule.regex !== undefined && typeof rule.regex !== "boolean") ||
      (rule.flags !== undefined && typeof rule.flags !== "string")) {
    throw new Error(`${location} 的正则选项无效。`);
  }
  if (!rule.regex) return;
  try {
    const expression = new RegExp(rule.original, rule.flags ?? "g");
    if ("chinese" in rule && typeof rule.chinese === "string") {
      const captures = new RegExp(`(?:${expression.source})|`, expression.flags.replace(/[gy]/g, "")).exec("")!.length - 1;
      for (const match of rule.chinese.matchAll(/\$\$|\$([1-9]\d?)/g)) {
        if (match[1] && Number(match[1]) > captures) throw new Error("无效捕获组");
      }
    }
  } catch {
    throw new Error(`${location} 的正则表达式或捕获组引用无效。`);
  }
}

export function settingRuleId(rule: SettingTextRule): string {
  return JSON.stringify([rule.key, rule.field, rule.original]);
}

function validateSettingEntries(entries: SettingTextRule[] | undefined, pending: boolean): void {
  if (entries === undefined) return;
  if (!Array.isArray(entries)) throw new Error("设置词条必须是数组。");
  const seen = new Set<string>();
  for (const [index, rule] of entries.entries()) {
    if (!rule || typeof rule.key !== "string" || !rule.key || typeof rule.original !== "string" || !rule.original
        || typeof rule.chinese !== "string" || (!pending && !rule.chinese.trim())
        || !["description", "markdownDescription", "enumDescriptions"].includes(rule.field)) {
      throw new Error(`设置词条 [${index}] 无效。`);
    }
    const key = settingRuleId(rule);
    if (seen.has(key)) throw new Error(`设置词条 [${index}] 重复。`);
    seen.add(key);
  }
}

function validateExpiry(group: string, expiry: Record<string, RuleExpiry> | undefined): void {
  if (expiry === undefined) return;
  if (!expiry || typeof expiry !== "object" || Array.isArray(expiry)) throw new Error(`${group} 必须是对象。`);
  const validDate = (value: unknown): value is string => typeof value === "string"
    && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value))
    && new Date(value).toISOString().slice(0, 10) === value;
  for (const [key, dates] of Object.entries(expiry)) {
    if (!key || !dates || !validDate(dates.expireAt) || !validDate(dates.removeAt) || dates.removeAt < dates.expireAt) {
      throw new Error(`${group} 的待清理日期无效：${key}`);
    }
  }
}

export async function loadTranslationPack(file = defaultTranslationPath()): Promise<TranslationPack> {
  const pack = await readJson<TranslationPack>(file);
  if (!pack.meta || pack.meta.targetExtension !== "anthropic.claude-code") throw new Error("翻译表 meta 无效。 ");
  if (pack.locale !== "zh-CN" || !pack.testedExtensionVersion) throw new Error("翻译表语言或测试版本无效。 ");
  validateMap("ui", pack.ui);
  if (pack.pending?.webview !== undefined) validatePending("webview", pack.pending.webview);
  if (pack.pending?.settings !== undefined) validatePending("settings", pack.pending.settings);
  validateSettingEntries(pack.pending?.settingEntries, true);
  validateSettingEntries(pack.settings?.entries, false);
  if (pack.pending?.templates !== undefined) {
    if (!Array.isArray(pack.pending.templates)) throw new Error("模板待译组无效。");
    const seen = new Set<string>();
    for (const [index, rule] of pack.pending.templates.entries()) {
      const location = `pending.templates[${index}]`;
      if (!rule || rule.regex !== true || typeof rule.original !== "string" || !rule.original ||
          typeof rule.chinese !== "string" || typeof rule.sample !== "string" || seen.has(rule.original)) {
        throw new Error(`${location} 无效或重复。`);
      }
      validatePattern(rule, location);
      seen.add(rule.original);
    }
  }
  if (pack.uiRules !== undefined) {
    if (!Array.isArray(pack.uiRules)) throw new Error("翻译组 uiRules 无效。");
    const seen = new Set<string>();
    for (const [index, rule] of pack.uiRules.entries()) {
      const location = `uiRules[${index}]`;
      if (!rule || typeof rule.original !== "string" || !rule.original ||
          typeof rule.chinese !== "string" || !rule.chinese.trim()) {
        throw new Error(`${location} 缺少原文或译文。`);
      }
      validatePattern(rule, location);
      if (rule.regex && /^(?:""|''|``)/.test(rule.chinese)) {
        throw new Error(`${location} 的正则译文可能有重复引号。`);
      }
      const flags = rule.regex ? [...(rule.flags ?? "g")].sort().join("") : null;
      const key = JSON.stringify([rule.original, flags]);
      if (seen.has(key)) throw new Error(`${location} 的翻译规则重复。`);
      seen.add(key);
    }
  }
  validateExpiry("absentUi", pack.absentUi);
  validateExpiry("absentSettings", pack.absentSettings);
  validateMap("host", pack.host);
  if (pack.skippedUi !== undefined && (!Array.isArray(pack.skippedUi) || pack.skippedUi.some(rule =>
    !rule || typeof rule.original !== "string" || !rule.original || typeof rule.reason !== "string" || !rule.reason
    || (rule.regex !== undefined && typeof rule.regex !== "boolean")
    || (rule.flags !== undefined && typeof rule.flags !== "string")
  ))) {
    throw new Error("翻译组 skippedUi 无效。");
  }
  for (const [index, rule] of (pack.skippedUi ?? []).entries()) validatePattern(rule, `skippedUi[${index}]`);
  validateMap("rawFragments", pack.rawFragments);
  validateMap("package", pack.package);
  if (pack.settings) {
    validateMap("settings.descriptions", pack.settings.descriptions ?? {});
    validateMap("settings.markdownDescriptions", pack.settings.markdownDescriptions ?? {});
    validateMap("settings.texts", pack.settings.texts ?? {});
    for (const [key, map] of Object.entries(pack.settings.enumTexts ?? {})) {
      validateMap(`settings.enumTexts.${key}`, map);
    }
    const enumDescriptions = pack.settings.enumDescriptions ?? {};
    for (const [key, values] of Object.entries(enumDescriptions)) {
      if (!key || !Array.isArray(values) || values.some(value => typeof value !== "string" || !value)) {
        throw new Error(`翻译组 settings.enumDescriptions.${key} 无效。`);
      }
    }
  }
  return pack;
}

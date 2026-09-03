import {
  ReplacementResult,
  TranslationMap,
  TranslationPack,
  TranslationPipelineOptions,
  TranslationRule,
  SettingsTranslationMap
} from "./types";

function replaceAll(source: string, from: string, to: string): ReplacementResult {
  const parts = source.split(from);
  return parts.length === 1 ? { content: source, count: 0 } : { content: parts.join(to), count: parts.length - 1 };
}

export function extractIpcValues(source: string): Set<string> {
  const values = new Set<string>();
  const calls = /\b(?:sendRequest|postMessage)\s*\(/g;
  let call: RegExpExecArray | null;
  while ((call = calls.exec(source)) !== null) {
    const opening = calls.lastIndex - 1;
    let depth = 1;
    let quote = "";
    let escaped = false;
    let end = opening + 1;
    for (; end < source.length && depth > 0; end++) {
      const char = source[end];
      if (quote) {
        if (escaped) escaped = false;
        else if (char === "\\") escaped = true;
        else if (char === quote) quote = "";
        continue;
      }
      if (char === "\"" || char === "'" || char === "`") quote = char;
      else if (char === "(") depth++;
      else if (char === ")") depth--;
    }
    if (depth !== 0) continue;
    const argumentsSource = source.slice(opening + 1, end - 1);
    const properties = /\b(?:type|command)\s*:\s*(["'`])([^"'`]+)\1/g;
    let property: RegExpExecArray | null;
    while ((property = properties.exec(argumentsSource)) !== null) values.add(property[2]);
    calls.lastIndex = end;
  }
  return values;
}

function bareLiteral(value: string): string {
  if (value.length >= 2 && value[0] === value[value.length - 1] && "\"'`".includes(value[0])) {
    return value.slice(1, -1);
  }
  return value;
}

export function replaceJavaScript(
  source: string,
  translations: TranslationMap,
  protectedIpcValues = extractIpcValues(source)
): ReplacementResult {
  let content = source;
  let count = 0;
  for (const [english, chinese] of Object.entries(translations)) {
    if (protectedIpcValues.has(english)) continue;
    const forms: Array<[string, string]> = [
      [JSON.stringify(english), JSON.stringify(chinese)],
      [`'${english.replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'`, `'${chinese.replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'`],
      [`\`${english.replace(/\\/g, "\\\\").replace(/`/g, "\\`")}\``, `\`${chinese.replace(/\\/g, "\\\\").replace(/`/g, "\\`")}\``]
    ];
    for (const [from, to] of forms) {
      const result = replaceAll(content, from, to);
      content = result.content;
      count += result.count;
    }
  }
  return { content, count };
}

export function applyTranslationRules(
  source: string,
  rules: TranslationRule[],
  protectedIpcValues = extractIpcValues(source)
): ReplacementResult {
  let content = source;
  let count = 0;
  for (const rule of rules) {
    if (!rule?.original || !rule?.chinese) continue;
    if (!rule.regex && protectedIpcValues.has(bareLiteral(rule.original))) continue;
    if (rule.regex) {
      const expression = new RegExp(rule.original, rule.flags ?? "g");
      const matches = expression.global
        ? (content.match(expression)?.length ?? 0)
        : (expression.test(content) ? 1 : 0);
      expression.lastIndex = 0;
      content = content.replace(expression, rule.chinese);
      count += matches;
      continue;
    }
    if (rule.replaceAll === false) {
      if (content.includes(rule.original)) {
        content = content.replace(rule.original, rule.chinese);
        count += 1;
      }
      continue;
    }
    const result = replaceAll(content, rule.original, rule.chinese);
    content = result.content;
    count += result.count;
  }
  return { content, count };
}

export function replaceRawFragments(source: string, translations: TranslationMap): ReplacementResult {
  let content = source;
  let count = 0;
  for (const [english, chinese] of Object.entries(translations)) {
    const result = replaceAll(content, english, chinese);
    content = result.content;
    count += result.count;
  }
  return { content, count };
}

function translateJson(value: unknown, translations: TranslationMap): { value: unknown; count: number } {
  if (typeof value === "string") {
    const target = translations[value];
    return target === undefined ? { value, count: 0 } : { value: target, count: 1 };
  }
  if (Array.isArray(value)) {
    let count = 0;
    const translated = value.map(item => {
      const result = translateJson(item, translations);
      count += result.count;
      return result.value;
    });
    return { value: translated, count };
  }
  if (value && typeof value === "object") {
    let count = 0;
    const translated: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) {
      const result = translateJson(item, translations);
      translated[key] = result.value;
      count += result.count;
    }
    return { value: translated, count };
  }
  return { value, count: 0 };
}

function applySettingsTranslations(root: unknown, settings: SettingsTranslationMap): number {
  if (!root || typeof root !== "object") return 0;
  const contributes = (root as Record<string, unknown>).contributes;
  if (!contributes || typeof contributes !== "object") return 0;
  const configuration = (contributes as Record<string, unknown>).configuration;
  const configurations = Array.isArray(configuration) ? configuration : [configuration];
  let count = 0;
  for (const item of configurations) {
    if (!item || typeof item !== "object") continue;
    const properties = (item as Record<string, unknown>).properties;
    if (!properties || typeof properties !== "object") continue;
    for (const [key, rawProperty] of Object.entries(properties)) {
      if (!rawProperty || typeof rawProperty !== "object") continue;
      const property = rawProperty as Record<string, unknown>;
      const description = settings.descriptions?.[key];
      if (description && property.description !== description) {
        property.description = description;
        count++;
      }
      const markdownDescription = settings.markdownDescriptions?.[key];
      if (markdownDescription && property.markdownDescription !== markdownDescription) {
        property.markdownDescription = markdownDescription;
        count++;
      }
      const enumDescriptions = settings.enumDescriptions?.[key];
      if (enumDescriptions && JSON.stringify(property.enumDescriptions) !== JSON.stringify(enumDescriptions)) {
        property.enumDescriptions = enumDescriptions;
        count++;
      }
    }
  }
  return count;
}

export function replacePackageJson(
  source: string,
  translations: TranslationMap,
  settings: SettingsTranslationMap = {}
): ReplacementResult {
  const parsed = JSON.parse(source) as unknown;
  const result = translateJson(parsed, translations);
  const settingsCount = applySettingsTranslations(result.value, settings);
  return { content: `${JSON.stringify(result.value, null, "\t")}\n`, count: result.count + settingsCount };
}

export function replaceFile(
  relativePath: string,
  source: string,
  pack: TranslationPack,
  options: TranslationPipelineOptions = {}
): ReplacementResult {
  if (relativePath === "webview/index.js") {
    const protectedIpcValues = extractIpcValues(source);
    const before = applyTranslationRules(source, options.preRules ?? [], protectedIpcValues);
    const strings = replaceJavaScript(before.content, pack.ui, protectedIpcValues);
    const fragments = replaceRawFragments(strings.content, pack.rawFragments);
    const after = applyTranslationRules(fragments.content, options.postRules ?? [], protectedIpcValues);
    return { content: after.content, count: before.count + strings.count + fragments.count + after.count };
  }
  if (relativePath === "extension.js") return replaceJavaScript(source, pack.host);
  if (relativePath === "package.json") return replacePackageJson(source, pack.package, pack.settings);
  throw new Error(`不允许修改非白名单文件：${relativePath}`);
}

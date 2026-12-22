import { guardScript } from "./guard";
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

function replaceExactPatterns(
  source: string,
  rules: TranslationRule[],
  protectedIpcValues: Set<string>
): ReplacementResult {
  const patterns: string[] = [];
  const targets = new Map<string, string>();
  for (const rule of rules) {
    if (!rule?.original || !rule?.chinese || protectedIpcValues.has(bareLiteral(rule.original))) continue;
    if (!targets.has(rule.original)) patterns.push(rule.original);
    targets.set(rule.original, rule.chinese);
  }
  if (patterns.length === 0) return { content: source, count: 0 };
  const automaton = buildAhoCorasick(patterns);
  const matches = automaton.search(source);
  matches.sort((a, b) => a.start - b.start || b.end - a.end);
  let content = "";
  let last = 0;
  let count = 0;
  for (const match of matches) {
    if (match.start < last) continue;
    const original = patterns[match.index];
    content += source.slice(last, match.start) + (targets.get(original) ?? original);
    last = match.end;
    count++;
  }
  if (count === 0) return { content: source, count: 0 };
  content += source.slice(last);
  return { content, count };
}

function buildAhoCorasick(patterns: string[]) {
  const next: Array<Map<number, number>> = [new Map()];
  const fail = [0];
  const out: number[][] = [[]];
  for (let patternIndex = 0; patternIndex < patterns.length; patternIndex++) {
    let node = 0;
    for (let i = 0; i < patterns[patternIndex].length; i++) {
      const character = patterns[patternIndex].charCodeAt(i);
      let child = next[node].get(character);
      if (child === undefined) {
        child = next.length;
        next.push(new Map());
        fail.push(0);
        out.push([]);
        next[node].set(character, child);
      }
      node = child;
    }
    out[node].push(patternIndex);
  }
  const queue: number[] = [];
  for (const child of next[0].values()) queue.push(child);
  let head = 0;
  while (head < queue.length) {
    const node = queue[head++];
    for (const [character, child] of next[node]) {
      let fallback = fail[node];
      while (fallback !== 0 && !next[fallback].has(character)) fallback = fail[fallback];
      const fallbackChild = next[fallback].get(character) ?? 0;
      fail[child] = fallbackChild === child ? 0 : fallbackChild;
      if (out[fail[child]].length > 0) out[child].push(...out[fail[child]]);
      queue.push(child);
    }
  }
  return {
    search(text: string) {
      const matches: Array<{ start: number; end: number; index: number }> = [];
      let node = 0;
      for (let i = 0; i < text.length; i++) {
        const character = text.charCodeAt(i);
        while (node !== 0 && !next[node].has(character)) node = fail[node];
        node = next[node].get(character) ?? 0;
        for (const index of out[node]) {
          const end = i + 1;
          matches.push({ start: end - patterns[index].length, end, index });
        }
      }
      return matches;
    }
  };
}

export function replaceJavaScript(
  source: string,
  translations: TranslationMap,
  protectedIpcValues = extractIpcValues(source)
): ReplacementResult {
  const rules: TranslationRule[] = [];
  for (const [english, chinese] of Object.entries(translations)) {
    if (protectedIpcValues.has(english)) continue;
    const forms: Array<[string, string]> = [
      [JSON.stringify(english), JSON.stringify(chinese)],
      [`'${english.replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'`, `'${chinese.replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'`],
      ["`" + english.replace(/\\/g, "\\\\").replace(/`/g, "\\`").replace(/\$\{/g, "\\${") + "`", "`" + chinese.replace(/\\/g, "\\\\").replace(/`/g, "\\`").replace(/\$\{/g, "\\${") + "`"]
    ];
    for (const [original, chinese] of forms) rules.push({ original, chinese });
  }
  return replaceExactPatterns(source, rules, protectedIpcValues);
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
      const ipcMatcherFlags = (rule.flags ?? "g").replace(/[gy]/g, "");
      const matcher = new RegExp(rule.original, ipcMatcherFlags);
      const touchesIpcValue = [...protectedIpcValues].some(value => {
        return matcher.test(JSON.stringify(value)) || matcher.test("'" + value + "'") || matcher.test("`" + value + "`");
      });
      if (touchesIpcValue) continue;
      const windowed = replaceBoundedRegex(content, rule);
      if (windowed) {
        content = windowed.content;
        count += windowed.count;
        continue;
      }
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

// Only use windows for a literal prefix followed by bounded captures and literal text.
// Other patterns use the native full-source replacement, including contextual tokens.
function replaceBoundedRegex(source: string, rule: TranslationRule): ReplacementResult | undefined {
  if ((rule.flags ?? "g") !== "g" || /\$(?:`|'|<)/.test(rule.chinese)) return;
  const boundedCapture = String.raw`([^,\]\[]{1,300})`;
  const segments = rule.original.split(boundedCapture);
  if (segments.length < 2 || !/^[^\\()[\]{}|*+?^$.]{4,}$/.test(segments[0])) return;
  if (!segments.every(segment => /^[^\\()[\]{}|*+?^$.]*$/.test(segment))) return;
  const prefix = segments[0];
  const maxLength = segments.reduce((sum, segment) => sum + segment.length, 300 * (segments.length - 1));
  const expression = new RegExp(rule.original, "y");
  const out: string[] = [];
  let end = 0;
  let count = 0;
  for (let start = source.indexOf(prefix); start !== -1; start = source.indexOf(prefix, start + 1)) {
    if (start < end) continue;
    const window = source.slice(start, start + maxLength);
    expression.lastIndex = 0;
    const match = expression.exec(window);
    if (!match) continue;
    expression.lastIndex = 0;
    out.push(source.slice(end, start), match[0].replace(expression, rule.chinese));
    end = start + match[0].length;
    count++;
  }
  return count ? { content: out.join("") + source.slice(end), count } : { content: source, count: 0 };
}

function applyBundledRules(source: string, rules: TranslationRule[], protectedIpcValues: Set<string>): ReplacementResult {
  const regexResult = applyTranslationRules(source, rules.filter(rule => rule.regex), protectedIpcValues);
  const staticResult = replaceExactPatterns(regexResult.content, rules.filter(rule => !rule.regex), protectedIpcValues);
  return { content: staticResult.content, count: regexResult.count + staticResult.count };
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


function applySettingsTranslations(root: unknown, settings: SettingsTranslationMap): number {
  if (!root || typeof root !== "object") return 0;
  const contributes = (root as Record<string, unknown>).contributes;
  if (!contributes || typeof contributes !== "object") return 0;
  const configuration = (contributes as Record<string, unknown>).configuration;
  const configurations = Array.isArray(configuration) ? configuration : [configuration];
  let count = 0;
  const entries = new Map((settings.entries ?? []).map(rule =>
    [JSON.stringify([rule.key, rule.field, rule.original]), rule.chinese]));
  for (const item of configurations) {
    if (!item || typeof item !== "object") continue;
    const properties = (item as Record<string, unknown>).properties;
    if (!properties || typeof properties !== "object") continue;
    for (const [key, rawProperty] of Object.entries(properties)) {
      if (!rawProperty || typeof rawProperty !== "object") continue;
      const property = rawProperty as Record<string, unknown>;
      const translate = (field: string, original: unknown) => typeof original === "string"
        ? entries.get(JSON.stringify([key, field, original]))
        : undefined;
      const description = translate("description", property.description) ?? settings.descriptions?.[key];
      if (description && property.description !== description) {
        property.description = description;
        count++;
      }
      const markdownDescription = translate("markdownDescription", property.markdownDescription) ?? settings.markdownDescriptions?.[key];
      if (markdownDescription && property.markdownDescription !== markdownDescription) {
        property.markdownDescription = markdownDescription;
        count++;
      }
      const enumTexts = settings.enumTexts?.[key];
      const hasScopedEnum = settings.entries?.some(rule => rule.key === key && rule.field === "enumDescriptions");
      const enumDescriptions = enumTexts || hasScopedEnum
        ? Array.isArray(property.enumDescriptions)
          ? property.enumDescriptions.map(value => translate("enumDescriptions", value) ??
              (typeof value === "string" && enumTexts && Object.hasOwn(enumTexts, value) ? enumTexts[value] : value))
          : undefined
        : settings.enumDescriptions?.[key];
      if (enumDescriptions && JSON.stringify(property.enumDescriptions) !== JSON.stringify(enumDescriptions)) {
        property.enumDescriptions = enumDescriptions;
        count++;
      }
    }
  }
  return count;
}

export const packageDisplayFields = new Set([
  "title", "name", "description", "markdownDescription", "shortTitle", "category", "detail", "contents", "enumDescriptions"
]);

function applyPackageTextTranslations(root: unknown, translations: TranslationMap): number {
  if (!root || typeof root !== "object" || Object.keys(translations).length === 0) return 0;
  const contributes = (root as Record<string, unknown>).contributes;
  if (!contributes || typeof contributes !== "object") return 0;
  let count = 0;
  const walk = (node: unknown): void => {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) {
      for (const item of node) walk(item);
      return;
    }
    const record = node as Record<string, unknown>;
    for (const [key, value] of Object.entries(record)) {
      if (["command", "when", "enablement", "default", "enum", "configurationDefaults", "args", "icon", "id"].includes(key)) continue;
      if (key === "enumDescriptions" && Array.isArray(value)) {
        record[key] = value.map(item => {
          if (typeof item !== "string" || !Object.hasOwn(translations, item) || translations[item] === item) return item;
          count++;
          return translations[item];
        });
      } else if (typeof value === "string" && packageDisplayFields.has(key)) {
        const translated = Object.hasOwn(translations, value) ? translations[value] : undefined;
        if (translated && translated !== value) {
          record[key] = translated;
          count++;
        }
      } else {
        walk(value);
      }
    }
  };
  walk(contributes);
  return count;
}

export function replacePackageJson(
  source: string,
  translations: TranslationMap,
  settings: SettingsTranslationMap = {}
): ReplacementResult {
  const parsed = JSON.parse(source) as unknown;
  const texts = { ...translations, ...settings.texts };
  let count = applyPackageTextTranslations(parsed, texts);
  if (parsed && typeof parsed === "object") {
    const manifest = parsed as Record<string, unknown>;
    for (const key of ["description", "displayName"]) {
      const value = manifest[key];
      if (typeof value === "string" && Object.hasOwn(texts, value) && texts[value] !== value) {
        manifest[key] = texts[value];
        count++;
      }
    }
  }
  count += applySettingsTranslations(parsed, settings);
  return { content: count ? `${JSON.stringify(parsed, null, "\t")}\n` : source, count };
}

function translateFile(
  relativePath: string,
  source: string,
  pack: TranslationPack,
  options: TranslationPipelineOptions = {}
): ReplacementResult {
  if (relativePath === "webview/index.js") {
    const protectedIpcValues = extractIpcValues(source);
    const before = applyTranslationRules(source, options.preRules ?? [], protectedIpcValues);
    const referenceRules = applyBundledRules(before.content, pack.uiRules ?? [], protectedIpcValues);
    const strings = replaceJavaScript(referenceRules.content, pack.ui, protectedIpcValues);
    const fragments = replaceRawFragments(strings.content, pack.rawFragments);
    const after = applyTranslationRules(fragments.content, options.postRules ?? [], protectedIpcValues);
    return { content: after.content, count: before.count + referenceRules.count + strings.count + fragments.count + after.count };
  }
  if (relativePath === "extension.js") return replaceJavaScript(source, pack.host);
  if (relativePath === "package.json") return replacePackageJson(source, pack.package, pack.settings);
  throw new Error(`不允许修改非白名单文件：${relativePath}`);
}

function guardResult(file: string, source: string, result: ReplacementResult): ReplacementResult {
  if (file === "package.json" || !result.count) return result;
  const content = guardScript(file, source, result.content, true);
  return { content, count: content === source ? 0 : result.count };
}

export function replaceFile(file: string, source: string, pack: TranslationPack, options: TranslationPipelineOptions = {}) {
  return guardResult(file, source, translateFile(file, source, pack, options));
}

export async function replaceFileInBatches(
  relativePath: string,
  source: string,
  pack: TranslationPack,
  options: TranslationPipelineOptions,
  onProgress: (message: string) => void
): Promise<ReplacementResult> {
  if (relativePath !== "webview/index.js") return replaceFile(relativePath, source, pack, options);
  const protectedIpcValues = extractIpcValues(source);
  const before = applyTranslationRules(source, options.preRules ?? [], protectedIpcValues);
  const rules = pack.uiRules ?? [];
  const regexRules = rules.filter(rule => rule.regex);
  let { content, count } = before;
  for (let i = 0; i < regexRules.length; i += 25) {
    onProgress(`翻译 Webview 正则规则 ${Math.min(i + 25, regexRules.length)}/${regexRules.length}`);
    await new Promise<void>(resolve => setImmediate(resolve));
    const result = applyTranslationRules(content, regexRules.slice(i, i + 25), protectedIpcValues);
    content = result.content;
    count += result.count;
  }
  const staticRules = replaceExactPatterns(content, rules.filter(rule => !rule.regex), protectedIpcValues);
  const strings = replaceJavaScript(staticRules.content, pack.ui, protectedIpcValues);
  const fragments = replaceRawFragments(strings.content, pack.rawFragments);
  const after = applyTranslationRules(fragments.content, options.postRules ?? [], protectedIpcValues);
  return guardResult(relativePath, source, { content: after.content, count: count + staticRules.count + strings.count + fragments.count + after.count });
}

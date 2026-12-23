import path from "node:path";
import { extractIpcValues, packageDisplayFields, replaceFile } from "../core/replacement";
import { defaultTranslationPath, loadTranslationPack, settingRuleId } from "../core/translation";
import { RuleExpiry, SettingTextRule, TranslationMap, TranslationPack } from "../core/types";
import { writeJson } from "../utils/storage";
import { collectResiduals, readScanInput } from "./check-residual";

function promote(pending: TranslationMap, candidates: string[], active: TranslationMap) {
  const current = new Set(candidates);
  const merged = mergeCandidates(pending, candidates);
  let promoted = 0;
  for (const [original, chinese] of Object.entries(merged)) {
    if (!chinese.trim() || chinese.trim() === original.trim() || !current.has(original) || Object.hasOwn(active, original)) continue;
    Object.defineProperty(active, original, { value: chinese, enumerable: true, writable: true, configurable: true });
    delete merged[original];
    promoted++;
  }
  return { pending: merged, promoted };
}

function settingsCandidates(original: string, pack: TranslationPack) {
  const manifest = JSON.parse(original);
  const before = manifest.contributes;
  const after = JSON.parse(replaceFile("package.json", original, pack).content).contributes;
  const candidates = new Set<string>();
  const collect = (value: unknown, translated: unknown, field: string): void => {
    if (["default", "enum", "command", "when", "icon", "enablement", "configurationDefaults"].includes(field)) return;
    if (typeof value === "string") {
      if (value === translated && packageDisplayFields.has(field)
          && /[a-z]{2}/i.test(value) && !/[\p{Script=Han}]/u.test(value)) candidates.add(value);
      return;
    }
    if (Array.isArray(value) && Array.isArray(translated)) {
      value.forEach((entry, index) => collect(entry, translated[index], field));
    } else if (value && translated && typeof value === "object" && typeof translated === "object") {
      for (const [key, entry] of Object.entries(value)) {
        collect(entry, (translated as Record<string, unknown>)[key], key);
      }
    }
  };
  collect(before, after, "");
  const entries = new Map<string, SettingTextRule>();
  const originals = new Set<string>();
  let localized = false;
  const configurations = (value: unknown) => Array.isArray(value) ? value : [value];
  const afterConfigs = configurations(after?.configuration);
  configurations(before?.configuration).forEach((config, index) => {
    for (const [key, value] of Object.entries(config?.properties ?? {})) {
      const property = value as Record<string, unknown> | null;
      const translated = afterConfigs[index]?.properties?.[key];
      for (const field of ["description", "markdownDescription", "enumDescriptions"] as const) {
        const values = property?.[field];
        const replacements = translated?.[field];
        (Array.isArray(values) ? values : [values]).forEach((original, offset) => {
          const current = Array.isArray(replacements) ? replacements[offset] : replacements;
          if (typeof original !== "string") return;
          const entry = { key, field, original, chinese: "" };
          const id = settingRuleId(entry);
          originals.add(id);
          if (/[\p{Script=Han}]/u.test(original)) localized = true;
          if (original === current && /[a-z]{2}/i.test(original) && !/[\p{Script=Han}]/u.test(original)) {
            entries.set(id, entry);
          }
        });
      }
    }
  });
  for (const entry of entries.values()) candidates.delete(entry.original);
  return { generic: [...candidates].sort(), entries: [...entries.values()], originals, localized, manifest };
}

function trackAbsent(
  keys: string[],
  isPresent: (key: string) => boolean,
  previous: Record<string, RuleExpiry> | undefined
) {
  const now = Date.now();
  const today = new Date(now).toISOString().slice(0, 10);
  const removeAt = new Date(now + 40 * 86400_000).toISOString().slice(0, 10);
  const absent = Object.fromEntries(keys.filter(key => !isPresent(key)).map(key => [
    key, previous && Object.hasOwn(previous, key) ? previous[key] : { expireAt: today, removeAt }
  ]));
  const eligible = Object.keys(absent).filter(key => absent[key].removeAt <= today);
  return { absent, eligible };
}

function mergeCandidates(pending: TranslationMap, candidates: string[]): TranslationMap {
  return Object.fromEntries([...new Set([...Object.keys(pending), ...candidates])]
    .map(text => [text, Object.hasOwn(pending, text) ? pending[text] : ""]));
}

async function main(args: string[]): Promise<void> {
  const [scope] = args;
  if (args.includes("--help") || !scope) {
    console.log("Usage: npm run sync:translations -- <webview|settings|all> [--target <dir> | --file <source>] [--ver <version>] [--catalog <json>] [--out <json>] [--clean | --write [--prune]]");
    return;
  }
  if (!["webview", "settings", "all"].includes(scope)) throw new Error("请选择 webview、settings 或 all。");
  let targetPath: string | undefined;
  let version: string | undefined;
  let sourceFile: string | undefined;
  let catalog: string | undefined;
  let output: string | undefined;
  let write = false;
  let prune = false;
  let clean = false;
  for (let i = 1; i < args.length; i++) {
    if (args[i] === "--write") write = true;
    else if (args[i] === "--clean") clean = true;
    else if (args[i] === "--file" && args[i + 1] && !args[i + 1].startsWith("--")) sourceFile = args[++i];
    else if (args[i] === "--catalog" && args[i + 1] && !args[i + 1].startsWith("--")) catalog = args[++i];
    else if (args[i] === "--out" && args[i + 1] && !args[i + 1].startsWith("--")) output = args[++i];
    else if (args[i] === "--prune") prune = true;
    else if (args[i] === "--ver" && args[i + 1] && !args[i + 1].startsWith("--")) version = args[++i];
    else if (args[i] === "--target" && args[i + 1] && !args[i + 1].startsWith("--")) targetPath = args[++i];
    else throw new Error(`参数无效：${args[i]}`);
  }
  if (clean && (write || prune)) throw new Error("--clean 只用于导出候选，不能与 --write 或 --prune 一起用。");
  if (sourceFile && scope === "all") throw new Error("--file 需要选择 webview 或 settings。");

  const file = catalog ?? defaultTranslationPath();
  if ((sourceFile && path.resolve(sourceFile) === path.resolve(file)) ||
      (output && [sourceFile, file, defaultTranslationPath()].some(input => input && path.resolve(input) === path.resolve(output)))) {
    throw new Error("输出不能覆盖输入文件或翻译词库。");
  }
  const [pack, webview, settings] = await Promise.all([
    loadTranslationPack(file),
    scope === "settings" ? undefined : readScanInput(sourceFile, targetPath, version, "webview/index.js"),
    scope === "webview" ? undefined : readScanInput(sourceFile, targetPath, version, "package.json")
  ]);
  const inputPaths = [webview && (sourceFile ?? path.join(webview.path, "webview/index.js")),
    settings && (sourceFile ?? path.join(settings.path, "package.json"))];
  if (inputPaths.some(input => input && [output, write ? file : undefined].some(destination =>
    destination && path.resolve(input) === path.resolve(destination)))) {
    throw new Error("输出不能覆盖扫描目标。");
  }
  const baseline = JSON.stringify(pack);
  const pending: NonNullable<TranslationPack["pending"]> = clean ? {} : { ...pack.pending };
  const counts: Record<string, { candidates: number; promoted: number; displayCandidates?: number }> = {};
  const retired: { webview: string[]; settings: SettingTextRule[] } = { webview: [], settings: [] };
  if (webview) {
    const source = webview.source;
    const preview = replaceFile("webview/index.js", source, pack);
    const { candidates, displayCandidates, templateCandidates } = collectResiduals(preview.content, pack, extractIpcValues(source));
    const templates = new Map((pending.templates ?? []).map(rule => [rule.original, rule]));
    const activeRules = new Set((pack.uiRules ?? []).filter(rule => rule.regex).map(rule => rule.original));
    for (const rule of templateCandidates) {
      const previous = templates.get(rule.original);
      if (activeRules.has(rule.original)) {
        templates.delete(rule.original);
        continue;
      }
      templates.set(rule.original, { ...rule, chinese: previous?.chinese ?? "" });
    }
    pending.templates = [...templates.values()];
    const coveredParts = new Set(templateCandidates.flatMap(rule =>
      rule.sample.slice(1, -1).split(/\$\{[^{}]*\}/g).filter(part => part.trim())));
    const standalone = [...displayCandidates, ...candidates].filter(text =>
      !coveredParts.has(text) || preview.content.includes(JSON.stringify(text)));
    const result = promote(pending.webview ?? {}, standalone, pack.ui);
    pending.webview = result.pending;
    counts.webview = { candidates: candidates.length, promoted: result.promoted, displayCandidates: displayCandidates.length };
    if (!clean && webview.version === pack.testedExtensionVersion && !/[\p{Script=Han}]/u.test(source)) {
      const keys = (pack.uiRules ?? []).filter(rule => !rule.regex).map(rule => rule.original);
      const { absent, eligible } = trackAbsent(keys, key => source.includes(key), pack.absentUi);
      retired.webview = eligible;
      if (prune) {
        const expired = new Set(eligible);
        pack.uiRules = pack.uiRules?.filter(rule => rule.regex || !expired.has(rule.original));
        eligible.forEach(key => delete absent[key]);
      }
      pack.absentUi = absent;
    } else if (prune) {
      throw new Error("清理旧规则需要词库基准版本的英文原版 Webview。");
    }
  }
  if (settings) {
    const source = settings.source;
    const candidates = settingsCandidates(source, pack);
    const entryId = settingRuleId;
    const active = (pack.settings ??= {}).entries ??= [];
    const known = new Set(active.map(entryId));
    const draft = new Map((pending.settingEntries ?? []).map(entry => [entryId(entry), entry]));
    const scoped = new Set(candidates.entries.map(entry => entry.original));
    let promoted = 0;
    for (const entry of candidates.entries) {
      const id = entryId(entry);
      if (known.has(id)) continue;
      const chinese = draft.get(id)?.chinese ?? pending.settings?.[entry.original] ?? "";
      if (chinese.trim() && chinese.trim() !== entry.original.trim()) {
        active.push({ ...entry, chinese });
        known.add(id);
        draft.delete(id);
        promoted++;
      } else draft.set(id, { ...entry, chinese });
    }
    pending.settingEntries = [...draft.values()];
    const texts = (pack.settings ??= {}).texts ??= {};
    const result = promote(pending.settings ?? {}, candidates.generic.filter(text => !scoped.has(text)), texts);
    pending.settings = result.pending;
    counts.settings = { candidates: candidates.generic.length + candidates.entries.length, promoted: result.promoted + promoted };
    const { manifest } = candidates;
    const trusted = manifest.name === "claude-code" && typeof manifest.publisher === "string"
      && manifest.publisher.toLowerCase() === "anthropic" && manifest.version === pack.testedExtensionVersion
      && !candidates.localized && candidates.originals.size > 0;
    if (!clean && trusted) {
      const { absent, eligible } = trackAbsent(active.map(entryId), key => candidates.originals.has(key), pack.absentSettings);
      const expired = new Set(eligible);
      retired.settings = active.filter(entry => expired.has(entryId(entry)));
      if (prune) {
        pack.settings!.entries = active.filter(entry => !expired.has(entryId(entry)));
        eligible.forEach(key => delete absent[key]);
      }
      pack.absentSettings = absent;
    } else if (prune) {
      throw new Error("清理设置词条需要词库基准版本的官方英文 package.json。");
    }
  }
  pack.pending = pending;
  if (write) {
    const current = await loadTranslationPack(file);
    if (JSON.stringify(current) !== baseline) throw new Error("翻译表在扫描期间被修改，请重新运行命令。");
    await writeJson(file, pack);
  }
  const report = clean
    ? { source: { webview: webview?.path, settings: settings?.path }, catalogVersion: pack.testedExtensionVersion, counts, candidates: pending }
    : { targetVersion: webview?.version ?? settings?.version, written: write, counts, eligibleForRemoval: retired,
        ...(write ? { removed: prune ? retired : { webview: [], settings: [] } } : { pending }) };
  if (output) await writeJson(output, report);
  console.log(JSON.stringify(report, null, 2));
}

main(process.argv.slice(2)).catch(error => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});

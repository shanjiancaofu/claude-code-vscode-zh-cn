#!/usr/bin/env node

import { readJson } from "../utils/storage";
import { defaultTranslationPath, loadTranslationPack } from "../core/translation";
import { compareTranslationRules, ReferenceTranslationRule, TranslationDiffItem } from "../core/translation-diff";

interface ReferenceFile {
  translations?: ReferenceTranslationRule[];
}

function optionValue(args: string[], name: string): string | undefined {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : undefined;
}

function printItems(title: string, items: TranslationDiffItem[]): void {
  console.log(`\n${title} (${items.length})`);
  for (const item of items) {
    const location = item.section ? ` [${item.section}]` : "";
    console.log(`- ${JSON.stringify(item.source)}${location}`);
    if (item.current !== undefined) console.log(`  current:   ${JSON.stringify(item.current)}`);
    console.log(`  reference: ${JSON.stringify(item.reference)}`);
  }
}

export async function runTranslationDiff(args = process.argv.slice(2)): Promise<void> {
  const optionValues = new Set([optionValue(args, "--reference"), optionValue(args, "--current")].filter(Boolean));
  const referencePath = optionValue(args, "--reference") ?? args.find(arg => !arg.startsWith("--") && !optionValues.has(arg));
  if (!referencePath || args.includes("--help")) {
    console.log("Usage: npm run compare:translations -- <reference-built-in.json> [--current <zh-CN.json>] [--json] [--strict]");
    return;
  }
  const currentPath = optionValue(args, "--current") ?? defaultTranslationPath();
  const referenceFile = await readJson<ReferenceFile>(referencePath);
  if (!Array.isArray(referenceFile.translations)) throw new Error("参考翻译文件缺少 translations 数组。");
  const report = compareTranslationRules(await loadTranslationPack(currentPath), referenceFile.translations);
  if (args.includes("--json")) console.log(JSON.stringify(report, null, 2));
  else {
    console.log(`Reference rules: ${report.referenceRules}`);
    console.log(`Current unique sources: ${report.currentSources}`);
    printItems("Missing", report.missing);
    printItems("Conflicts requiring review", report.conflicts);
    printItems("Possible IPC identifiers", report.ipcSuspects);
  }
  if (args.includes("--strict") && (report.missing.length || report.conflicts.length || report.ipcSuspects.length)) {
    process.exitCode = 2;
  }
}

if (require.main === module) {
  runTranslationDiff().catch(error => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}

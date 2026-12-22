import path from "node:path";
import { detectLatestExtension } from "./detector";
import { checkPatchStatus } from "./scanner";
import { loadTranslationPack } from "./translation";
import { PatchReport, PatchStatus, RuntimeOptions } from "./types";
import { reportRoot, timestampId, pathExists, readJson, writeJson } from "../utils/storage";

export async function saveReport(report: PatchReport): Promise<string> {
  const timestamped = path.join(reportRoot(), `${timestampId(new Date(report.createdAt))}-${report.operation}.json`);
  await writeJson(timestamped, report);
  await writeJson(path.join(reportRoot(), "latest-report.json"), report);
  return timestamped;
}

export function latestReportPath(): string {
  return path.join(reportRoot(), "latest-report.json");
}

export async function showLatestReport(): Promise<PatchReport | undefined> {
  const file = latestReportPath();
  return (await pathExists(file)) ? readJson<PatchReport>(file) : undefined;
}

export async function getStatus(options: RuntimeOptions): Promise<PatchStatus> {
  const target = await detectLatestExtension(options.targetPath);
  return checkPatchStatus(target, options.catalog ?? await loadTranslationPack(options.translationPath), {
    preRules: options.preTranslationRules,
    postRules: options.postTranslationRules
  });
}

export async function saveStatusReport(status: PatchStatus): Promise<PatchReport> {
  const warnings: string[] = [];
  if (status.versionMismatch) warnings.push("当前 Claude Code 版本与翻译表测试版本不同。");
  if (!status.backupFound && status.availableReplacements === 0) warnings.push("未找到备份且没有可替换文案，文件可能由旧版工具修改。 ");
  const report: PatchReport = {
    operation: "status",
    targetPath: status.target.path,
    targetVersion: status.target.version,
    createdAt: new Date().toISOString(),
    files: status.files,
    patched: status.patched,
    backupFound: status.backupFound,
    availableReplacements: status.availableReplacements,
    warnings,
    errors: []
  };
  await saveReport(report);
  return report;
}

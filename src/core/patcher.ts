import { promises as fs } from "node:fs";
import path from "node:path";
import { createBackup, discardBackup, extendBackup, finalizeBackup, findLatestBackup, isBackupCompatible } from "./backup";
import { detectLatestExtension } from "./detector";
import { saveReport } from "./report";
import { rulesHash, scanTarget } from "./scanner";
import { PatchFileResult, PatchReport, RuntimeOptions } from "./types";
import { loadTranslationPack } from "./translation";
import { sha256, sha256File, writeFileAtomic, writeJson } from "../utils/storage";

export async function applyPatch(options: RuntimeOptions): Promise<PatchReport> {
  options.onProgress?.("定位 Claude Code 扩展");
  const target = await detectLatestExtension(options.targetPath);
  options.onProgress?.("加载翻译规则");
  const pack = options.catalog ?? await loadTranslationPack(options.translationPath);
  const pipeline = {
    preRules: options.preTranslationRules,
    postRules: options.postTranslationRules
  };
  const scanned = await scanTarget(target, pack, pipeline, file => options.onProgress?.(`扫描并翻译 ${file}`), options.onProgress,
    options.automatic, options.skipManifest);
  const latestBackup = await findLatestBackup(target);
  if (options.automatic && latestBackup?.manifest.hostCheck === "failed") {
    const host = scanned.find(file => file.relativePath === "extension.js");
    if (host) {
      host.replacementCount = 0;
      host.sha256After = host.sha256Before;
      host.patchedContent = host.originalContent;
    }
  }
  const files = scanned.map(({ originalContent: _original, patchedContent: _patched, ...file }) => file);
  const warnings: string[] = [];
  if (options.automatic || options.skipManifest) warnings.push("本次保留 VS Code 命令和设置清单。");
  if (target.version !== pack.testedExtensionVersion) {
    warnings.push(`翻译表在 ${pack.testedExtensionVersion} 测试，当前版本为 ${target.version}。`);
  }
  const replacements = files.reduce((sum, file) => sum + file.replacementCount, 0);
  if (!replacements) warnings.push("未找到可替换文案；扩展可能已汉化或当前版本不兼容。");
  const report: PatchReport = {
    operation: "apply",
    targetPath: target.path,
    targetVersion: target.version,
    createdAt: new Date().toISOString(),
    files,
    dryRun: Boolean(options.dryRun),
    availableReplacements: replacements,
    warnings,
    errors: []
  };
  if (options.dryRun || !replacements) {
    options.onProgress?.("保存预览报告");
    await saveReport(report);
    return report;
  }

  const changed = scanned.filter(file => file.replacementCount > 0);
  if (options.createBackup === false) {
    if (await findLatestBackup(target)) throw new Error("此安装已有备份记录。请开启备份以继续维护该记录。");
    report.warnings.push("此次应用未创建备份。如需恢复，请重新安装官方扩展。");
    const written = [];
    try {
      for (const file of changed) {
        options.onProgress?.(`写入 ${file.relativePath}`);
        await writeFileAtomic(file.absolutePath, file.patchedContent);
        written.push(file);
      }
    } catch (error) {
      for (const file of written.reverse()) await writeFileAtomic(file.absolutePath, file.originalContent);
      throw error;
    }
    await saveReport(report);
    return report;
  }
  options.onProgress?.("校验并备份原始文件");
  const reuseBackup = latestBackup ? await isBackupCompatible(latestBackup, target) : false;
  if (latestBackup && !reuseBackup) {
    throw new Error("检测到插件文件在补丁之外被修改。为保护原始备份，请先恢复或重新安装 Claude Code 后再应用补丁。");
  }
  await options.beforeWrite?.();
  for (const file of changed) {
    if (await sha256File(file.absolutePath) !== file.sha256Before) throw new Error("扫描期间文件发生变化，请稍后重试。");
  }
  const backup = reuseBackup && latestBackup ? latestBackup : await createBackup(target, changed);
  const previousManifest = reuseBackup ? structuredClone(backup.manifest) : undefined;
  let addedBackupPaths: string[] = [];
  report.backupPath = backup.directory;
  try {
    if (reuseBackup) {
      addedBackupPaths = await extendBackup(backup, changed);
      warnings.push("已沿用首次应用补丁时的原始备份，可完整恢复英文原文件。");
    }
    if (changed.some(file => file.relativePath === "extension.js")) {
      backup.manifest.hostCheck = "pending";
      await finalizeBackup(backup);
    }
    for (const file of changed) {
      options.onProgress?.(`写入 ${file.relativePath}`);
      await writeFileAtomic(file.absolutePath, file.patchedContent);
    }
    options.onProgress?.("更新备份校验和");
    backup.manifest.rulesHash = rulesHash(pack, pipeline);
    await finalizeBackup(backup);
  } catch (error) {
    for (const file of changed) await writeFileAtomic(file.absolutePath, file.originalContent);
    if (previousManifest) {
      backup.manifest = previousManifest;
      await writeJson(path.join(backup.directory, "manifest.json"), previousManifest);
      for (const backupPath of addedBackupPaths) await fs.rm(path.join(backup.directory, backupPath), { force: true });
    } else {
      await discardBackup(backup);
    }
    report.errors.push(error instanceof Error ? error.message : String(error));
    await saveReport(report);
    throw new Error(`应用补丁失败，已回滚原文件：${report.errors[0]}`);
  }
  options.onProgress?.("保存补丁报告");
  await saveReport(report);
  return report;
}

export async function reapplyPatch(options: RuntimeOptions): Promise<PatchReport> {
  options.onProgress?.("定位扩展并校验原始备份");
  const target = await detectLatestExtension(options.targetPath);
  const backup = await findLatestBackup(target);
  if (!backup) return applyPatch({ ...options, targetPath: target.path });

  const previousManifest = structuredClone(backup.manifest);
  const previousContents = new Map<string, Buffer>();
  for (const entry of previousManifest.files) {
    const targetFile = path.join(target.path, entry.relativePath);
    const current = await fs.readFile(targetFile);
    const currentHash = sha256(current);
    if (currentHash !== entry.sha256After && currentHash !== entry.sha256Before) {
      throw new Error(`文件已被其他程序修改，拒绝重新应用：${entry.relativePath}`);
    }
    const original = await fs.readFile(path.join(backup.directory, entry.backupPath));
    if (sha256(original) !== entry.sha256Before) throw new Error(`原始备份校验失败：${entry.relativePath}`);
    previousContents.set(targetFile, current);
  }

  try {
    options.onProgress?.("从备份恢复原始文案");
    for (const entry of previousManifest.files) {
      const targetFile = path.join(target.path, entry.relativePath);
      if (await sha256File(targetFile) === entry.sha256After) {
        await writeFileAtomic(targetFile, await fs.readFile(path.join(backup.directory, entry.backupPath)));
      }
    }
    for (const entry of backup.manifest.files) {
      entry.replacementCount = 0;
      entry.sha256After = entry.sha256Before;
    }
    await finalizeBackup(backup);
    return await applyPatch({ ...options, targetPath: target.path });
  } catch (error) {
    for (const [targetFile, content] of previousContents) await writeFileAtomic(targetFile, content);
    backup.manifest = previousManifest;
    await finalizeBackup(backup);
    throw new Error(`重新应用失败，已恢复操作前状态：${error instanceof Error ? error.message : String(error)}`);
  }
}

export async function restoreOriginalFiles(options: RuntimeOptions): Promise<PatchReport> {
  const target = await detectLatestExtension(options.targetPath);
  const backup = await findLatestBackup(target);
  if (!backup) throw new Error("找不到与当前扩展路径和版本匹配的备份，无法恢复。");

  const files: PatchFileResult[] = [];
  const originals = new Map<string, Buffer>();
  for (const entry of backup.manifest.files) {
    const targetFile = path.join(target.path, entry.relativePath);
    const currentContent = await fs.readFile(targetFile);
    originals.set(targetFile, currentContent);
    const currentHash = await sha256File(targetFile);
    if (currentHash !== entry.sha256After && currentHash !== entry.sha256Before) {
      throw new Error(`文件已被其他程序修改，拒绝覆盖：${entry.relativePath}`);
    }
  }

  try {
    for (const entry of backup.manifest.files) {
      const targetFile = path.join(target.path, entry.relativePath);
      const currentHash = await sha256File(targetFile);
      if (currentHash === entry.sha256After) {
        const backupContent = await fs.readFile(path.join(backup.directory, entry.backupPath));
        await writeFileAtomic(targetFile, backupContent);
        const restoredHash = await sha256File(targetFile);
        if (restoredHash !== entry.sha256Before) throw new Error(`恢复后校验失败：${entry.relativePath}`);
      }
      files.push({
        relativePath: entry.relativePath,
        absolutePath: targetFile,
        replacementCount: entry.replacementCount,
        sha256Before: currentHash,
        sha256After: entry.sha256Before
      });
    }
  } catch (error) {
    for (const [targetFile, content] of originals) await writeFileAtomic(targetFile, content);
    throw new Error(`恢复失败，已回滚当前文件：${error instanceof Error ? error.message : String(error)}`);
  }
  const report: PatchReport = {
    operation: "restore",
    targetPath: target.path,
    targetVersion: target.version,
    createdAt: new Date().toISOString(),
    files,
    backupPath: backup.directory,
    warnings: [],
    errors: []
  };
  await saveReport(report);
  return report;
}

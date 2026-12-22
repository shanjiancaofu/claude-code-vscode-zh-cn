import { promises as fs } from "node:fs";
import path from "node:path";
import { TOOL_VERSION, TARGET_EXTENSION_ID, PATCH_FILES } from "./constants";
import { sha256, sha256File, backupRoot, safeBackupName, timestampId, ensureDirectory, pathExists, readJson, writeJson, writeFileAtomic } from "../utils/storage";
import { BackupFileEntry, BackupManifest, TargetExtensionInfo } from "./types";
import type { ScannedFile } from "./scanner";

export interface BackupHandle {
  directory: string;
  manifest: BackupManifest;
}

export async function createBackup(target: TargetExtensionInfo, files: ScannedFile[]): Promise<BackupHandle> {
  const directory = path.join(backupRoot(), `${timestampId()}-${process.pid}`);
  const fileDirectory = path.join(directory, "files");
  await ensureDirectory(fileDirectory);
  const entries: BackupFileEntry[] = [];
  try {
    for (const file of files) {
      const backupPath = path.join("files", safeBackupName(file.relativePath));
      const absoluteBackupPath = path.join(directory, backupPath);
      await fs.copyFile(file.absolutePath, absoluteBackupPath);
      entries.push({
        relativePath: file.relativePath,
        absolutePath: file.absolutePath,
        backupPath,
        replacementCount: file.replacementCount,
        sha256Before: file.sha256Before,
        sha256After: file.sha256After
      });
    }
  } catch (error) {
    await fs.rm(directory, { recursive: true, force: true });
    throw new Error(`备份失败，补丁未应用：${error instanceof Error ? error.message : String(error)}`);
  }
  return {
    directory,
    manifest: {
      toolVersion: TOOL_VERSION,
      targetExtension: TARGET_EXTENSION_ID,
      targetVersion: target.version,
      createdAt: new Date().toISOString(),
      targetPath: target.path,
      files: entries
    }
  };
}

export async function finalizeBackup(backup: BackupHandle): Promise<void> {
  await writeJson(path.join(backup.directory, "manifest.json"), backup.manifest);
}

export async function verifyPendingHost(target: TargetExtensionInfo, activate: () => PromiseLike<unknown>): Promise<boolean> {
  const backup = await findLatestBackup(target);
  if (!backup || !backup.manifest.hostCheck) return true;
  const entry = backup.manifest.files.find(file => file.relativePath === "extension.js");
  const live = path.join(target.path, "extension.js");
  if (!entry || entry.backupPath !== path.join("files", "extension.js")) throw new Error("主程序备份记录无效。");
  const current = await sha256File(live);
  if (current === entry.sha256Before) {
    if (backup.manifest.hostCheck === "failed") return true;
    delete backup.manifest.hostCheck;
    await finalizeBackup(backup);
    return true;
  }
  if (current !== entry.sha256After) throw new Error("主程序已被外部修改，已暂停自动处理。");
  if (backup.manifest.hostCheck === "pending") {
    try {
      await activate();
    } catch {
      backup.manifest.hostCheck = "failed";
      await finalizeBackup(backup);
    }
  }
  if (backup.manifest.hostCheck === "failed") {
    const original = await fs.readFile(path.join(backup.directory, entry.backupPath));
    if (sha256(original) !== entry.sha256Before || await sha256File(live) !== current) {
      throw new Error("主程序激活失败，文件校验异常，已停止恢复。");
    }
    await writeFileAtomic(live, original);
    return false;
  }
  delete backup.manifest.hostCheck;
  await finalizeBackup(backup);
  return true;
}

export async function discardBackup(backup: BackupHandle): Promise<void> {
  await fs.rm(backup.directory, { recursive: true, force: true });
}

export async function findLatestBackup(target: TargetExtensionInfo): Promise<BackupHandle | undefined> {
  let directories: string[];
  try {
    directories = await fs.readdir(backupRoot());
  } catch {
    return undefined;
  }
  const matches: BackupHandle[] = [];
  for (const name of directories) {
    const directory = path.join(backupRoot(), name);
    const manifestFile = path.join(directory, "manifest.json");
    if (!(await pathExists(manifestFile))) continue;
    try {
      const manifest = await readJson<BackupManifest>(manifestFile);
      if (path.resolve(manifest.targetPath) === path.resolve(target.path) && manifest.targetVersion === target.version) {
        matches.push({ directory, manifest });
      }
    } catch {
      continue;
    }
  }
  return matches.sort((a, b) => b.manifest.createdAt.localeCompare(a.manifest.createdAt))[0];
}

export async function isBackupCompatible(backup: BackupHandle, target: TargetExtensionInfo): Promise<boolean> {
  if (!backup.manifest.files.length) return false;
  const checks = await Promise.all(backup.manifest.files.map(async entry => {
    try {
      const currentHash = await sha256File(path.join(target.path, entry.relativePath));
      return currentHash === entry.sha256After || currentHash === entry.sha256Before;
    } catch {
      return false;
    }
  }));
  return checks.every(Boolean);
}

export async function readTranslationSource(target: TargetExtensionInfo, file: typeof PATCH_FILES[number]): Promise<string> {
  const backup = await findLatestBackup(target);
  const entry = backup?.manifest.files.find(candidate => candidate.relativePath === file);
  if (backup && entry) {
    const expected = path.join("files", safeBackupName(file));
    if (entry.backupPath !== expected) throw new Error(`备份路径不匹配：${file}`);
    const content = await fs.readFile(path.join(backup.directory, expected));
    if (sha256(content) !== entry.sha256Before) throw new Error(`原始备份校验失败：${file}`);
    return content.toString("utf8");
  }
  const live = path.join(target.path, file);
  const sibling = live + ".bak";
  return fs.readFile(await pathExists(sibling) ? sibling : live, "utf8");
}

export async function extendBackup(backup: BackupHandle, files: ScannedFile[]): Promise<string[]> {
  const addedBackupPaths: string[] = [];
  const entries = new Map(backup.manifest.files.map(entry => [entry.relativePath, entry]));
  for (const file of files) {
    const existing = entries.get(file.relativePath);
    if (existing) {
      existing.absolutePath = file.absolutePath;
      existing.replacementCount += file.replacementCount;
      existing.sha256After = file.sha256After;
      continue;
    }
    const backupPath = path.join("files", safeBackupName(file.relativePath));
    await fs.copyFile(file.absolutePath, path.join(backup.directory, backupPath));
    addedBackupPaths.push(backupPath);
    const entry: BackupFileEntry = {
      relativePath: file.relativePath,
      absolutePath: file.absolutePath,
      backupPath,
      replacementCount: file.replacementCount,
      sha256Before: file.sha256Before,
      sha256After: file.sha256After
    };
    backup.manifest.files.push(entry);
    entries.set(entry.relativePath, entry);
  }
  backup.manifest.toolVersion = TOOL_VERSION;
  return addedBackupPaths;
}

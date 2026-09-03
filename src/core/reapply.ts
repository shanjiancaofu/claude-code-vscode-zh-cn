import { promises as fs } from "node:fs";
import path from "node:path";
import { applyPatch } from "./patcher";
import { findLatestBackup, finalizeBackup } from "./backup";
import { sha256, sha256File } from "./checksum";
import { detectLatestExtension } from "./detector";
import { PatchReport, RuntimeOptions } from "./types";
import { writeFileAtomic } from "../utils/fs";

export async function reapplyPatch(options: RuntimeOptions): Promise<PatchReport> {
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

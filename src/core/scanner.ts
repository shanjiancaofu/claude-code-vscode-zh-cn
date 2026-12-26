import { promises as fs } from "node:fs";
import path from "node:path";
import { PATCH_FILES } from "./constants";
import { sha256 } from "../utils/storage";
import { replaceFile, replaceFileInBatches } from "./replacement";
import {
  PatchFileResult,
  PatchStatus,
  TargetExtensionInfo,
  TranslationPack,
  TranslationPipelineOptions
} from "./types";
import { findLatestBackup } from "./backup";

export interface ScannedFile extends PatchFileResult {
  originalContent: Buffer;
  patchedContent: Buffer;
}

export function rulesHash(pack: TranslationPack, options: TranslationPipelineOptions): string {
  return sha256(JSON.stringify(["ast-guard-v1", pack, options.preRules ?? [], options.postRules ?? []]));
}

export async function scanTarget(
  target: TargetExtensionInfo,
  pack: TranslationPack,
  options: TranslationPipelineOptions = {},
  onFile?: (relativePath: string) => void,
  onProgress?: (message: string) => void,
  automatic = false,
  skipManifest = automatic
): Promise<ScannedFile[]> {
  const results: ScannedFile[] = [];
  const backup = await findLatestBackup(target);
  const sameRules = backup?.manifest.rulesHash === rulesHash(pack, options);
  for (const relativePath of PATCH_FILES) {
    onFile?.(relativePath);
    const absolutePath = path.join(target.path, relativePath);
    const originalContent = await fs.readFile(absolutePath);
    const sha256Before = sha256(originalContent);
    const entry = backup?.manifest.files.find(file => file.relativePath === relativePath);
    const hostDisabled = automatic && relativePath === "extension.js" && backup?.manifest.hostCheck === "failed";
    const manifestDisabled = skipManifest && relativePath === "package.json";
    if (hostDisabled || manifestDisabled || (sameRules && entry?.sha256After === sha256Before && entry.sha256After !== entry.sha256Before)) {
      results.push({ relativePath, absolutePath, originalContent, patchedContent: originalContent,
        replacementCount: 0, sha256Before, sha256After: sha256Before });
      continue;
    }
    const source = originalContent.toString("utf8");
    const replacement = onProgress
      ? await replaceFileInBatches(relativePath, source, pack, options, onProgress)
      : replaceFile(relativePath, source, pack, options);
    const changed = replacement.count > 0 && replacement.content !== source;
    const patchedContent = changed ? Buffer.from(replacement.content, "utf8") : originalContent;
    results.push({
      relativePath,
      absolutePath,
      replacementCount: changed ? replacement.count : 0,
      sha256Before,
      sha256After: sha256(patchedContent),
      originalContent,
      patchedContent
    });
  }
  return results;
}

export async function checkPatchStatus(
  target: TargetExtensionInfo,
  pack: TranslationPack,
  options: TranslationPipelineOptions = {}
): Promise<PatchStatus> {
  const files = await scanTarget(target, pack, options);
  const backup = await findLatestBackup(target);
  let patched = false;
  if (backup) {
    patched = (await Promise.all(backup.manifest.files.map(async entry => {
      try {
        return sha256(await fs.readFile(path.join(target.path, entry.relativePath))) === entry.sha256After;
      } catch {
        return false;
      }
    }))).every(Boolean);
  }
  return {
    target,
    patched,
    backupFound: Boolean(backup),
    latestBackupAt: backup?.manifest.createdAt,
    versionMismatch: pack.testedExtensionVersion !== target.version,
    availableReplacements: files.reduce((sum, file) => sum + file.replacementCount, 0),
    files: files.map(({ originalContent: _original, patchedContent: _patched, ...file }) => file)
  };
}

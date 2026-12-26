import { verify } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import { Worker, parentPort, workerData, isMainThread } from "node:worker_threads";
import { PATCH_FILES } from "./constants";
import { findLatestBackup, finalizeBackup, extendBackup, readTranslationSource } from "./backup";
import { defaultTranslationPath } from "./translation";
import { rulesHash, ScannedFile } from "./scanner";
import { replaceFile } from "./replacement";
import { guardScript } from "./guard";
import { RuntimeOptions, TargetExtensionInfo, TranslationPack, TranslationPipelineOptions } from "./types";
import { sha256, sha256File, writeFileAtomic } from "../utils/storage";

export async function authenticateCatalog(raw: unknown, signature: unknown): Promise<string> {
  const publicKey = await fs.readFile(path.join(path.dirname(defaultTranslationPath()), "catalog-public.pem"));
  const data = JSON.stringify(raw);
  if (typeof signature !== "string" || !verify(null, Buffer.from(data), publicKey, Buffer.from(signature, "base64"))) {
    throw new Error("词库签名无效，保留当前版本。");
  }
  return sha256(data);
}

interface Preview {
  sources: Record<string, string>;
  pack: TranslationPack;
  pipeline: TranslationPipelineOptions;
}

function simulate({ sources, pack, pipeline }: Preview) {
  return Object.entries(sources).map(([file, source]) => {
    const result = replaceFile(file, source, pack, pipeline);
    if (file === "package.json") JSON.parse(result.content);
    else guardScript(file, source, result.content);
    return { file, ...result };
  });
}

if (!isMainThread && workerData?.catalogPreview) parentPort!.postMessage(simulate(workerData.catalogPreview));

function preview(input: Preview): Promise<ReturnType<typeof simulate>> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(__filename, { workerData: { catalogPreview: input } });
    const timer = setTimeout(() => {
      reject(new Error("词库试运行超时，已取消更新。"));
      void worker.terminate();
    }, 60000);
    worker.once("message", resolve);
    worker.once("error", reject);
    worker.once("exit", code => {
      clearTimeout(timer);
      if (code) reject(new Error("词库试运行异常退出。"));
    });
  });
}

export async function rebuildCatalog(target: TargetExtensionInfo, pack: TranslationPack, options: RuntimeOptions,
  commit: () => Promise<void>, allowWrite: () => boolean): Promise<string[]> {
  const backup = await findLatestBackup(target);
  const pipeline = { preRules: options.preTranslationRules, postRules: options.postTranslationRules };
  const sources: Record<string, string> = {};
  const previous = new Map<string, Buffer>();
  for (const file of PATCH_FILES) {
    if (options.automatic && file === "package.json") continue;
    const entry = backup?.manifest.files.find(item => item.relativePath === file);
    const live = await fs.readFile(path.join(target.path, file));
    if (entry && sha256(live) !== entry.sha256After) {
      if (file === "extension.js" && backup?.manifest.hostCheck === "failed" && sha256(live) === entry.sha256Before) continue;
      throw new Error(`${file} 已发生外部修改，已停止词库切换。`);
    }
    previous.set(file, live);
    sources[file] = entry ? await readTranslationSource(target, file) : live.toString("utf8");
  }
  const results = await preview({ sources, pack, pipeline });
  if (!allowWrite()) throw new Error("更新设置已变化。");
  if (!backup || options.createBackup === false) {
    await commit();
    return [];
  }
  const changed: ScannedFile[] = [];
  for (const { file, content, count } of results) {
    const originalContent = previous.get(file)!;
    const patchedContent = Buffer.from(content);
    if (originalContent.equals(patchedContent)) continue;
    changed.push({ relativePath: file, absolutePath: path.join(target.path, file), originalContent, patchedContent,
      replacementCount: count, sha256Before: sha256(originalContent), sha256After: sha256(patchedContent) });
  }
  const old = structuredClone(backup.manifest);
  const written: ScannedFile[] = [];
  try {
    for (const file of changed) {
      if (await sha256File(file.absolutePath) !== file.sha256Before) throw new Error("扫描期间文件发生变化。");
    }
    await extendBackup(backup, changed);
    for (const file of changed) {
      const entry = backup.manifest.files.find(item => item.relativePath === file.relativePath)!;
      entry.replacementCount = file.replacementCount;
      if (file.relativePath === "extension.js") backup.manifest.hostCheck = "pending";
    }
    backup.manifest.rulesHash = rulesHash(pack, pipeline);
    for (const file of changed) {
      if (!allowWrite() || await sha256File(file.absolutePath) !== file.sha256Before) throw new Error("写入前目标或设置发生变化。");
      await writeFileAtomic(file.absolutePath, file.patchedContent);
      written.push(file);
    }
    await finalizeBackup(backup);
    await commit();
  } catch (error) {
    for (const file of written.reverse()) {
      if (await sha256File(file.absolutePath) === file.sha256After) await writeFileAtomic(file.absolutePath, file.originalContent);
    }
    await finalizeBackup({ ...backup, manifest: old });
    throw error;
  }
  return changed.map(file => file.relativePath);
}

import { createHash } from "node:crypto";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { STATE_DIRECTORY_NAME } from "../core/constants";

export async function pathExists(target: string): Promise<boolean> {
  try {
    await fs.access(target);
    return true;
  } catch {
    return false;
  }
}

export async function ensureDirectory(directory: string): Promise<void> {
  await fs.mkdir(directory, { recursive: true });
}

export async function readJson<T>(file: string): Promise<T> {
  return JSON.parse(await fs.readFile(file, "utf8")) as T;
}

export async function writeJson(file: string, value: unknown): Promise<void> {
  await ensureDirectory(path.dirname(file));
  await writeFileAtomic(file, `${JSON.stringify(value, null, 2)}\n`);
}

export async function writeFileAtomic(file: string, content: string | Buffer): Promise<void> {
  const temporary = `${file}.zh-cn-patch.tmp-${process.pid}-${Date.now()}`;
  await fs.writeFile(temporary, content);
  await fs.rename(temporary, file);
}

export function stateRoot(): string {
  return process.env.CLAUDE_CODE_ZH_CN_STATE_DIR
    ? path.resolve(process.env.CLAUDE_CODE_ZH_CN_STATE_DIR)
    : path.join(os.homedir(), STATE_DIRECTORY_NAME);
}

export function backupRoot(): string {
  return path.join(stateRoot(), "backups");
}

export function reportRoot(): string {
  return path.join(stateRoot(), "reports");
}

export function timestampId(date = new Date()): string {
  return date.toISOString().replace(/[:.]/g, "-");
}

export function safeBackupName(relativePath: string): string {
  return relativePath.replace(/[\\/]/g, "__");
}

export function sha256(content: string | Buffer): string {
  return createHash("sha256").update(content).digest("hex");
}

export async function sha256File(file: string): Promise<string> {
  return sha256(await fs.readFile(file));
}

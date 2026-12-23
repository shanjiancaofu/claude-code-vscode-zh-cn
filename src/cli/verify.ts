import { spawnSync } from "node:child_process";
import { readTranslationSource } from "../core/backup";
import { detectExtensions } from "../core/detector";
import { extractIpcValues, replaceFile } from "../core/replacement";
import { loadTranslationPack } from "../core/translation";
import { PATCH_FILES } from "../core/constants";
import { guardScript } from "../core/guard";

function checkManifest(original: string, translated: string): void {
  const protectedFields = new Set(["command", "when", "enablement", "default", "enum", "id", "args", "icon", "configurationDefaults"]);
  const collect = (source: string) => {
    const manifest = JSON.parse(source);
    const fields: unknown[] = [manifest.name, manifest.publisher, manifest.version, manifest.main, manifest.activationEvents];
    const visit = (node: unknown): void => {
      if (!node || typeof node !== "object") return;
      for (const [key, value] of Object.entries(node)) {
        if (protectedFields.has(key)) fields.push([key, value]);
        else visit(value);
      }
    };
    visit(manifest.contributes);
    return JSON.stringify(fields);
  };
  if (collect(original) !== collect(translated)) throw new Error("清单标识、命令、条件或配置值发生变化");
}

function checkSyntax(source: string, module: boolean): void {
  const args = module ? ["--check", "--input-type=module"] : ["--check", "--input-type=commonjs"];
  const result = spawnSync(process.execPath, args, { input: source, encoding: "utf8", maxBuffer: 16 * 1024 * 1024 });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    const message = result.stderr.split("\n").find(line => line.includes("SyntaxError:"));
    throw new Error(message ?? "脚本语法检查失败");
  }
}

async function verify(args: string[]): Promise<void> {
  const directories: string[] = [];
  for (let i = 0; i < args.length; i += 2) {
    if (args[i] !== "--target" || !args[i + 1]) {
      throw new Error("Usage: npm run verify -- [--target <extension-directory>]...");
    }
    directories.push(args[i + 1]);
  }
  const targets = directories.length
    ? (await Promise.all(directories.map(directory => detectExtensions(directory)))).flat()
    : await detectExtensions();
  if (!targets.length) throw new Error("没有找到可验证的 Claude Code 安装目录。");
  const pack = await loadTranslationPack();
  for (const target of targets) {
    for (const file of PATCH_FILES) {
      try {
        const original = await readTranslationSource(target, file);
        const preview = replaceFile(file, original, pack);
        if (file === "package.json") {
          checkManifest(original, preview.content);
        } else {
          checkSyntax(preview.content, file === "webview/index.js");
          guardScript(file, original, preview.content);
          const before = extractIpcValues(original);
          const after = extractIpcValues(preview.content);
          if (before.size !== after.size || [...before].some(value => !after.has(value))) {
            throw new Error("IPC 标识符集合发生变化");
          }
        }
        console.log(`${target.version} ${file} 通过，预览替换 ${preview.count} 处`);
      } catch (error) {
        console.error(`${target.version} ${file}：${error instanceof Error ? error.message : String(error)}`);
        process.exitCode = 1;
      }
    }
  }
}

verify(process.argv.slice(2)).catch(error => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});

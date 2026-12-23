const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const crypto = require("node:crypto");

const file = path.join(__dirname, "../translations/zh-CN.json");
const key = path.join(os.homedir(), ".claude-code-zh-cn-patch", "catalog-private.pem");
const pub = path.join(path.dirname(file), "catalog-public.pem");
if (process.argv.includes("--init")) {
  if (fs.existsSync(pub)) throw new Error("公钥已存在，禁止覆盖。");
  fs.mkdirSync(path.dirname(key), { recursive: true, mode: 0o700 });
  const pair = crypto.generateKeyPairSync("ed25519");
  fs.writeFileSync(key, pair.privateKey.export({ format: "pem", type: "pkcs8" }), { flag: "wx", mode: 0o600 });
  fs.writeFileSync(pub, pair.publicKey.export({ format: "pem", type: "spki" }), { flag: "wx" });
}
const catalog = JSON.parse(fs.readFileSync(file, "utf8"));
const data = Buffer.from(JSON.stringify(catalog));
const version = catalog.meta.version;
const format = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
if (!format.test(version)) throw new Error("词库版本必须使用三段数字。");
const base = process.env.CATALOG_BASE || (process.argv.includes("--verify") ? undefined : "HEAD");
if (base && !/^0+$/.test(base) && !process.argv.includes("--init")) {
  if (base !== "HEAD" && !/^[a-f0-9]{40}$/.test(base)) throw new Error("无效的词库基准提交。");
  const { execFileSync } = require("node:child_process");
  if (process.argv.includes("--verify")) {
    const git = (...args) => execFileSync("git", args, { cwd: path.join(__dirname, ".."), encoding: "utf8" });
    const changed = git("diff", "--name-only", base, "HEAD", "--", "src", "package.json", "package.nls*.json", "media/icon.png");
    const previous = JSON.parse(git("show", base + ":package.json")).version;
    const current = require("../package.json").version;
    if (changed && current.localeCompare(previous, "en", { numeric: true }) <= 0) {
      throw new Error(`插件功能已修改，请将插件版本提升到高于 ${previous} 的版本。`);
    }
  }
  const old = JSON.parse(execFileSync("git", ["show", base + ":translations/zh-CN.json"], {
    cwd: path.join(__dirname, ".."), encoding: "utf8", maxBuffer: 4 * 1024 * 1024
  }));
  if (JSON.stringify(old) !== data.toString() &&
      version.localeCompare(old.meta.version, "en", { numeric: true }) <= 0) {
    throw new Error(`词库已修改，请将 meta.version 提升到高于 ${old.meta.version} 的版本。`);
  }
}
if (process.argv.includes("--verify")) {
  const sig = Buffer.from(JSON.parse(fs.readFileSync(file + ".sig", "utf8")), "base64");
  if (!crypto.verify(null, data, fs.readFileSync(pub), sig)) throw new Error("词库已修改，请运行 npm run sign:catalog");
  console.log("词库签名校验通过。");
  process.exit(0);
}
const signature = crypto.sign(null, data, fs.readFileSync(key));
if (!crypto.verify(null, data, fs.readFileSync(pub), signature)) throw new Error("签名密钥与插件公钥不匹配。");
fs.writeFileSync(file + ".sig", JSON.stringify(signature.toString("base64")) + "\n");
console.log("简体中文词库签名完成。");

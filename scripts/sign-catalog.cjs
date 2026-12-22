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
const data = Buffer.from(JSON.stringify(JSON.parse(fs.readFileSync(file, "utf8"))));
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

const fs = require("node:fs");
const path = require("node:path");
const pkg = require("../package.json");
const pack = require("../translations/zh-CN.json");

function prune() {
  const root = path.join(__dirname, "..");
  const files = fs.readdirSync(root, { withFileTypes: true })
    .filter(file => file.isFile() && file.name.startsWith(pkg.name + "-"))
    .map(file => file.name)
    .filter(name => /^\d+\.\d+\.\d+\.vsix$/.test(name.slice(pkg.name.length + 1)))
    .sort((a, b) => b.localeCompare(a, "en", { numeric: true }));
  if (files[0] !== pkg.name + "-" + pkg.version + ".vsix") return;
  for (const name of files.slice(3)) {
    fs.unlinkSync(path.join(root, name));
    console.log("已清理旧安装包", name);
  }
}

async function latest() {
  const response = await fetch("https://marketplace.visualstudio.com/_apis/public/gallery/extensionquery", {
    method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json;api-version=7.2-preview.1" },
    body: JSON.stringify({ filters: [{ criteria: [{ filterType: 7, value: "Anthropic.claude-code" }] }], flags: 1 }),
    signal: AbortSignal.timeout(30000)
  });
  if (!response.ok) throw new Error("Marketplace HTTP " + response.status);
  const versions = (await response.json()).results[0].extensions[0].versions;
  const version = versions.find(v => v.targetPlatform === "linux-x64")?.version;
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error("无法获取 Claude Code 版本");
  console.log(version);
}

switch (process.argv[2]) {
  case "prune": prune(); break;
  case "latest": latest().catch(error => { console.error(error); process.exitCode = 1; }); break;
  case "stats":
    console.log("### 简体中文词库统计\n");
    console.log(`Claude Code 基准版本 ${pack.testedExtensionVersion}，Webview 规则 ${pack.uiRules.length} 条（含正则 ${pack.uiRules.filter(rule => rule.regex).length} 条），固定文案 ${Object.keys(pack.ui).length} 条，主程序映射 ${Object.keys(pack.host).length} 条，跳过记录 ${pack.skippedUi.length} 条。`);
    break;
  default: throw new Error("请指定 prune、latest 或 stats");
}

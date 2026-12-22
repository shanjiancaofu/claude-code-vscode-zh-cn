const fs = require("node:fs");
const icon = require("../package.json").icon;
const data = fs.readFileSync(icon);
if (data.length < 33 || data.subarray(0, 8).toString("hex") !== "89504e470d0a1a0a" ||
    data.toString("ascii", 12, 16) !== "IHDR") throw new Error("扩展图标必须是 PNG");
const width = data.readUInt32BE(16);
const height = data.readUInt32BE(20);
if (width !== height || width < 128 || width > 1024) {
  throw new Error(`图标尺寸 ${width}×${height} 无效，请使用 128–1024 像素的方形 PNG`);
}
console.log(`Marketplace icon: ${width}×${height}`);

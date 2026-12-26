# Claude Code zh-CN（中文汉化包）

[English quick start](#english-quick-start) · [更新日志](./CHANGELOG.md) · [参与贡献](./CONTRIBUTING.md)

[![CI](https://github.com/shanjiancaofu/claude-code-vscode-zh-cn/actions/workflows/ci.yml/badge.svg)](https://github.com/shanjiancaofu/claude-code-vscode-zh-cn/actions/workflows/ci.yml)
[![VS Code Marketplace](https://img.shields.io/visual-studio-marketplace/v/shanjiancaofu.claude-code-zh-cn-patch-helper?label=VS%20Code%20Marketplace)](https://marketplace.visualstudio.com/items?itemName=shanjiancaofu.claude-code-zh-cn-patch-helper)

为官方 Claude Code VS Code 扩展提供简体中文界面，支持自动汉化、完整词库热更新、补丁预览、校验备份和恢复。`1.3.2` 的翻译表以 Claude Code `2.1.357` 为基准。

## 安装与首次使用

1. 在 VS Code 扩展面板安装官方 **Claude Code for VS Code**（`Anthropic.claude-code`）。本汉化包要求 VS Code 1.98 或更高版本。
2. 搜索 **Claude Code zh-CN（中文汉化包）**，核对发布者是 `shanjiancaofu` 后安装。[VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=shanjiancaofu.claude-code-zh-cn-patch-helper)
3. 安装后会自动汉化 Claude Code 的聊天页面和通知。若会话开在编辑器标签页中，保存草稿后关闭并重新打开该标签页即可。
4. 日常使用时，可从状态栏「Claude 汉化」选择操作：

   | 菜单 | 什么时候用 |
   | --- | --- |
   | **汉化 Claude 界面并刷新** | 聊天页面还有英文时使用，也可以点 Claude 标题栏的地球按钮。VS Code 命令和设置清单保持原样。 |
   | **应用完整汉化** | 还想把 VS Code 命令面板里的 Claude Code 命令和设置页的说明变成中文时使用。确认后 VS Code 可能提示重新加载窗口。 |

命令行安装方式：

```bash
code --install-extension shanjiancaofu.claude-code-zh-cn-patch-helper
```

也可以从 [GitHub Releases](https://github.com/shanjiancaofu/claude-code-vscode-zh-cn/releases) 下载已发布的 `.vsix`，在命令面板运行 `Extensions: Install from VSIX...`。

## 效果预览

![Claude Code 汉化前后对比](./media/before-after.png)

[应用补丁演示（旧版界面）](./media/apply-patch.gif)

## 离线使用

VSIX 内置完整的 `translations/zh-CN.json`。安装官方 Claude Code 和本汉化包后，首次汉化、重新应用、漏翻扫描和恢复原版均可在断网环境下使用。源码 CLI 默认读取同一份内置词库。

若要始终使用内置词库，可在 VS Code 用户设置中加入以下配置。它会忽略在线缓存，并停用本插件的手动和自动联网检查。

```json
{
  "claudeCodeZhCnPatch.offlineOnly": true
}
```

## 日常使用

点击状态栏的「Claude 汉化」打开菜单。

- **扫描漏翻** 会扫描当前安装的 Webview 文件。选中英文候选可跳到源码位置，多处命中时可以选择具体位置。用「查看漏翻列表并跳转」重新打开结果。英文候选需要人工确认。
- **检查更新** 会查询 GitHub 最新插件版本和简体中文词库。手动检查时会先询问是否切换词库。插件升级后可直接查看更新日志。
- **恢复内置词库** 会切回随 VSIX 分发的词库并关闭自动词库更新。要恢复英文，请选择「恢复原版」。

默认先用本地较新的兼容词库，断网时继续使用上次成功下载的缓存，首次离线安装使用内置词库。启动约 8 秒后在后台检查 GitHub，下载失败时尝试 jsDelivr。检查成功后间隔 6 小时，失败后约 5 分钟重试。

自动检查发现新版词库时，会下载并验签，提示下次启动时使用。当前窗口可以继续工作。需要立刻切换时，可手动选择「检查更新」并确认应用。更新仍会经过模拟汉化，主程序与设置文案按 VS Code 的加载时机生效。

Marketplace 安装包由 VS Code 按扩展自动更新设置下载和激活。有的版本可直接热替换，VS Code 若提示重载，可以等下次打开再生效。

关闭 `claudeCodeZhCnPatch.autoUpdateTranslations` 可停止自动检查，继续使用缓存并保留手动更新。开启 `offlineOnly` 则只使用内置词库，关闭后重新选择本地较新的词库。

启用更新后自动汉化时，扩展会尝试提前处理 VS Code 已登记、等待启用的新版 Claude Code。若有 Claude 会话标签页，自动刷新会延后到最后一个会话标签页关闭。关闭 `claudeCodeZhCnPatch.autoReloadWebviews` 后可用地球按钮手动刷新。

启用备份后，修改主程序的下一次启动会检查 Claude Code 能否激活。若激活失败且文件校验通过，工具会恢复原始主程序，并暂停该安装版本的主程序自动汉化。排除问题后，手动执行「汉化 Claude 界面并刷新」即可重试。

- **页面仍是英文**：点击 Claude 侧边栏或编辑器标签页标题栏的地球图标，补齐翻译并刷新所有 Webview。已汉化时也可以直接刷新。若只想隐藏状态栏入口，可关闭 `claudeCodeZhCnPatch.showStatusBar`。
- **暂时用回英文**：从状态栏选择「恢复原版」，扩展会记住这一选择，启动和更新时暂停自动汉化。手动应用汉化或点击地球图标即可恢复。

- **修改或删除翻译规则**：选择「重新应用规则」，从首次可信备份重建补丁，清除已删除规则留下的旧译文。
- **查看问题**：在状态栏菜单选择「查看状态」或「查看报告」。自动操作失败时，通知也会提供日志或设置入口。找不到可替换文案时，先检查目标路径和 Claude Code 版本。
- **关闭自动汉化**：在设置中搜索 `claudeCodeZhCnPatch`，分别关闭 `autoApplyOnStartup` 或 `autoApplyOnUpdate`。同一位置可设置 `customClaudeCodePath`，或添加 `preTranslationRules` 和 `postTranslationRules`。
- **卸载前恢复**：先运行 `Claude Code 汉化: 卸载前恢复`（英文界面为 `Claude Code Zh-CN Patch: Restore Before Uninstall`），或从状态栏菜单选择「恢复原版」。直接卸载不会自动撤销本地补丁。
- **WSL、Remote SSH、Dev Container**：在 Claude Code 实际安装的环境中使用扩展或执行 CLI。若自动检测不到，可指定安装路径。

> 手动应用时会显示扫描、备份和写入进度。Claude Code 更新后如果中文消失，先确认自动更新汉化已开启，再通过状态栏检查新版安装的补丁状态。

## 从源码使用

```bash
git clone https://github.com/shanjiancaofu/claude-code-vscode-zh-cn.git
cd claude-code-vscode-zh-cn
npm ci
npm run status
npm run dry-run
npm run apply
```

`dry-run` 会生成预览报告，扩展文件不会被修改。用 `npm run reapply` 完整重建补丁，`npm run report` 查看最近报告，`npm run restore` 恢复原版。

指定安装目录时运行 `npm run apply -- --target /path/to/anthropic.claude-code-version`。用 `npm run apply -- --all` 处理所有检测到的安装。运行 `npm run package` 可构建 VSIX。翻译扫描、候选合并和发布流程见[贡献指南](./CONTRIBUTING.md)。

## 备份与安全

工具只修改通过校验的 Claude Code 扩展目录中的 `extension.js`、`webview/index.js` 和 `package.json`。备份和报告默认保存在 `~/.claude-code-zh-cn-patch/`。文件哈希和备份记录不匹配时，恢复会停止，以免覆盖其他程序的修改。安全问题请按[安全政策](./SECURITY.md)报告。

备份默认开启。关闭 `claudeCodeZhCnPatch.createBackup` 后，只能在没有备份记录的安装目录手动应用汉化。需要恢复英文时，请重新安装官方扩展。

本项目由社区维护，与 Anthropic 无隶属关系。它不分发 Claude Code 本体或已修改的官方 VSIX，也不会读取项目源码、上传文件或收集遥测。项目代码与翻译采用 [MIT License](./LICENSE)。

## English quick start

Install the official Claude Code extension and then **Claude Code zh-CN（中文汉化包）** from the [VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=shanjiancaofu.claude-code-zh-cn-patch-helper). Automatic patching is enabled at startup and after Claude Code updates. Reload VS Code when prompted.

Click **Claude 汉化** in the status bar to open the patch menu. The globe in the Claude title bar applies Simplified Chinese and refreshes all webviews. Run `Claude Code Zh-CN Patch: Restore Before Uninstall` to undo the patch before uninstalling the helper.

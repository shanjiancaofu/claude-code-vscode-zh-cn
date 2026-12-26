# 更新日志 / Changelog

## 1.3.2 - 2026-12-26

- 分开「汉化 Claude 界面并刷新」与「应用完整汉化」入口。地球按钮使用界面汉化，完整汉化会在确认框说明命令和设置的改动。

- 自动应用与词库切换保留 Claude Code 的 `package.json`，减少 VS Code 扩展扫描缓存变化引发的重载提示。手动应用可汉化命令和设置。

- 自动汉化遇到打开的 Claude 会话标签页时静默延迟刷新，避免和 VS Code 的扩展磁盘变更提醒同时弹出。手动刷新仍会显示操作提示。
- Defer automatic refresh silently while Claude editor tabs are open.

## 1.3.1 - 2026-12-26

- 后台词库更新只下载和验签，提示下次打开 VS Code 再应用。手动检查仍可立即应用。

- 统一启动汉化、词库更新与手动应用的刷新流程，取消正常更新后的重复窗口重载提示。打开 Claude 编辑器会话时，合并刷新请求并推迟到最后一个会话标签页关闭。
- Refresh webviews after patching without repeated window reload prompts. Defer refresh until the last Claude editor tab closes.

## 1.3.0 - 2026-12-23

### 中文

- 适配 Claude Code 2.1.357，补充分支会话、沙盒路径权限、语音请求、历史消息和系统通知的简体中文文案。
- 为删除、移除和卸载按钮保留危险操作识别。保护页面选择器依赖的无障碍标签。
- 漏翻报告新增显示候选覆盖率、规则未命中统计和单条文案诊断。提取器识别条件模板和拼接短语，检查正则捕获组引用。
- 升级通知显示更新摘要。发布说明附词库统计，定时任务检查新版并执行多版本模拟汉化。

### English

- Updated Simplified Chinese translations for Claude Code 2.1.357 and preserved destructive action detection and accessibility selectors.
- Added candidate coverage, rule diagnostics, conditional template extraction, update summaries and scheduled compatibility checks.

## 1.2.1 - 2026-12-23

### 中文

- 完整简体中文词库支持在线热更新，覆盖 Webview、正则规则、动态模板、主程序通知和设置文案。
- 启动时先使用内置词库与兼容缓存中较新的一份，再在后台检查更新。断网时继续使用本地词库，联网失败后约 5 分钟重试。
- 下载后校验数字签名与最低兼容版本。写入前在隔离线程中模拟汉化，应用失败时回滚。可在状态栏菜单恢复内置词库。

### English

- Added signed updates for the complete Simplified Chinese catalog, including regular expressions, templates, host notifications and settings.
- Start with the latest compatible local catalog, check for updates in the background and retry after network failures.
- Preview changes in a worker before writing, roll back failed updates and allow switching back to the bundled catalog.

## 1.1.1 - 2026-12-22

- 新增纯离线模式。开启 `offlineOnly` 后只使用安装包内的 `translations/zh-CN.json`，停用联网检查。
- Added a bundled-only mode that disables online checks.

## 1.1.0 - 2026-12-22

- 状态栏菜单新增漏翻扫描、候选列表和源码跳转，支持手动检查更新及查看更新日志。
- 打包前检查图标尺寸，精简安装包中的演示素材、源码映射和开发工具。
- Added untranslated text navigation, update checks, changelog notifications and icon validation. Reduced the VSIX size.

## 1.0.1 - 2026-12-22

### 中文

- 提前汉化等待启用的新版 Claude Code，检测到会话标签页时跳过全局刷新。
- 为有备份的主程序补丁添加启动检查、激活失败回滚和失败版本记忆。
- 支持重跑 GitHub Release 并通过 OIDC 发布同一份 VSIX 到 Marketplace。
- 在 Claude 侧边栏和编辑器标题栏加入地球按钮，可补齐简体中文并刷新所有 Webview。状态栏入口支持隐藏。
- 从 VS Code 恢复英文后暂停自动汉化，直到用户手动应用。
- 补充 338 条 Webview 和 77 条扩展宿主简体中文映射，覆盖文件夹信任、会话、登录和插件提示。

### English

- Added background patching for staged updates, activation recovery and repeatable Marketplace publishing.
- Added a Claude title bar action to apply Simplified Chinese and refresh webviews, plus an optional status bar menu.
- Restoring English in VS Code pauses automatic patching until the next manual application.
- Added Simplified Chinese translations for Webview text and native VS Code notifications.

## 0.3.1 - 2026-12-22

- 补丁写入前按语法树筛选字符串修改，保护判断条件、协议字段和常量。清单翻译限制在展示字段。修正网页搜索次数模板的插值。

- 更新至 Claude Code 2.1.353 的翻译，涵盖状态页、沙盒权限、语音和消息宽度设置。
- 自动汉化写入页面后刷新 Webview。状态栏菜单和手动操作通知也提供刷新入口。
- 合并启动检查，避免手动和自动应用同时写入。规则与文件哈希匹配时跳过已处理的文件。
- 新增本地安装的模拟汉化、脚本语法和 IPC 标识符检查。扩展图标缩至 512×512。

### English

- Updated translations for Claude Code 2.1.353, including status, permissions, voice, and message width.
- Refresh webviews after automatic page changes, skip unchanged patches, and coordinate manual and automatic operations.
- Added local syntax and IPC checks and resized the Marketplace icon.

## 0.3.0 - 2026-12-15

### 中文

- 将翻译表同步至 Claude Code VS Code 2.1.346。
- 合入 3,031 条 Webview 规则，覆盖会话列表时间、输出样式、记忆界面及新版提示。排除来源标记为跳过的规则。
- 新增命令面板、新手引导等 package.json 显示文本映射，并更新设置描述、Markdown 说明和枚举值。
- 按英文原文逐项翻译新版枚举说明，适应选项顺序变化。
- 新增 Webview 漏翻检查，记录 165 条跳过规则及原因。
- 新增 Webview 与设置文案候选的扫描和合并命令、状态栏快捷菜单及应用进度。
- GitHub Release 从对应版本的更新日志读取发布说明。
- 漏翻报告支持与上一版对比，加载词库时校验重复规则和无效正则。
- 漏翻扫描优先显示与渲染位置相关的文案，排除展示字典键，支持按版本选择并扫描原始备份。
- 固定翻译规则支持到期检查和显式清理。加入词库检查与 ESLint。
- 对可确定匹配边界的正则按窗口处理，VS Code 分批处理内置正则并更新进度。手动应用可选择关闭备份。
- 翻译扫描支持按作用域追踪常量、生成动态模板候选、单文件输入和一键更新漏翻基线。设置候选按配置键和字段区分。
- 汉化包的命令与设置说明支持中英文，发布流程兼容带 `v` 和纯数字标签。
- 新增独立候选导出。按配置键维护的设置词条支持过期检查和显式清理。
- 为大规模字符串映射增加批量匹配，并保护 IPC 命令值不被正则翻译改写。

### English

- Updated the translation pack for Claude Code VS Code 2.1.346.
- Imported 3,031 Webview rules for surfaces including session timestamps, output styles, memory, and new prompts. Entries marked to skip were excluded.
- Added structured package.json display text mappings for commands and onboarding, and refreshed setting descriptions and enum values.
- New enum descriptions match the original English text so changes in option order do not affect the translation.
- Added a Webview residual text scan and documented 165 skip decisions.
- Added candidate discovery and merging for Webview and settings text, a status bar menu, and patch progress.
- GitHub Release notes now come from the matching changelog section.
- Added batched matching for large translation maps and IPC command-value protection for regex rules.

## 0.2.1

### 中文

- 将扩展展示名称更新为 `Claude Code zh-CN（中文汉化包）`。

### English

- Updated the extension display name to `Claude Code zh-CN（中文汉化包）`.

## 0.2.0

### 中文

- 新增启动自动汉化与 Claude Code 更新后自动补丁，默认开启并允许在设置中关闭。
- 新增前置、内置、后置三阶段翻译规则，支持自定义字符串与正则规则。
- 新增 IPC 协议字符串保护，避免误翻译 `sendRequest` / `postMessage` 的 `type` 和 `command` 值。
- 新增 VS Code API 扩展定位、状态栏入口、打开设置和重新应用规则命令。
- 重新应用规则会从可信原始备份完整重建，失败时逐字节恢复操作前状态。
- 状态栏会动态显示已应用、待处理、运行中和失败状态；自动任务失败时提供日志与设置入口。
- 设置面板翻译支持按稳定配置键覆盖 `description`、`markdownDescription` 和枚举说明。
- 新增参考翻译差异工具，分类输出缺失、冲突和疑似 IPC 协议条目。
- 保留外置备份、SHA-256 校验、增量更新和外部修改保护机制。

### English

- Added startup and post-update automatic patching, enabled by default and configurable in Settings.
- Added pre/built-in/post translation stages with custom literal and regular-expression rules.
- Added IPC protocol protection for `type` and `command` values sent through `sendRequest` and `postMessage`.
- Added VS Code API discovery, a status-bar entry, settings command, and translation reapply command.
- Reapply now rebuilds from the trusted original backup and restores exact pre-operation bytes on failure.
- Added dynamic patched/pending/running/error status-bar states and actionable automatic-patch failure notifications.
- Added stable configuration-key translations for descriptions, Markdown descriptions, and enum descriptions.
- Added a reference translation diff tool that separates missing, conflicting, and possible IPC entries.
- Kept external backups, SHA-256 validation, safe incremental updates, and external-change protection.

## 0.1.2

### 中文

- 新增 VS Code Marketplace 扩展图标，并优化 README 的 Marketplace 安装与首次使用说明。

### English

- Added a Marketplace extension icon and improved the README installation and first-use instructions.

## 0.1.1

### 中文

- 补齐模型设置、终端提示、CLAUDE.md 引导和输入框快捷键等可见文案。
- 增量更新翻译时保留首次可信的原始备份，确保能够完整恢复英文文件。
- 当受管理文件包含无法识别的外部改动时拒绝应用补丁，避免覆盖用户修改。
- 新增增量更新、外部修改保护和逐字节恢复回归测试。

### English

- Completed visible translations for model settings, terminal prompts, CLAUDE.md guidance, and input shortcuts.
- Preserved the first trusted original backup across incremental translation updates.
- Refused patching when managed files contain unrecognized external changes.
- Added regression tests for incremental updates, external-change protection, and byte-for-byte restore.

## 0.1.0

### 中文

- 新增 CLI 与 VS Code 命令共用的 TypeScript Core。
- 新增 dry-run、状态检查、外置备份、SHA-256 校验、安全恢复和 JSON 报告。
- 新增应用补丁、恢复原文件、卸载前恢复、检查状态和查看报告命令。
- 新增跨环境扩展检测和首版简体中文翻译包。
- 新增 CI、Git 标签触发的 GitHub Release 自动化、Issue 模板、贡献指南和媒体素材规范。

### English

- Added a shared TypeScript core for CLI and VS Code commands.
- Added dry-run, status, external backups, SHA-256 validation, safe restore, and JSON reports.
- Added Apply, Restore, Restore Before Uninstall, Check Status, and Show Report commands.
- Added cross-environment extension detection and the initial zh-CN translation pack.
- Added CI, tagged GitHub Release automation, issue forms, contribution guidance, and media preparation docs.

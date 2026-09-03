# 更新日志 / Changelog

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

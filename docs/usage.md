# 使用说明

## 源码命令

```bash
npm run status
npm run dry-run
npm run apply
npm run reapply
npm run report
npm run restore
```

`reapply` 会先校验并恢复首次可信的英文备份，再用当前翻译包与自定义规则完整重建补丁。规则被删除或修改时应使用此命令；任何阶段失败都会恢复操作前文件。

对比其他项目的翻译规则：

```bash
npm run compare:translations -- /path/to/reference/translations/built-in.json
```

添加 `--json` 可输出机器可读报告，添加 `--strict` 可在存在缺失、冲突或疑似 IPC 条目时返回非零状态。

## VS Code 自动运行与状态栏

启动自动汉化和 Claude Code 更新后自动汉化默认开启，可在 `Claude Code Zh-CN Patch` 设置中分别关闭。状态栏含义：

- `$(check)`：补丁已应用且备份匹配；
- `$(warning)`：存在待应用翻译或规则刚刚变更；
- `$(sync~spin)`：正在检查或写入；
- `$(error)`：自动任务或手动操作失败；
- `$(circle-slash)`：未安装 Claude Code。

点击状态栏可打开详细状态。自动任务遇到权限、外部修改或配置错误时会提供“查看日志”和“打开设置”操作。

自定义目标路径：

```bash
npm run dry-run -- --target ~/.vscode-server/extensions/anthropic.claude-code-版本
npm run apply -- --target ~/.vscode-server/extensions/anthropic.claude-code-版本
```

同一环境存在多个安装位置时：

```bash
npm run apply -- --all
```

## 远程环境

补丁需要在 Claude Code 扩展实际安装的环境中运行：

- WSL：在 WSL 终端运行；
- Remote SSH：在远程终端运行；
- Dev Container：在容器终端运行；
- 本地扩展：在本地终端运行。

完成后执行 VS Code 命令 `Developer: Reload Window`。

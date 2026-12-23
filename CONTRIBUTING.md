# 参与贡献

感谢你帮助改进 Claude Code 中文补丁。

## 报告遗漏翻译

请优先使用“遗漏英文”Issue 模板，并提供：

- Claude Code 扩展版本；
- 英文原文；
- 建议译文；
- 文案所在界面；
- 已去除隐私信息的截图。

翻译表位于 `translations/zh-CN.json`：

- `ui`：Webview 固定 UI 文案；
- `uiRules`：Webview 的固定片段和正则规则；
- `skippedUi`：漏翻检查中排除的原文或模式及其原因；
- `host`：扩展主程序和命令文案；
- `rawFragments`：包含动态变量的模板片段；
- `package`：`package.json` 设置和命令描述。

升级 Claude Code 后，可运行 `npm run check:residual -- --target <扩展目录> --json` 查看候选和排除原因。检查在内存中预览内置翻译，不修改扩展文件。确认是 UI 文案后再补译。

可用 `npm run --silent check:residual -- --json > /tmp/claude-residual.json` 保存一份基线。扫描新版时加 `--baseline /tmp/claude-residual.json`，终端会优先展示新增候选，JSON 报告会另外记录新增和消失的条目。对比时尽量使用同一份翻译表和未打补丁的安装目录。

也可用 `npm run check:residual -- --update-baseline` 更新报告目录中的默认基线。之后扫描会自动读取它。两个扫描命令都支持 `--file` 指定原始文件、`--catalog` 指定词库，以及 `--out` 指定 JSON 报告路径。使用 `sync:translations --file` 时需选择 `webview` 或 `settings`。

用新版未打补丁的安装目录扫描，并把候选合入翻译表的 `pending`：

```bash
npm run sync:translations -- all --target /path/to/anthropic.claude-code-version --write
```

省略 `--write` 可只看预览。用 `webview` 或 `settings` 可单独扫描一类，`--ver 346` 或 `--ver 2.1.346` 可选定已安装版本。扫描优先读取本工具校验通过的原始备份，其次读取扩展文件旁的 `.bak`，最后读取当前文件。

Webview 报告优先展示能追踪到渲染调用或显示字段的文案。它能跟踪无歧义的变量、对象属性和简单函数返回值。其余候选仍按字符串特征列出，字典注入的英文查找键和已知 IPC 值会排除。设置扫描只看清单展示字段。

扫描器按 JavaScript 作用域查找常量，可追踪嵌套对象成员。带简单变量或成员引用的显示模板会生成 `pending.templates`，捕获组包含完整的模板占位符。审核命中范围和占位符后，再将译好的规则移入 `uiRules`。设置说明与枚举候选写入 `pending.settingEntries`，以配置键、字段和英文原文区分。填写译文并再次合并后，运行时按相同标识匹配。

审核候选后填写译文，再带 `--write` 扫描，当前目标仍存在的译文会并入运行时映射。词库基准版本中的固定规则若不再命中原版 Webview，会标记待清理并保留 40 天。用 `--prune` 预览到期候选，加 `--write` 才移除规则。正则规则、自定义译文和已知跳过项继续保留。

使用 `npm run sync:translations -- all --clean --out /tmp/claude-candidates.json` 可单独导出当前发现的未翻译候选。导出不读取旧的待译内容，也不写回词库。按配置键、字段和原文维护的设置词条同样有 40 天保留期。原文再次出现会取消待清理标记。用 `settings --prune` 预览设置词条，用 `all --prune` 同时预览两类词条，确认后再加 `--write`。已有的旧式设置映射继续保留。

用 `npm run compare:translations -- <参考翻译 JSON>` 对比词库。可加 `--json` 输出结构化报告，或加 `--strict` 让缺失、冲突或疑似 IPC 条目返回非零退出码。

不要提交 Claude Code 插件源码、修改后的插件文件或 `.vsix`。

CLI 入口在 `src/cli/`，VS Code 入口在 `src/extension.ts`。补丁、备份、翻译和报告由 `src/core/` 共用，窗口提示和日志集中在 `src/vscode/ui.ts`。

## 开发流程

用 `npm run check:residual -- --explain "Model"` 查看候选分类及相关规则。报告中的覆盖率按预览后消失的独立英文显示候选占比计算，范围限于扫描器识别出的显示位置。未命中表示规则在该版原始脚本上没有匹配，仍可能用于其他版本。使用 `--update-baseline` 保存基线后，JSON 报告可查看 `comparison.newlyUnmatched`。

兼容性工作流每天检查 Marketplace 最新 Linux x64 版本，同时验证两个历史版本和当前词库基准，报告保留 7 天。使用 `npm run stats` 查看发布统计。标准打包成功后，项目根目录只保留版本最高的三个同名正式 VSIX，带额外文件名后缀的安装包单独保留。

每次发布插件功能更新，递增插件版本，同步修改锁文件、工具版本和更新日志。单独发布完整词库时，递增 `translations/zh-CN.json` 中的 `meta.version` 并更新 `meta.updatedAt`。只改日期无法通过签名和 CI 的版本检查。用 `meta.minExtensionVersion` 限定最低兼容版本。

运行 `npm run sign:catalog`，将词库与 `translations/zh-CN.json.sig` 一起提交到 `main`。私钥保存在签名机器的 `~/.claude-code-zh-cn-patch/catalog-private.pem`，请安全备份，切勿提交。插件内置 `translations/catalog-public.pem`，更换公钥需要重新发布插件。

运行 `npm run verify` 可在内存中模拟汉化本机检测到的各个 Claude Code 版本，检查脚本语法、翻译前后的 AST 结构、逻辑字符串、IPC 标识符集合及清单 JSON。可重复指定目录，例如 `npm run verify -- --target <旧版本目录> --target <新版本目录>`。对比完整版本时请使用原始文件或校验通过的备份。

```bash
npm install
npm run lint
npm run check:catalog
npm run check
npm run dry-run
npm run package
```

提交 PR 前请确保：

1. TypeScript 编译通过；
2. 所有测试通过；
3. dry-run 不写入任何插件文件；
4. 新功能包含相应测试；
5. README 或 CHANGELOG 已按需更新；
6. 不包含账户、Token、日志、备份或私有开发文档。

## Commit 建议

[type]: description

```text
[feature]: add ...
[fix]: handle ...
[docs]: update ...
[translation]: add ...
[test]: cover ...
```

## 媒体素材与发布

公开素材放在 `media/`，原始截图和视频放在 Git 忽略的 `media/source/`。演示请使用空白示例项目，裁掉账户信息、Token、私有代码、仓库地址和本地路径。Marketplace 图标使用至少 128×128 像素的方形图片。GIF 建议宽 1000–1200 像素、10–15 FPS，并尽量控制在 10 MB 以内。

发布标签可用 `v0.3.0` 或 `0.3.0`。同一版本选一个标签即可。版本号须与 `package.json` 相同，且 `CHANGELOG.md` 中应有对应的二级标题。GitHub Release 会使用该章节作为发布说明。

首次发布前，在 Marketplace 发布者 `shanjiancaofu` 的 Trusted Publishing 页面创建策略。Repository owner 填 `shanjiancaofu`，Repository 填 `claude-code-vscode-zh-cn`，Workflow 填 `release.yml`，Environment 留空。标签工作流先上传 GitHub Release，再校验同一份 VSIX 并通过 OIDC 发布到 Marketplace。若只有商店发布失败，配置好策略后在 Actions 中重跑失败作业即可。重跑整个流程时会复用校验通过的已有附件，缺失时重新构建，校验失败时停止。商店中已存在的版本会跳过。

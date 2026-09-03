# Claude Code Zh-CN Patch Helper

[简体中文](./README.md) | English

An unofficial, safely recoverable Simplified Chinese UI patch helper for the official Claude Code VS Code extension.

[![CI](https://github.com/shanjiancaofu/claude-code-vscode-zh-cn/actions/workflows/ci.yml/badge.svg)](https://github.com/shanjiancaofu/claude-code-vscode-zh-cn/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/shanjiancaofu/claude-code-vscode-zh-cn?display_name=tag)](https://github.com/shanjiancaofu/claude-code-vscode-zh-cn/releases)
[![VS Code Marketplace](https://img.shields.io/visual-studio-marketplace/v/shanjiancaofu.claude-code-zh-cn-patch-helper?label=VS%20Code%20Marketplace)](https://marketplace.visualstudio.com/items?itemName=shanjiancaofu.claude-code-zh-cn-patch-helper)
[![Marketplace Installs](https://img.shields.io/visual-studio-marketplace/i/shanjiancaofu.claude-code-zh-cn-patch-helper)](https://marketplace.visualstudio.com/items?itemName=shanjiancaofu.claude-code-zh-cn-patch-helper)
[![License](https://img.shields.io/github/license/shanjiancaofu/claude-code-vscode-zh-cn)](./LICENSE)

This project does **not** contain or redistribute Claude Code, modified VSIX packages, or Anthropic source code. It only patches visible UI strings in a locally installed official extension and preserves checksum-verified original backups.

## Install and get started

1. Install the official `Claude Code for VS Code` extension.
2. Install this helper from the [VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=shanjiancaofu.claude-code-zh-cn-patch-helper), or search for `Claude Code Zh-CN Patch Helper` in the Extensions view.
3. Open the Command Palette (`Ctrl+Shift+P`) and run `Claude Code Zh-CN Patch: Apply Patch`.
4. Review the target directory and replacement count, then confirm.
5. Run `Developer: Reload Window`.

Command-line installation:

```bash
code --install-extension shanjiancaofu.claude-code-zh-cn-patch-helper
```

> By default, the helper checks and applies missing translations after VS Code starts and after Claude Code is installed or updated. Automatic patching can be disabled in Settings, and original files can be restored at any time.

## Preview

### Before and after

![Claude Code before and after the zh-CN patch](./media/before-after.png)

### Patch result

<p align="center">
  <img src="./media/apply-patch.gif" width="480" alt="Claude Code zh-CN patch demo">
</p>

<details>
<summary>Show Command Palette</summary>

![Claude Code Zh-CN Patch commands](./media/commands.png)

</details>

<details>
<summary>Show the complete patch and restore workflow</summary>

#### Apply confirmation

![Apply patch confirmation](./media/apply-confirm.png)

#### Status before applying

![Status before applying the patch](./media/status-before.png)

#### Status after applying

![Status after applying the patch](./media/status.png)

#### Restore confirmation

![Restore original files confirmation](./media/restore-confirm.png)

</details>

## Features

- Shared TypeScript core for both CLI and VS Code commands
- Detects VS Code, Remote SSH, WSL, Dev Containers, Cursor, Windsurf, VSCodium and code-server installations
- Dry-run preview before writing
- External timestamped backups with SHA-256 manifests
- Safe restore with version and checksum validation
- Status checks and JSON patch reports
- Automatic patching after VS Code starts or Claude Code updates (enabled by default and configurable)
- Pre/built-in/post translation stages with custom literal and regular-expression rules
- IPC protocol protection for `sendRequest` / `postMessage` identifiers
- Full rule rebuilds from the trusted original backup
- Dynamic status-bar states and actionable automatic-patch failure notifications
- Stable configuration-key translations for the Claude Code Settings UI
- A translation diff tool for missing, conflicting, and possible protocol entries
- No telemetry, uploads, or access to project source code

## Other installation methods

### Source usage

```bash
git clone https://github.com/shanjiancaofu/claude-code-vscode-zh-cn.git
cd claude-code-vscode-zh-cn
npm install
npm run status
npm run dry-run
npm run apply
```

Rebuild the patch from the trusted original backup or audit another translation pack:

```bash
npm run reapply
npm run compare:translations -- /path/to/reference/translations/built-in.json
```

Restore the original files before uninstalling this tool:

```bash
npm run restore
```

Pass a non-standard extension location after `--`:

```bash
npm run apply -- --target /path/to/anthropic.claude-code-version
```

### VSIX usage

Download the latest `.vsix` from [GitHub Releases](https://github.com/shanjiancaofu/claude-code-vscode-zh-cn/releases), or build it locally:

```bash
npm run compile
npm run package
code --install-extension claude-code-zh-cn-patch-helper-0.2.1.vsix
```

Then open the Command Palette and run:

- `Claude Code Zh-CN Patch: Apply Patch`
- `Claude Code Zh-CN Patch: Restore Original Files`
- `Claude Code Zh-CN Patch: Restore Before Uninstall`
- `Claude Code Zh-CN Patch: Check Status`
- `Claude Code Zh-CN Patch: Show Patch Report`
- `Claude Code Zh-CN Patch: Open Settings`
- `Claude Code Zh-CN Patch: Reapply Translation Rules`

## Settings

- `claudeCodeZhCnPatch.autoApplyOnStartup`: apply missing translations after startup (default: on)
- `claudeCodeZhCnPatch.autoApplyOnUpdate`: reapply after Claude Code is installed or updated (default: on)
- `claudeCodeZhCnPatch.preTranslationRules`: custom rules that run before bundled translations
- `claudeCodeZhCnPatch.postTranslationRules`: custom override rules that run after bundled translations
- `claudeCodeZhCnPatch.showNotifications`: notify after automatic changes
- `claudeCodeZhCnPatch.claudeCodeExtensionId`: extension ID used for VS Code API discovery

## Important behavior

The helper modifies only these files inside a validated `anthropic.claude-code-*` directory:

- `extension.js`
- `webview/index.js`
- `package.json`

Backups and reports are stored outside extension directories under `~/.claude-code-zh-cn-patch/`. Updating Claude Code normally creates a new extension directory, so the patch must be applied again. Uninstalling this helper does not automatically undo an existing patch.

## Documentation

- [Usage](./docs/usage.md)
- [Compatibility](./docs/compatibility.md)
- [FAQ](./docs/faq.md)
- [Contributing](./CONTRIBUTING.md)
- [Screenshot and GIF guide](./docs/screenshots.md)

If this project helps, consider giving it a ⭐ Star so more Chinese Claude Code users can find it.

## Disclaimer

This project is unofficial and is not affiliated with or endorsed by Anthropic. Claude Code and related trademarks belong to Anthropic. Users must install the official Claude Code extension separately.

## License

The helper code and community translation data are licensed under the [MIT License](./LICENSE). This license does not apply to Claude Code itself.

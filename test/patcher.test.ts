import assert from "node:assert/strict";
import { promises as fs } from "node:fs";
import path from "node:path";
import test from "node:test";
import { createFakeExtension, cleanupFakeExtension } from "./helpers";
import { applyPatch } from "../src/core/patcher";
import { verifyPendingHost } from "../src/core/backup";
import { detectLatestExtension } from "../src/core/detector";
import { authenticateCatalog, rebuildCatalog } from "../src/core/catalog-update";
import { defaultTranslationPath, loadTranslationPack } from "../src/core/translation";

test("signed full catalog updates all three targets and rolls back on failed activation of the cache", async () => {
  const pack = await loadTranslationPack();
  const signature = JSON.parse(await fs.readFile(defaultTranslationPath() + ".sig", "utf8"));
  await authenticateCatalog(pack, signature);
  await assert.rejects(authenticateCatalog({ ...pack, locale: "x" }, signature));
  const fixture = await createFakeExtension();
  process.env.CLAUDE_CODE_ZH_CN_STATE_DIR = fixture.state;
  try {
    const target = await detectLatestExtension(fixture.root);
    const options = { mode: "vscode" as const, targetPath: fixture.root };
    const report = await applyPatch(options);
    const paths = [...report.files.map(item => item.absolutePath), path.join(report.backupPath!, "manifest.json")];
    const snapshot = () => Promise.all(paths.map(file => fs.readFile(file, "utf8")));
    const before = await snapshot();
    const next = { ...pack, ui: {}, uiRules: [{ original: '"Accept"', chinese: '"同意"', regex: true }],
      host: { "Claude Code: Show Logs": "新日志" }, package: { "Claude Code: Show Logs": "新标题" }, settings: {} };
    await assert.rejects(rebuildCatalog(target, next, options, async () => {
      throw new Error("cache failed");
    }, () => true), /cache failed/);
    assert.deepEqual(await snapshot(), before);
    await rebuildCatalog(target, next, options, async () => {}, () => true);
    const [webview, host, manifest] = await snapshot();
    assert.match(webview, /同意/);
    assert.match(host, /新日志/);
    assert.match(manifest, /新标题/);
  } finally {
    await cleanupFakeExtension(fixture.root);
  }
});

test("failed activation rolls back only the host and suppresses automatic retries until manual retry", async () => {
  const fixture = await createFakeExtension();
  process.env.CLAUDE_CODE_ZH_CN_STATE_DIR = fixture.state;
  try {
    const target = await detectLatestExtension(fixture.root);
    const host = path.join(fixture.root, "extension.js");
    const original = await fs.readFile(host);
    const options = { mode: "vscode" as const, targetPath: fixture.root };
    await applyPatch(options);
    assert.notDeepEqual(await fs.readFile(host), original);
    assert.equal(await verifyPendingHost(target, async () => { throw new Error("activation"); }), false);
    assert.deepEqual(await fs.readFile(host), original);
    assert.match(await fs.readFile(path.join(fixture.root, "webview/index.js"), "utf8"), /接受/);
    assert.equal((await applyPatch({ ...options, automatic: true })).availableReplacements, 0);
    assert.deepEqual(await fs.readFile(host), original);
    await applyPatch(options);
    let calls = 0;
    await verifyPendingHost(target, async () => calls++);
    await verifyPendingHost(target, async () => calls++);
    assert.equal(calls, 1);
  } finally {
    await cleanupFakeExtension(fixture.root);
  }
});

test("dry-run does not write and apply creates an external backup", async () => {
  const fixture = await createFakeExtension();
  process.env.CLAUDE_CODE_ZH_CN_STATE_DIR = fixture.state;
  const webview = path.join(fixture.root, "webview/index.js");
  const before = await fs.readFile(webview, "utf8");
  try {
    const preview = await applyPatch({ mode: "cli", dryRun: true, targetPath: fixture.root });
    assert.ok((preview.availableReplacements ?? 0) > 0);
    assert.equal(await fs.readFile(webview, "utf8"), before);

    const report = await applyPatch({ mode: "cli", targetPath: fixture.root });
    assert.ok(report.backupPath);
    assert.match(await fs.readFile(webview, "utf8"), /接受/);
    assert.ok(await fs.stat(path.join(report.backupPath!, "manifest.json")));
  } finally {
    await cleanupFakeExtension(fixture.root);
  }
});

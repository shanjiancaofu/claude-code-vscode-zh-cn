import assert from "node:assert/strict";
import { promises as fs } from "node:fs";
import path from "node:path";
import test from "node:test";
import { applyPatch } from "../src/core/patcher";
import { reapplyPatch } from "../src/core/patcher";
import { cleanupFakeExtension, createFakeExtension } from "./helpers";
import { detectLatestExtension } from "../src/core/detector";
import { findLatestBackup } from "../src/core/backup";

test("reapply rebuilds the patch from the trusted original backup", async () => {
  const fixture = await createFakeExtension();
  process.env.CLAUDE_CODE_ZH_CN_STATE_DIR = fixture.state;
  const webview = path.join(fixture.root, "webview/index.js");
  try {
    await applyPatch({
      mode: "cli",
      targetPath: fixture.root,
      preTranslationRules: [{ original: "Accept", chinese: "确认" }]
    });
    assert.match(await fs.readFile(webview, "utf8"), /确认/);

    const report = await reapplyPatch({ mode: "cli", targetPath: fixture.root });
    const rebuilt = await fs.readFile(webview, "utf8");
    assert.match(rebuilt, /接受/);
    assert.doesNotMatch(rebuilt, /确认/);
    const backup = await findLatestBackup(await detectLatestExtension(fixture.root));
    assert.equal(backup?.manifest.files.find(file => file.relativePath === "webview/index.js")?.replacementCount,
      report.files.find(file => file.relativePath === "webview/index.js")?.replacementCount);
  } finally {
    await cleanupFakeExtension(fixture.root);
  }
});

test("failed reapply restores the exact pre-operation bytes", async () => {
  const fixture = await createFakeExtension();
  process.env.CLAUDE_CODE_ZH_CN_STATE_DIR = fixture.state;
  const webview = path.join(fixture.root, "webview/index.js");
  try {
    await applyPatch({ mode: "cli", targetPath: fixture.root });
    const before = await fs.readFile(webview);
    await assert.rejects(reapplyPatch({
      mode: "cli",
      targetPath: fixture.root,
      preTranslationRules: [{ original: "(", chinese: "错误", regex: true }]
    }), /已恢复操作前状态/);
    assert.deepEqual(await fs.readFile(webview), before);
  } finally {
    await cleanupFakeExtension(fixture.root);
  }
});

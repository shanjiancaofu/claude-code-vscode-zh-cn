import assert from "node:assert/strict";
import test from "node:test";
import { compareTranslationRules } from "../src/core/translation-diff";
import { TranslationPack } from "../src/core/types";

const current: TranslationPack = {
  meta: { name: "zh-CN", description: "test", version: "test", targetExtension: "anthropic.claude-code" },
  locale: "zh-CN",
  testedExtensionVersion: "test",
  ui: { Accept: "接受", Model: "模型" },
  host: {},
  rawFragments: {},
  package: {}
};

test("translation diff normalizes quoted rules and separates missing, conflicts, and IPC suspects", () => {
  const report = compareTranslationRules(current, [
    { original: '"Accept"', chinese: '"接受"' },
    { original: '"Model"', chinese: '"模型选择"' },
    { original: '"New label"', chinese: '"新标签"' },
    { original: '"install_plugin"', chinese: '"安装插件"' }
  ]);
  assert.deepEqual(report.missing.map(item => item.source), ["New label", "install_plugin"]);
  assert.deepEqual(report.conflicts.map(item => item.source), ["Model"]);
  assert.deepEqual(report.ipcSuspects.map(item => item.source), ["install_plugin"]);
});

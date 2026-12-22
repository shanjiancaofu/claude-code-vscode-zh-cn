import assert from "node:assert/strict";
import test from "node:test";
import { applyTranslationRules, extractIpcValues, replaceFile } from "../src/core/replacement";
import { TranslationPack } from "../src/core/types";
import { guardScript } from "../src/core/guard";

const pack: TranslationPack = {
  meta: {
    name: "zh-CN",
    description: "test",
    version: "test",
    targetExtension: "anthropic.claude-code"
  },
  locale: "zh-CN",
  testedExtensionVersion: "test",
  ui: { Accept: "接受" },
  host: {},
  rawFragments: {},
  package: {}
};

test("only display occurrences change when a label doubles as a protocol or comparison value", () => {
  const logic = 'const ACTION="Accept";if(x==="Accept")x.includes("Accept");switch(x){case "Accept":break;}obj.type="Accept";';
  const source = logic + 'render({command:"Accept",title:"Accept"})';
  const result = replaceFile("webview/index.js", source, pack);
  assert.equal(result.content, logic + 'render({command:"Accept",title:"接受"})');
  assert.throws(() => guardScript("webview/index.js", source, source.replace("Accept", "接受")), /逻辑字符串/);
});

test("verification rejects changes to executable expressions and template interpolation", () => {
  const source = 'render(`Hello ${user}`, 1, /abc/)';
  for (const modified of [source.replace("user", "other"), source.replace("1", "2"),
    source.replace("abc", "def"), source.replace("${user}", "user"), source + ";run()"]) {
    assert.throws(() => guardScript("webview/index.js", source, modified), /AST/);
  }
  assert.equal(guardScript("webview/index.js", source, source.replace("${user}", "user"), true), source);
});

test("manifest translations leave defaults, commands, enums and conditions intact", () => {
  const command = { title: "Accept", command: "Accept", when: "Accept" };
  const schema = { description: "Accept", default: "Accept", enum: ["Accept"] };
  const input = { name: "Accept", contributes: { commands: [command], configuration: { properties: { x: schema } } } };
  const result = replaceFile("package.json", JSON.stringify(input), { ...pack, package: pack.ui });
  const output = JSON.parse(result.content);
  assert.equal(output.name, "Accept");
  assert.deepEqual(output.contributes.commands[0], { ...command, title: "接受" });
  assert.deepEqual(output.contributes.configuration.properties.x, { ...schema, description: "接受" });
});

test("custom rules run before and after bundled translations", () => {
  const result = replaceFile("webview/index.js", 'const a="Welcome";const b="Accept";', pack, {
    preRules: [{ original: "Welcome", chinese: "欢迎" }],
    postRules: [{ original: "接受", chinese: "同意" }]
  });
  assert.equal(result.content, 'const a="欢迎";const b="同意";');
  assert.equal(result.count, 3);
});

test("custom regular-expression rules support flags", () => {
  const result = applyTranslationRules("Error ERROR error", [{
    original: "error",
    chinese: "错误",
    regex: true,
    flags: "gi"
  }]);
  assert.equal(result.content, "错误 错误 错误");
  assert.equal(result.count, 3);
});

test("non-global regular expressions count one replacement even with capture groups", () => {
  const result = applyTranslationRules("Error Error", [{
    original: "(Error)",
    chinese: "$1!",
    regex: true,
    flags: ""
  }]);
  assert.equal(result.content, "Error! Error");
  assert.equal(result.count, 1);
});

test("IPC type and command values are protected from literal translation", () => {
  const source = 'postMessage({type:"Accept"});sendRequest({command:\'install_plugin\'});';
  const protectedValues = extractIpcValues(source);
  assert.deepEqual([...protectedValues], ["Accept", "install_plugin"]);
  assert.equal(replaceFile("webview/index.js", source, pack).content, source);
  assert.equal(applyTranslationRules(source, [
    { original: "install_plugin", chinese: "安装插件" }
  ]).content, source);
});

test("IPC scanning supports nested payloads, whitespace, quotes, and multiple calls", () => {
  const source = [
    'sendRequest( {data:{items:[1,2]},type:"install_plugin"})',
    "postMessage({data:{key:'value'},command:'refresh_marketplace'})",
    "sendRequest(\n {type:`set_plugin_enabled`}\n)"
  ].join(";");
  assert.deepEqual([...extractIpcValues(source)], [
    "install_plugin",
    "refresh_marketplace",
    "set_plugin_enabled"
  ]);
});

test("IPC scanning ignores non-protocol properties and does not cross call boundaries", () => {
  const source = [
    'sendRequest({data:"install_plugin",name:"add_marketplace",type:"list"})',
    'sendRequest({data:"closed"});const unrelated={type:"not_a_message"}',
    'console.log("refresh_marketplace")'
  ].join(";");
  assert.deepEqual([...extractIpcValues(source)], ["list"]);
});

test("package settings are translated by stable configuration keys", () => {
  const packagePack: TranslationPack = {
    ...pack,
    package: {},
    settings: {
      descriptions: { "claudeCode.useTerminal": "使用终端" },
      markdownDescriptions: { "claudeCode.useTerminal": "**使用终端：** 描述" },
      enumDescriptions: { "claudeCode.useTerminal": ["选项一", "选项二"] }
    }
  };
  const source = JSON.stringify({
    contributes: {
      configuration: {
        properties: {
          "claudeCode.useTerminal": {
            description: "Upstream text changed",
            enumDescriptions: ["One", "Two"]
          }
        }
      }
    }
  });
  const result = replaceFile("package.json", source, packagePack);
  const property = JSON.parse(result.content).contributes.configuration.properties["claudeCode.useTerminal"];
  assert.equal(property.description, "使用终端");
  assert.equal(property.markdownDescription, "**使用终端：** 描述");
  assert.deepEqual(property.enumDescriptions, ["选项一", "选项二"]);
  assert.equal(result.count, 3);
});

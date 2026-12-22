import * as vscode from "vscode";
import { parse, Node } from "acorn";
import path from "node:path";
import { detectLatestExtension } from "../core/detector";
import { extractIpcValues } from "../core/replacement";
import { loadTranslationPack } from "../core/translation";
import { runtimeOptions } from "./configuration";
import { withPatchProgress } from "./ui";

interface Hit { start: number; end: number }
let last: { document: vscode.TextDocument; uri: vscode.Uri; version: number; hits: Map<string, Hit[]> } | undefined;

async function scan() {
  const options = runtimeOptions();
  const target = await detectLatestExtension(options.targetPath);
  const uri = vscode.Uri.file(path.join(target.path, "webview/index.js"));
  const document = await vscode.workspace.openTextDocument(uri);
  if (last?.document === document && last.version === document.version) return last;
  const pack = options.catalog ?? await loadTranslationPack(options.translationPath);
  const source = document.getText();
  const excluded = extractIpcValues(source);
  const patterns: RegExp[] = [];
  for (const rule of pack.skippedUi ?? []) {
    if (rule.regex) patterns.push(new RegExp(rule.original, rule.flags?.replace(/[gy]/g, "")));
    else excluded.add(rule.original);
  }
  const hits = new Map<string, Hit[]>();
  const stack: Node[] = [parse(source, { ecmaVersion: "latest", sourceType: "module" })];
  while (stack.length) {
    const node = stack.pop()!;
    const value = node.type === "Literal" ? (node as import("acorn").Literal).value :
      node.type === "TemplateElement" ? (node as import("acorn").TemplateElement).value.cooked : null;
    if (typeof value === "string") {
      const label = value.trim();
      if (label.length < 3 || label.length > 300 || /[\p{Script=Han}{};<>]|^(https?:|data:)/u.test(label)
          || !/^[A-Z][a-z]+$|[A-Za-z]{2,}\s+[A-Za-z]{2,}/.test(label)) continue;
      const raw = source.slice(node.start, node.end);
      if (excluded.has(value) || excluded.has(raw) || excluded.has(JSON.stringify(label)) ||
          patterns.some(pattern => pattern.test(raw) || pattern.test(label))) continue;
      const locations = hits.get(label) ?? [];
      locations.push({ start: node.start, end: node.end });
      hits.set(label, locations);
      continue;
    }
    for (const [field, child] of Object.entries(node)) {
      if (field === "key" || field === "test" || field === "property") continue;
      if (Array.isArray(child)) {
        for (const item of child) if (item?.type) stack.push(item);
      } else if (child?.type) stack.push(child);
    }
  }
  for (const locations of hits.values()) locations.sort((a, b) => a.start - b.start);
  last = { document, uri, version: document.version, hits };
  return last;
}

export async function showResiduals(rescan: boolean): Promise<void> {
  if (rescan) last = undefined;
  const result = await withPatchProgress("扫描当前 Claude Code 页面中的英文候选", scan);
  if (!result.hits.size) {
    await vscode.window.showInformationMessage("当前页面未发现英文候选。");
    return;
  }
  const choice = await vscode.window.showQuickPick(
    [...result.hits].map(([label, locations]) => ({ label, description: `${locations.length} 处`, locations }))
      .sort((a, b) => a.label.localeCompare(b.label)),
    { placeHolder: `${result.hits.size} 条英文候选，选择后定位到已安装的 Webview 源文件` }
  );
  if (!choice) return;
  const hit = choice.locations.length === 1 ? choice.locations[0] :
    (await vscode.window.showQuickPick(choice.locations.map((hit, i) => ({
      label: `第 ${i + 1} 处`, description: `偏移 ${hit.start}`, hit
    }))))?.hit;
  if (!hit) return;
  const document = await vscode.workspace.openTextDocument(result.uri);
  if (document !== result.document || document.version !== result.version) {
    await vscode.window.showWarningMessage("文件已更新，请重新扫描。");
    return;
  }
  await vscode.window.showTextDocument(document, {
    preview: true, selection: new vscode.Range(document.positionAt(hit.start), document.positionAt(hit.end))
  });
}

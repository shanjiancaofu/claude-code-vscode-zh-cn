import ts from "typescript";
import path from "node:path";
import { readTranslationSource } from "../core/backup";
import { detectLatestExtension } from "../core/detector";
import { extractIpcValues, replaceFile } from "../core/replacement";
import { defaultTranslationPath, loadTranslationPack } from "../core/translation";
import { TranslationPack } from "../core/types";
import { pathExists, readJson, reportRoot, writeJson } from "../utils/storage";

export async function readScanInput(file: string | undefined, livePath: string | undefined, version: string | undefined, kind: "package.json" | "webview/index.js") {
  if (file) {
    if (livePath || version) throw new Error("--file 不能与 --target 或 --ver 一起用。");
    const { readFile } = await import("node:fs/promises");
    return { path: path.resolve(file), version: undefined, source: await readFile(file, "utf8") };
  }
  const target = await detectLatestExtension(livePath, version);
  return { path: target.path, version: target.version, source: await readTranslationSource(target, kind) };
}

function isEnglishCandidate(text: string): boolean {
  if (text.length < 3 || text.length > 300 || !/[a-z]/i.test(text)) return false;
  if (/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(text)) return false;
  if (/^(?:https?:|data:|file:|blob:)|[;{}=<>]/i.test(text)) return false;
  return /^[A-Z][a-z]{2,}$/.test(text) || /[A-Za-z]{2,}\s+(?:[aAI]\s+)?[A-Za-z]{2,}/.test(text);
}

export function collectResiduals(source: string, pack: TranslationPack, ipcValues: Set<string>) {
  const tree = ts.createSourceFile("webview.js", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  const host = ts.createCompilerHost({ noLib: true });
  host.getSourceFile = name => name === tree.fileName ? tree : undefined;
  const checker = ts.createProgram([tree.fileName], { noLib: true, noResolve: true, allowJs: true }, host).getTypeChecker();
  const exact = new Map<string, string>();
  const patterns: Array<{ expression: RegExp; reason: string }> = [];
  const injectedKeys = new Set<string>();
  for (const rule of pack.uiRules ?? []) {
    if (!rule.chinese.includes("??")) continue;
    for (const match of rule.chinese.matchAll(/"([^"\\]+)"\s*:\s*"[^"\\]*[\p{Script=Han}][^"\\]*"/gu)) {
      injectedKeys.add(match[1]);
    }
  }
  for (const rule of pack.skippedUi ?? []) {
    if (rule.regex) {
      patterns.push({ expression: new RegExp(rule.original, rule.flags?.replace(/[gy]/g, "")), reason: rule.reason });
    } else {
      exact.set(rule.original, rule.reason);
    }
  }

  const candidates = new Set<string>();
  const displayCandidates = new Set<string>();
  const excluded = new Map<string, string>();
  const displayRoots: ts.Expression[] = [];
  const displayNodes = new Set<ts.Node>();
  const fields = new Set(["children", "title", "label", "placeholder", "tooltip", "aria-label", "ariaLabel", "closeLabel", "alt", "description", "message"]);
  const pending: ts.Node[] = [tree];
  while (pending.length) {
    const node = pending.pop()!;
    ts.forEachChild(node, child => { pending.push(child); });
    if (ts.isPropertyAssignment(node) && (ts.isIdentifier(node.name) || ts.isStringLiteral(node.name)) && fields.has(node.name.text)) {
      displayRoots.push(node.initializer);
    }
    if (ts.isCallExpression(node)) {
      const name = ts.isPropertyAccessExpression(node.expression) ? node.expression.name.text : node.expression.getText(tree);
      if (name === "createElement") displayRoots.push(...node.arguments.slice(2));
      const [tag, props] = node.arguments;
      if (tag && ts.isStringLiteral(tag) && /^[a-z][a-z0-9-]*$/.test(tag.text) &&
          props && (ts.isObjectLiteralExpression(props) || props.kind === ts.SyntaxKind.NullKeyword)) {
        displayRoots.push(...node.arguments.slice(2));
      }
    }
  }
  const resolve = (node: ts.Node, seen = new Set<ts.Node>()): ts.Node | undefined => {
    if (seen.has(node)) return;
    seen.add(node);
    if (ts.isParenthesizedExpression(node)) return resolve(node.expression, seen);
    if (ts.isIdentifier(node)) {
      const declaration = checker.getSymbolAtLocation(node)?.valueDeclaration;
      if (declaration && ts.isVariableDeclaration(declaration) && declaration.initializer &&
          ts.isVariableDeclarationList(declaration.parent) && (declaration.parent.flags & ts.NodeFlags.Const)) {
        return resolve(declaration.initializer, seen);
      }
      if (declaration && ts.isFunctionDeclaration(declaration)) return declaration;
      return;
    }
    if (ts.isPropertyAccessExpression(node)) {
      const object = resolve(node.expression, seen);
      if (!object || !ts.isObjectLiteralExpression(object)) return;
      for (const entry of [...object.properties].reverse()) {
        if (ts.isSpreadAssignment(entry) || (entry.name && ts.isComputedPropertyName(entry.name))) return;
        if (ts.isPropertyAssignment(entry) && (ts.isIdentifier(entry.name) || ts.isStringLiteral(entry.name))
            && entry.name.text === node.name.text) return resolve(entry.initializer, seen);
      }
      return;
    }
    return node;
  };

  const escapePattern = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const templateCandidates = new Map<string, { original: string; chinese: string; regex: true; flags: string; sample: string }>();
  const follow = (node: ts.Node): void => {
    if (displayNodes.has(node)) return;
    displayNodes.add(node);
    if (ts.isIdentifier(node) || ts.isPropertyAccessExpression(node) || ts.isParenthesizedExpression(node)) {
      const value = resolve(node);
      if (value) follow(value);
    } else if (ts.isConditionalExpression(node)) {
      follow(node.whenTrue);
      follow(node.whenFalse);
    } else if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken) {
      follow(node.left);
      follow(node.right);
    } else if (ts.isArrayLiteralExpression(node)) {
      node.elements.forEach(follow);
    } else if (ts.isCallExpression(node)) {
      const callee = resolve(node.expression);
      if (callee && (ts.isFunctionDeclaration(callee) || ts.isFunctionExpression(callee) || ts.isArrowFunction(callee))) {
        if (callee.body && ts.isBlock(callee.body)) {
          callee.body.statements.forEach(statement => {
            if (ts.isReturnStatement(statement) && statement.expression) follow(statement.expression);
          });
        } else if (callee.body) follow(callee.body);
      }
    } else if (ts.isTemplateExpression(node)) {
      displayNodes.add(node.head);
      node.templateSpans.forEach(span => {
        displayNodes.add(span.literal);
        follow(span.expression);
      });
      const parts = [node.head, ...node.templateSpans.map(span => span.literal)];
      if (isEnglishCandidate(parts.map(part => part.text).join(" ").trim()) &&
          node.templateSpans.length <= 9 && node.getWidth(tree) <= 600) {
        const original = parts.map((part, index) => {
          const raw = part.getText(tree).slice(index === 0 ? 0 : 1);
          if (index === parts.length - 1) return escapePattern(raw);
          const expression = node.templateSpans[index].expression.getText(tree);
          const body = /^(?:[\w$]+\.)*[\w$]+$/.test(expression)
            ? String.raw`(?:[\w$]+\.)*[\w$]+` : escapePattern(expression);
          return escapePattern(raw.slice(0, -2)) + "(\\$\\{" + body + "\\})";
        }).join("");
        const sample = node.getText(tree);
        if (!templateCandidates.has(original) && new RegExp(original).test(sample)) {
          templateCandidates.set(original, { original, chinese: "", regex: true, flags: "g", sample });
        }
      }
    }
  };
  displayRoots.forEach(follow);
  pending.push(tree);
  while (pending.length) {
    const node = pending.pop()!;
    ts.forEachChild(node, child => { pending.push(child); });
    if (!ts.isStringLiteralLike(node) && !ts.isTemplateLiteralToken(node)) continue;
    const text = displayNodes.has(node) ? node.text : node.text.trim();
    if (!isEnglishCandidate(text.trim())) continue;

    const spellings = [node.getText(tree), text, JSON.stringify(text)];
    const reason = ipcValues.has(node.text) ? "IPC 协议值" : injectedKeys.has(text) ? "展示字典的英文查找键" :
      spellings.map(value => exact.get(value)).find(Boolean) ??
      patterns.find(({ expression }) => spellings.some(value => expression.test(value)))?.reason;
    if (reason) excluded.set(text, reason);
    else if (ts.isPropertyAssignment(node.parent) && node.parent.name === node) continue;
    else {
      candidates.add(text);
      if (displayNodes.has(node)) displayCandidates.add(text);
    }
  }
  return {
    candidates: [...candidates].sort(),
    displayCandidates: [...displayCandidates].sort(),
    templateCandidates: [...templateCandidates.values()],
    excluded: [...excluded].map(([text, reason]) => ({ text, reason })).sort((a, b) => a.text.localeCompare(b.text))
  };
}

async function main(args: string[]): Promise<void> {
  if (args.includes("--help")) {
    console.log("Usage: npm run check:residual -- [--target <dir> | --file <webview.js>] [--ver <version>] [--catalog <json>] [--out <json>] [--baseline <json>] [--update-baseline] [--explain <text>] [--json]");
    return;
  }
  let targetPath: string | undefined;
  let baselinePath: string | undefined;
  let version: string | undefined;
  let file: string | undefined;
  let catalog: string | undefined;
  let output: string | undefined;
  let updateBaseline = false;
  let json = false;
  let explain: string | undefined;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--json") json = true;
    else if (args[i] === "--explain" && args[i + 1]) explain = args[++i];
    else if (args[i] === "--update-baseline") updateBaseline = true;
    else if (args[i] === "--file" && args[i + 1] && !args[i + 1].startsWith("--")) file = args[++i];
    else if (args[i] === "--catalog" && args[i + 1] && !args[i + 1].startsWith("--")) catalog = args[++i];
    else if (args[i] === "--out" && args[i + 1] && !args[i + 1].startsWith("--")) output = args[++i];
    else if (args[i] === "--target" && args[i + 1] && !args[i + 1].startsWith("--")) targetPath = args[++i];
    else if (args[i] === "--baseline" && args[i + 1] && !args[i + 1].startsWith("--")) baselinePath = args[++i];
    else if (args[i] === "--ver" && args[i + 1] && !args[i + 1].startsWith("--")) version = args[++i];
    else throw new Error(`参数无效：${args[i]}。使用 --help 查看用法。`);
  }
  const [target, pack] = await Promise.all([readScanInput(file, targetPath, version, "webview/index.js"), loadTranslationPack(catalog)]);
  const original = target.source;
  const preview = replaceFile("webview/index.js", original, pack);
  const ipc = extractIpcValues(original);
  const before = collectResiduals(original, pack, ipc);
  const residuals = collectResiduals(preview.content, pack, ipc);
  const remaining = new Set(residuals.displayCandidates);
  const total = before.displayCandidates.length;
  const translated = before.displayCandidates.filter(text => !remaining.has(text)).length;
  const coverage = { total, translated, percent: total ? Math.round(1000 * translated / total) / 10 : null };
  const unmatched = (pack.uiRules ?? []).filter(rule => rule.regex
    ? !new RegExp(rule.original, rule.flags ?? "g").test(original) : !original.includes(rule.original))
    .map(rule => rule.original);
  const excluded = before.excluded.find(item => item.text === explain);
  const explanation = explain && {
    text: explain,
    reason: excluded?.reason ?? (remaining.has(explain) ? "显示位置仍有英文" :
      before.displayCandidates.includes(explain) ? "翻译后已消失" :
      before.candidates.includes(explain) && !residuals.candidates.includes(explain) ? "候选在翻译后已消失" :
      before.candidates.includes(explain) ? "候选缺少明确显示位置" :
      original.includes(explain) ? "未通过候选筛选或属于代码位置" : "源码未发现原文"),
    mapping: Object.hasOwn(pack.ui, explain) ? pack.ui[explain] : undefined,
    rules: pack.uiRules?.filter(rule => rule.original.includes(explain)).map(rule => rule.original)
  };
  let comparison;
  const defaultBaseline = path.join(reportRoot(), "residual-baseline.json");
  if (!baselinePath && await pathExists(defaultBaseline)) baselinePath = defaultBaseline;
  if ([output, updateBaseline ? baselinePath ?? defaultBaseline : undefined].some(destination =>
    destination && [file, catalog, defaultTranslationPath()].some(source => source && path.resolve(source) === path.resolve(destination)))) {
    throw new Error("报告输出不能覆盖输入文件或翻译词库。");
  }
  if (baselinePath) {
    const baseline = await readJson<{ candidates?: unknown; targetVersion?: string } | null>(baselinePath);
    if (!baseline || !Array.isArray(baseline.candidates) || baseline.candidates.some(text => typeof text !== "string")) {
      throw new Error("基线文件必须是 check:residual --json 生成的报告，且包含 candidates 数组。");
    }
    const previous = new Set<string>(baseline.candidates);
    const current = new Set(residuals.candidates);
    const oldMisses = "unmatched" in baseline && Array.isArray(baseline.unmatched) ? new Set(baseline.unmatched) : undefined;
    comparison = {
      baselineVersion: baseline.targetVersion,
      newlyUnmatched: oldMisses ? unmatched.filter(text => !oldMisses.has(text)) : undefined,
      added: residuals.candidates.filter(text => !previous.has(text)),
      removed: [...previous].filter(text => !current.has(text)).sort()
    };
  }
  const result = {
    targetPath: target.path,
    targetVersion: target.version,
    catalogVersion: pack.testedExtensionVersion,
    previewReplacements: preview.count,
    coverage, unmatched, explanation,
    ...residuals,
    ...(comparison ? { comparison } : {})
  };
  if (output) await writeJson(output, result);
  if (updateBaseline) await writeJson(baselinePath ?? defaultBaseline, result);
  if (json) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    console.log(`显示候选覆盖率 ${coverage.percent ?? "无样本"}${total ? "%" : ""}（${translated}/${total}），原文未命中规则 ${unmatched.length} 条`);
    if (explanation) {
      console.log(JSON.stringify(explanation, null, 2));
      return;
    }
    console.log(`Claude Code ${result.targetVersion ?? "本地文件"}（翻译表基准 ${result.catalogVersion}）`);
    console.log(`预览替换 ${result.previewReplacements} 处，发现 ${result.candidates.length} 条英文候选，排除 ${result.excluded.length} 条。`);
    if (comparison) {
      console.log(`与基线相比，新增 ${comparison.added.length} 条，消失 ${comparison.removed.length} 条。`);
    }
    const selected = new Set(comparison?.added ?? result.candidates);
    const displayed = result.displayCandidates.filter(text => selected.delete(text));
    for (const text of displayed) console.log(`- [显示位置] ${JSON.stringify(text)}`);
    for (const text of selected) console.log(`- ${JSON.stringify(text)}`);
  }
}

if (require.main === module) {
  main(process.argv.slice(2)).catch(error => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}

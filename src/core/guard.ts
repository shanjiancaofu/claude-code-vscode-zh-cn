import { parse, Node } from "acorn";

type Tree = Node & Record<string, unknown>;
// Only the two known label classifiers may change. Retain the English alternatives and capture.
const dangerPatterns = new Map([
  [String.raw`/^(Delete|Remove|Uninstall)\b/`, String.raw`/^(?:(Delete|Remove|Uninstall)\b|删除|移除|(?:为所有人)?卸载)/`],
  [String.raw`/^(Clear|Confirm|Delete|Remove|Uninstall)\b/`, String.raw`/^(?:(Clear|Confirm|Delete|Remove|Uninstall)\b|清除|清空|确认|删除|移除|(?:为所有人)?卸载)/`]
]);

function selectorLabels(source: string): Set<string> {
  const labels = new Set<string>();
  for (const match of source.matchAll(/\[aria-label\s*=\s*\\?(['"])([^'"\\\]]+)\\?\1\]/gi)) labels.add(match[2]);
  return labels;
}
const protocol = new Set(["type", "command", "method", "id", "event", "action", "kind", "role", "name", "key", "mode", "status", "code", "value", "model", "level", "language", "className"]);
const logicCalls = new Set(["startsWith", "endsWith", "includes", "indexOf", "lastIndexOf", "split", "match", "search", "replace", "replaceAll", "test", "has", "get", "set", "require", "import", "sendRequest", "postMessage", "executeCommand", "registerCommand", "RegExp"]);

function isProtected(parent: Tree, field: string): boolean {
  switch (parent.type) {
    case "BinaryExpression": return parent.operator !== "+";
    case "SwitchStatement": return field === "discriminant";
    case "WhileStatement": case "DoWhileStatement": case "ForStatement": return field === "test";
    case "VariableDeclarator": {
      const name = String((parent.id as Tree).name ?? "");
      return field === "init" && (/^[A-Z][A-Z0-9_]+$/.test(name) || protocol.has(name));
    }
    case "AssignmentExpression": {
      const left = parent.left as Tree;
      const property = left.type === "MemberExpression" ? left.property as Tree : left;
      return field === "right" && protocol.has(String(property.name ?? property.value));
    }
    case "SwitchCase": case "ConditionalExpression": case "IfStatement": return field === "test";
    case "Property": case "PropertyDefinition": case "MethodDefinition": {
      const key = parent.key as Tree;
      return field === "key" || protocol.has(String(key.name ?? key.value));
    }
    case "MemberExpression": return field === "property";
    case "ImportExpression": case "ImportDeclaration": case "ExportNamedDeclaration":
    case "ExportAllDeclaration": case "TaggedTemplateExpression": return true;
    case "ExpressionStatement": return Boolean(parent.directive);
    case "NewExpression": case "CallExpression": {
      const callee = parent.callee as Tree;
      const name = callee.type === "MemberExpression" ? callee.property as Tree : callee;
      return field === "arguments" && logicCalls.has(String(name.name ?? name.value));
    }
    default: return false;
  }
}

function tree(source: string, file: string): Node {
  return parse(source, { ecmaVersion: "latest", sourceType: file === "extension.js" ? "commonjs" : "module" });
}

// Project only matched display literals onto the original code. A changed expression
// (including reordered template arguments) invalidates the whole enclosing literal.
export function guardScript(file: string, source: string, candidate: string, repair = false): string {
  if (source === candidate) return source;
  const labels = selectorLabels(source);
  const edits: Array<{ start: number; end: number; text: string }> = [];
  function compare(a: unknown, b: unknown, locked: boolean): boolean {
    if (a === b) return true;
    if (Array.isArray(a) && Array.isArray(b)) {
      if (a.length !== b.length) return false;
      let matched = true;
      for (let i = 0; i < a.length; i++) {
        if (!compare(a[i], b[i], locked)) matched = false;
      }
      return matched;
    }
    const left = a as Tree;
    const right = b as Tree;
    if (!left?.type || left.type !== right?.type) return false;
    if (file === "webview/index.js" && left.type === "Literal" && left.regex) {
      const expected = dangerPatterns.get(String(left.raw));
      if (expected && right.regex && (right.raw === left.raw || right.raw === expected)) {
        if (repair) edits.push({ start: left.start, end: left.end, text: expected });
        else if (right.raw !== expected) throw new Error("危险操作按钮缺少中文匹配保护");
        return true;
      }
    }
    if ((left.type === "Literal" && typeof left.value === "string" && typeof right.value === "string")
        || (left.type === "TemplateElement" && left.tail === right.tail)) {
      const text = candidate.slice(right.start, right.end);
      const value = left.type === "TemplateElement" ? (left.value as { cooked: string }).cooked : left.value;
      if (typeof value === "string" && (labels.has(value) || value.includes("[aria-label"))) locked = true;
      if (text !== source.slice(left.start, left.end)) {
        if (locked && !repair) throw new Error(`${file} 逻辑字符串发生变化，偏移 ${left.start}`);
        if (!locked) edits.push({ start: left.start, end: left.end, text });
      }
      return true;
    }
    const checkpoint = edits.length;
    let matched = true;
    for (const key of Object.keys(left)) {
      if (key === "start" || key === "end" || key === "regex" || key === "directive") continue;
      if (key === "value" && left.regex && right.regex) continue;
      if (!compare(left[key], right[key], locked || isProtected(left, key))) matched = false;
    }
    if (!matched) {
      if (!repair) throw new Error(`${file} AST 结构发生变化，偏移 ${left.start}`);
      if (left.type === "TemplateLiteral" || left.type === "Literal" || left.type === "CallExpression" ||
          left.type === "Property" || left.type === "BinaryExpression") {
        edits.length = checkpoint;
        return true;
      }
    }
    return matched;
  }
  const originalTree = tree(source, file);
  const matched = compare(originalTree, tree(candidate, file), false);
  if (!matched && !repair) throw new Error(`${file} AST 结构发生变化`);
  if (!repair) return candidate;
  if (!edits.length) return source;
  const parts: string[] = [];
  let end = 0;
  for (const edit of edits.sort((a, b) => a.start - b.start)) {
    if (edit.start < end) throw new Error(`${file} 存在重叠的保护范围`);
    parts.push(source.slice(end, edit.start), edit.text);
    end = edit.end;
  }
  return parts.join("") + source.slice(end);
}

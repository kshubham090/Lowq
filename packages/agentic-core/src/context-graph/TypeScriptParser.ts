import ts from "typescript";
import type { ParsedFile, ParsedSymbol, SourceParser } from "./Indexer.js";

/**
 * TypeScriptParser — extracts functions, classes, and call relations from TS/JS/TSX/JSX
 * using the TypeScript compiler API. More accurate than tree-sitter for the primary
 * language (real AST, handles arrow-fn consts, methods). Other languages plug in behind the
 * SourceParser interface via tree-sitter later.
 */
export class TypeScriptParser implements SourceParser {
  async parse(path: string, source: string): Promise<ParsedFile> {
    const sf = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true, scriptKind(path));

    const symbols: ParsedSymbol[] = [];
    const symbolNames = new Set<string>();

    // Pass 1 — declarations.
    const collect = (node: ts.Node): void => {
      const sym = symbolOf(node);
      if (sym) {
        const start = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
        const end = sf.getLineAndCharacterOfPosition(node.getEnd()).line + 1;
        symbols.push({
          kind: sym.kind,
          name: sym.name,
          startLine: start,
          endLine: end,
          text: node.getText(sf).slice(0, 2000),
        });
        symbolNames.add(sym.name);
      }
      ts.forEachChild(node, collect);
    };
    collect(sf);

    // Pass 2 — calls between known symbols (tracks the enclosing declaration).
    const relations: ParsedFile["relations"] = [];
    const enclosing: string[] = [];
    const walk = (node: ts.Node): void => {
      const sym = symbolOf(node);
      if (sym) enclosing.push(sym.name);

      if (ts.isCallExpression(node)) {
        const callee = calleeName(node.expression);
        const from = enclosing[enclosing.length - 1];
        if (callee && from && callee !== from && symbolNames.has(callee)) {
          relations.push({ from, to: callee, type: "calls" });
        }
      }

      ts.forEachChild(node, walk);
      if (sym) enclosing.pop();
    };
    walk(sf);

    return { path, symbols, relations };
  }
}

function symbolOf(node: ts.Node): { kind: ParsedSymbol["kind"]; name: string } | undefined {
  if (ts.isFunctionDeclaration(node) && node.name) {
    return { kind: "function", name: node.name.text };
  }
  if (ts.isClassDeclaration(node) && node.name) {
    return { kind: "class", name: node.name.text };
  }
  if (ts.isMethodDeclaration(node) && ts.isIdentifier(node.name)) {
    return { kind: "function", name: node.name.text };
  }
  // `const foo = () => {}` / `const foo = function () {}`
  if (
    ts.isVariableDeclaration(node) &&
    node.initializer &&
    (ts.isArrowFunction(node.initializer) || ts.isFunctionExpression(node.initializer)) &&
    ts.isIdentifier(node.name)
  ) {
    return { kind: "function", name: node.name.text };
  }
  return undefined;
}

/** Name of a call's callee: `foo()` → foo, `obj.bar()` → bar. */
function calleeName(expr: ts.Expression): string | undefined {
  if (ts.isIdentifier(expr)) return expr.text;
  if (ts.isPropertyAccessExpression(expr)) return expr.name.text;
  return undefined;
}

function scriptKind(path: string): ts.ScriptKind {
  if (path.endsWith(".tsx")) return ts.ScriptKind.TSX;
  if (path.endsWith(".jsx")) return ts.ScriptKind.JSX;
  if (path.endsWith(".js") || path.endsWith(".mjs") || path.endsWith(".cjs")) return ts.ScriptKind.JS;
  return ts.ScriptKind.TS;
}

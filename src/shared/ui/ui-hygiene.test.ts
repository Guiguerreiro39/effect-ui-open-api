import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { describe, expect, it } from "@effect/vitest";
import ts from "typescript";

const ROOT = resolve(process.cwd());
const SRC_DIR = join(ROOT, "src");

const NAV_KEYS = new Set<string>(["ArrowLeft", "ArrowRight", "Home", "End"]);
const KEY_EVENT_NAMES = new Set<string>(["keydown", "keyup", "keypress"]);
const EQUALITY_OPERATORS = new Set<ts.SyntaxKind>([
  ts.SyntaxKind.EqualsEqualsEqualsToken,
  ts.SyntaxKind.ExclamationEqualsEqualsToken,
  ts.SyntaxKind.EqualsEqualsToken,
  ts.SyntaxKind.ExclamationEqualsToken,
]);

function walkFiles(dir: string): ReadonlyArray<string> {
  const results: Array<string> = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const stat = statSync(full);
    if (stat.isDirectory()) {
      results.push(...walkFiles(full));
    } else {
      results.push(full);
    }
  }
  return results;
}

function listAuditedSourceFiles(): ReadonlyArray<string> {
  const testDir = join(SRC_DIR, "test");
  const generatedDir = join(SRC_DIR, "shared", "api", "generated");
  return walkFiles(SRC_DIR).filter((file) => {
    if (!file.endsWith(".ts")) return false;
    if (file.endsWith(".test.ts") || file.endsWith(".cases.ts")) return false;
    if (file.startsWith(`${testDir}/`) || file === testDir) return false;
    if (file.startsWith(`${generatedDir}/`) || file === generatedDir) return false;
    return true;
  });
}

function unwrapExpr(expr: ts.Expression): ts.Expression {
  let current = expr;
  while (true) {
    if (
      ts.isParenthesizedExpression(current) ||
      ts.isAsExpression(current) ||
      ts.isNonNullExpression(current) ||
      ts.isSatisfiesExpression(current) ||
      ts.isTypeAssertionExpression(current)
    ) {
      current = current.expression;
      continue;
    }
    return current;
  }
}

function getStringLiteralText(expr: ts.Expression): string | undefined {
  const unwrapped = unwrapExpr(expr);
  if (ts.isStringLiteral(unwrapped) || ts.isNoSubstitutionTemplateLiteral(unwrapped)) {
    return unwrapped.text;
  }
  return undefined;
}

function getNavKeyLiteral(expr: ts.Expression): string | undefined {
  const text = getStringLiteralText(expr);
  return text !== undefined && NAV_KEYS.has(text) ? text : undefined;
}

function arrayLiteralHasNavKey(expr: ts.Expression): ReadonlyArray<string> {
  const unwrapped = unwrapExpr(expr);
  if (!ts.isArrayLiteralExpression(unwrapped)) return [];
  const matched: Array<string> = [];
  for (const el of unwrapped.elements) {
    if (ts.isExpression(el)) {
      const key = getNavKeyLiteral(el);
      if (key !== undefined) matched.push(key);
    }
  }
  return matched;
}

function newSetHasNavKey(expr: ts.Expression): ReadonlyArray<string> {
  const unwrapped = unwrapExpr(expr);
  if (!ts.isNewExpression(unwrapped)) return [];
  if (!ts.isIdentifier(unwrapped.expression) || unwrapped.expression.text !== "Set") return [];
  const firstArg = unwrapped.arguments?.[0];
  if (!firstArg) return [];
  return arrayLiteralHasNavKey(firstArg);
}

function getPropertyNameText(name: ts.PropertyName): string | undefined {
  if (ts.isIdentifier(name) || ts.isStringLiteral(name) || ts.isNumericLiteral(name)) {
    return name.text;
  }
  if (ts.isComputedPropertyName(name)) {
    return getStringLiteralText(name.expression);
  }
  return undefined;
}

function isKeyEventHandlerFunction(fn: ts.FunctionLikeDeclaration): boolean {
  const parent = fn.parent;
  if (ts.isCallExpression(parent)) {
    const callee = unwrapExpr(parent.expression);
    const firstArg = parent.arguments[0];
    const firstArgText = firstArg ? getStringLiteralText(firstArg)?.toLowerCase() : undefined;
    if (ts.isPropertyAccessExpression(callee)) {
      const method = callee.name.text;
      if (
        (method === "addEventListener" || method === "on" || method === "once") &&
        firstArgText !== undefined &&
        KEY_EVENT_NAMES.has(firstArgText)
      ) {
        return true;
      }
      if (/^onkey(down|up|press)$/i.test(method)) {
        return true;
      }
    } else if (ts.isIdentifier(callee)) {
      if (
        callee.text === "addEventListener" &&
        firstArgText !== undefined &&
        KEY_EVENT_NAMES.has(firstArgText)
      ) {
        return true;
      }
    }
  }
  if (ts.isPropertyAssignment(parent)) {
    const propName = getPropertyNameText(parent.name);
    if (propName !== undefined && /^onkey(down|up|press)$/i.test(propName)) {
      return true;
    }
  }
  if (
    ts.isBinaryExpression(parent) &&
    parent.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
    parent.right === fn
  ) {
    const left = unwrapExpr(parent.left);
    if (ts.isPropertyAccessExpression(left) && /^onkey(down|up|press)$/i.test(left.name.text)) {
      return true;
    }
  }
  return false;
}

function isHasNavigationModifierCall(node: ts.Node): boolean {
  if (!ts.isCallExpression(node)) return false;
  const callee = unwrapExpr(node.expression);
  if (ts.isIdentifier(callee)) {
    return callee.text === "hasNavigationModifier";
  }
  if (ts.isPropertyAccessExpression(callee)) {
    return callee.name.text === "hasNavigationModifier";
  }
  return false;
}

function isFunctionLike(node: ts.Node): node is ts.FunctionLikeDeclaration {
  return (
    ts.isArrowFunction(node) ||
    ts.isFunctionExpression(node) ||
    ts.isFunctionDeclaration(node) ||
    ts.isMethodDeclaration(node)
  );
}

function functionHasNavigationModifierGuard(fn: ts.FunctionLikeDeclaration | undefined): boolean {
  if (!fn?.body) return false;
  let found = false;
  const visit = (node: ts.Node): void => {
    if (found) return;
    if (node !== fn.body && isFunctionLike(node)) return;
    if (isHasNavigationModifierCall(node)) {
      found = true;
      return;
    }
    ts.forEachChild(node, visit);
  };
  visit(fn.body);
  return found;
}

interface BindingScope {
  readonly destructuredKeys: Set<string>;
  readonly navKeyArrays: Map<string, ReadonlyArray<string>>;
  readonly navKeySets: Map<string, ReadonlyArray<string>>;
  readonly inKeyHandler: boolean;
}

function createScope(inKeyHandler: boolean): BindingScope {
  return {
    destructuredKeys: new Set<string>(),
    navKeyArrays: new Map<string, ReadonlyArray<string>>(),
    navKeySets: new Map<string, ReadonlyArray<string>>(),
    inKeyHandler,
  };
}

function collectDestructuredKeyNames(pattern: ts.ObjectBindingPattern, target: Set<string>): void {
  for (const el of pattern.elements) {
    const sourceKey = el.propertyName
      ? getPropertyNameText(el.propertyName)
      : ts.isIdentifier(el.name)
        ? el.name.text
        : undefined;
    if (sourceKey === "key" && ts.isIdentifier(el.name)) {
      target.add(el.name.text);
    }
  }
}

function findUnguardedNavigationKeyHandlers(
  source: string,
  fileLabel: string,
): ReadonlyArray<string> {
  const sourceFile = ts.createSourceFile(
    fileLabel,
    source,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TS,
  );
  const violations: Array<string> = [];
  const scopes: Array<BindingScope> = [createScope(false)];
  const guardCache = new WeakMap<ts.FunctionLikeDeclaration, boolean>();

  const currentScope = (): BindingScope => scopes[scopes.length - 1] as BindingScope;
  const isInKeyHandler = (): boolean => scopes.some((scope) => scope.inKeyHandler);

  const isBoundDestructuredKey = (name: string): boolean => {
    for (let i = scopes.length - 1; i >= 0; i -= 1) {
      if (scopes[i]?.destructuredKeys.has(name)) return true;
    }
    return false;
  };

  const lookupNavKeyArray = (name: string): ReadonlyArray<string> | undefined => {
    for (let i = scopes.length - 1; i >= 0; i -= 1) {
      const hit = scopes[i]?.navKeyArrays.get(name);
      if (hit !== undefined) return hit;
    }
    return undefined;
  };

  const lookupNavKeySet = (name: string): ReadonlyArray<string> | undefined => {
    for (let i = scopes.length - 1; i >= 0; i -= 1) {
      const hit = scopes[i]?.navKeySets.get(name);
      if (hit !== undefined) return hit;
    }
    return undefined;
  };

  const isKeyExpression = (expr: ts.Expression): boolean => {
    const unwrapped = unwrapExpr(expr);
    if (ts.isPropertyAccessExpression(unwrapped) && unwrapped.name.text === "key") {
      return true;
    }
    if (
      ts.isElementAccessExpression(unwrapped) &&
      getStringLiteralText(unwrapped.argumentExpression) === "key"
    ) {
      return true;
    }
    if (ts.isIdentifier(unwrapped)) {
      if (isBoundDestructuredKey(unwrapped.text)) {
        return true;
      }
      if (unwrapped.text === "key" && isInKeyHandler()) {
        return true;
      }
    }
    return false;
  };

  const hasGuard = (fn: ts.FunctionLikeDeclaration | undefined): boolean => {
    if (!fn) return false;
    const cached = guardCache.get(fn);
    if (cached !== undefined) return cached;
    const result = functionHasNavigationModifierGuard(fn);
    guardCache.set(fn, result);
    return result;
  };

  const reportIfUnguarded = (
    node: ts.Node,
    enclosingFn: ts.FunctionLikeDeclaration | undefined,
    detail: string,
  ): void => {
    if (hasGuard(enclosingFn)) return;
    const { line } = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile));
    violations.push(`${fileLabel}:${line + 1}: unguarded navigation key check (${detail})`);
  };

  const registerVariableDeclaration = (decl: ts.VariableDeclaration): void => {
    const scope = currentScope();
    if (ts.isObjectBindingPattern(decl.name)) {
      collectDestructuredKeyNames(decl.name, scope.destructuredKeys);
      return;
    }
    if (!ts.isIdentifier(decl.name) || !decl.initializer) return;
    const arrKeys = arrayLiteralHasNavKey(decl.initializer);
    if (arrKeys.length > 0) {
      scope.navKeyArrays.set(decl.name.text, arrKeys);
    }
    const setKeys = newSetHasNavKey(decl.initializer);
    if (setKeys.length > 0) {
      scope.navKeySets.set(decl.name.text, setKeys);
    }
  };

  const registerBlockDeclarations = (statements: ts.NodeArray<ts.Statement>): void => {
    for (const stmt of statements) {
      if (ts.isVariableStatement(stmt)) {
        for (const decl of stmt.declarationList.declarations) {
          registerVariableDeclaration(decl);
        }
      }
    }
  };

  registerBlockDeclarations(sourceFile.statements);

  const visit = (node: ts.Node, enclosingFn: ts.FunctionLikeDeclaration | undefined): void => {
    if (isFunctionLike(node)) {
      const fnScope = createScope(isKeyEventHandlerFunction(node));
      scopes.push(fnScope);
      for (const param of node.parameters) {
        if (ts.isObjectBindingPattern(param.name)) {
          const isKeyboardParam =
            fnScope.inKeyHandler ||
            (param.type?.getText(sourceFile).includes("KeyboardEvent") ?? false);
          if (isKeyboardParam) {
            collectDestructuredKeyNames(param.name, fnScope.destructuredKeys);
          }
        }
      }
      if (node.body) {
        if (ts.isBlock(node.body)) {
          registerBlockDeclarations(node.body.statements);
        }
        visit(node.body, node);
      }
      scopes.pop();
      return;
    }

    if (ts.isBlock(node) && enclosingFn?.body !== node) {
      scopes.push(createScope(false));
      registerBlockDeclarations(node.statements);
      ts.forEachChild(node, (child) => visit(child, enclosingFn));
      scopes.pop();
      return;
    }

    if (ts.isVariableDeclaration(node)) {
      registerVariableDeclaration(node);
    }

    // 1. Equality/inequality check between <keyExpr> and a NAV_KEYS string literal
    if (ts.isBinaryExpression(node) && EQUALITY_OPERATORS.has(node.operatorToken.kind)) {
      const leftNavKey = getNavKeyLiteral(node.left);
      const rightNavKey = getNavKeyLiteral(node.right);
      if (rightNavKey !== undefined && isKeyExpression(node.left)) {
        reportIfUnguarded(node, enclosingFn, rightNavKey);
      } else if (leftNavKey !== undefined && isKeyExpression(node.right)) {
        reportIfUnguarded(node, enclosingFn, leftNavKey);
      }
    }

    // 2. switch (<keyExpr>) with case literals in NAV_KEYS
    if (ts.isSwitchStatement(node) && isKeyExpression(node.expression)) {
      for (const clause of node.caseBlock.clauses) {
        if (ts.isCaseClause(clause)) {
          const navKey = getNavKeyLiteral(clause.expression);
          if (navKey !== undefined) {
            reportIfUnguarded(clause, enclosingFn, navKey);
          }
        }
      }
    }

    // 3. [...].includes(<keyExpr>) or new Set([...]).has(<keyExpr>)
    if (ts.isCallExpression(node)) {
      const callee = unwrapExpr(node.expression);
      const firstArg = node.arguments[0];
      if (
        ts.isPropertyAccessExpression(callee) &&
        firstArg !== undefined &&
        isKeyExpression(firstArg)
      ) {
        const target = unwrapExpr(callee.expression);
        if (callee.name.text === "includes") {
          const matchedKeys = ts.isIdentifier(target)
            ? (lookupNavKeyArray(target.text) ?? [])
            : arrayLiteralHasNavKey(target);
          if (matchedKeys.length > 0) {
            reportIfUnguarded(node, enclosingFn, matchedKeys.join(", "));
          }
        } else if (callee.name.text === "has") {
          const matchedKeys = ts.isIdentifier(target)
            ? (lookupNavKeySet(target.text) ?? [])
            : newSetHasNavKey(target);
          if (matchedKeys.length > 0) {
            reportIfUnguarded(node, enclosingFn, matchedKeys.join(", "));
          }
        }
      }
    }

    ts.forEachChild(node, (child) => visit(child, enclosingFn));
  };

  visit(sourceFile, undefined);
  return violations;
}

describe("UI keyboard navigation hygiene", () => {
  it("flags unguarded ArrowLeft/ArrowRight/Home/End key comparisons, switch cases, includes/has checks, destructured keys, and comment-only guards", () => {
    expect(
      findUnguardedNavigationKeyHandlers(
        `
        element.addEventListener("keydown", (event) => {
          if (event.key === "ArrowLeft") {
            event.preventDefault();
          }
        });
        `,
        "fixture-eq.ts",
      ),
    ).toHaveLength(1);

    expect(
      findUnguardedNavigationKeyHandlers(
        `
        function onKey(e: KeyboardEvent) {
          switch (e.key) {
            case "Home":
              return true;
            default:
              return false;
          }
        }
        `,
        "fixture-switch.ts",
      ),
    ).toHaveLength(1);

    expect(
      findUnguardedNavigationKeyHandlers(
        `
        const onKey = (event: KeyboardEvent) => {
          if (["ArrowRight", "End"].includes(event.key)) {
            event.preventDefault();
          }
        };
        `,
        "fixture-includes.ts",
      ),
    ).toHaveLength(1);

    expect(
      findUnguardedNavigationKeyHandlers(
        `
        const NAV = new Set(["ArrowLeft", "ArrowRight"]);
        const onKey = (event: KeyboardEvent) => {
          if (NAV.has(event.key)) {
            event.preventDefault();
          }
        };
        `,
        "fixture-set-has.ts",
      ),
    ).toHaveLength(1);

    expect(
      findUnguardedNavigationKeyHandlers(
        `
        h.div.on("keydown", (event) => {
          const { key } = event;
          if (key === "End") {
            event.preventDefault();
          }
        });
        `,
        "fixture-destructured.ts",
      ),
    ).toHaveLength(1);

    expect(
      findUnguardedNavigationKeyHandlers(
        `
        const onKey = (event: KeyboardEvent) => {
          // hasNavigationModifier(event)
          if (event.key === "ArrowRight") {
            return;
          }
        };
        `,
        "fixture-comment-only.ts",
      ),
    ).toHaveLength(1);

    // String literals mentioning hasNavigationModifier must not count as a real call.
    expect(
      findUnguardedNavigationKeyHandlers(
        `
        const onKey = (event: KeyboardEvent) => {
          const hint = "hasNavigationModifier(event)";
          if (hint && event.key === "ArrowLeft") {
            return;
          }
        };
        `,
        "fixture-string-only.ts",
      ),
    ).toHaveLength(1);

    // A guarded handler in the same file must NOT mask an unguarded sibling handler.
    const mixedViolations = findUnguardedNavigationKeyHandlers(
      `
      const guarded = (event: KeyboardEvent) => {
        if (hasNavigationModifier(event)) return;
        if (event.key === "ArrowLeft") return;
      };
      const unguarded = (event: KeyboardEvent) => {
        if (event.key === "ArrowRight") return;
      };
      `,
      "fixture-mixed.ts",
    );
    expect(mixedViolations).toHaveLength(1);
    expect(mixedViolations[0]).toContain("ArrowRight");

    // A nested guarded inner function must NOT mask an unguarded outer handler.
    const nestedViolations = findUnguardedNavigationKeyHandlers(
      `
      function outer(event: KeyboardEvent) {
        const inner = (e: KeyboardEvent) => hasNavigationModifier(e);
        if (inner && event.key === "Home") {
          return;
        }
      }
      `,
      "fixture-nested.ts",
    );
    expect(nestedViolations).toHaveLength(1);
    expect(nestedViolations[0]).toContain("Home");
  });

  it("allows guarded navigation key handlers and ignores non-keyboard uses of Home/End/ArrowRight", () => {
    expect(
      findUnguardedNavigationKeyHandlers(
        `
        const onKey = (event: KeyboardEvent) => {
          if (hasNavigationModifier(event)) return;
          if (event.key === "ArrowLeft" || event.key === "Home") {
            event.preventDefault();
          }
        };
        `,
        "fixture-guarded-early-return.ts",
      ),
    ).toEqual([]);

    expect(
      findUnguardedNavigationKeyHandlers(
        `
        const onKey = (event: KeyboardEvent) => {
          if (!hasNavigationModifier(event) && event.key === "ArrowRight") {
            event.preventDefault();
          }
        };
        `,
        "fixture-guarded-inline.ts",
      ),
    ).toEqual([]);

    expect(
      findUnguardedNavigationKeyHandlers(
        `
        const onKey = (event: KeyboardEvent) => {
          if (keyboard.hasNavigationModifier(event)) return;
          if (event.key === "End") {
            event.preventDefault();
          }
        };
        `,
        "fixture-guarded-member.ts",
      ),
    ).toEqual([]);

    expect(
      findUnguardedNavigationKeyHandlers(
        `
        import { ArrowRight } from "lucide";
        const navItem = { label: "Home", icon: ArrowRight };
        function renderRoute(route: { _tag: string }) {
          if (route._tag === "Home") return navItem;
          switch (route._tag) {
            case "Home":
              return navItem;
            default:
              return null;
          }
        }
        `,
        "fixture-non-keyboard.ts",
      ),
    ).toEqual([]);
  });

  it("enforces hasNavigationModifier guards across all non-test src/**/*.ts files", () => {
    const files = listAuditedSourceFiles();
    expect(files.length).toBeGreaterThan(20);

    const violations: Array<string> = [];
    for (const file of files) {
      const content = readFileSync(file, "utf8");
      violations.push(...findUnguardedNavigationKeyHandlers(content, relative(ROOT, file)));
    }

    expect(violations).toEqual([]);
  });
});

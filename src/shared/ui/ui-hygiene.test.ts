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
  const unwrapped = ts.isExpression(node) ? unwrapExpr(node) : node;
  if (!ts.isCallExpression(unwrapped)) return false;
  if (unwrapped.arguments.length < 1) return false;
  const callee = unwrapExpr(unwrapped.expression);
  return ts.isIdentifier(callee) && callee.text === "hasNavigationModifier";
}

function isPositiveGuardTest(expr: ts.Expression): boolean {
  const unwrapped = unwrapExpr(expr);
  if (isHasNavigationModifierCall(unwrapped)) return true;
  if (
    ts.isBinaryExpression(unwrapped) &&
    unwrapped.operatorToken.kind === ts.SyntaxKind.BarBarToken
  ) {
    return isPositiveGuardTest(unwrapped.left) || isPositiveGuardTest(unwrapped.right);
  }
  return false;
}

function isNegatedGuardTest(expr: ts.Expression): boolean {
  const unwrapped = unwrapExpr(expr);
  if (
    ts.isPrefixUnaryExpression(unwrapped) &&
    unwrapped.operator === ts.SyntaxKind.ExclamationToken
  ) {
    return isHasNavigationModifierCall(unwrapped.operand);
  }
  if (
    ts.isBinaryExpression(unwrapped) &&
    unwrapped.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken
  ) {
    return isNegatedGuardTest(unwrapped.left) || isNegatedGuardTest(unwrapped.right);
  }
  return false;
}

function statementAlwaysExits(stmt: ts.Statement): boolean {
  if (
    ts.isReturnStatement(stmt) ||
    ts.isThrowStatement(stmt) ||
    ts.isContinueStatement(stmt) ||
    ts.isBreakStatement(stmt)
  ) {
    return true;
  }
  if (ts.isBlock(stmt)) {
    return stmt.statements.some(statementAlwaysExits);
  }
  if (ts.isIfStatement(stmt) && stmt.elseStatement) {
    return statementAlwaysExits(stmt.thenStatement) && statementAlwaysExits(stmt.elseStatement);
  }
  return false;
}

function isEarlyExitGuardStatement(stmt: ts.Statement): boolean {
  return (
    ts.isIfStatement(stmt) &&
    isPositiveGuardTest(stmt.expression) &&
    statementAlwaysExits(stmt.thenStatement)
  );
}

function isFunctionLike(node: ts.Node): node is ts.FunctionLikeDeclaration {
  return (
    ts.isArrowFunction(node) ||
    ts.isFunctionExpression(node) ||
    ts.isFunctionDeclaration(node) ||
    ts.isMethodDeclaration(node)
  );
}

function isGuardedByControlFlow(node: ts.Node): boolean {
  let curr: ts.Node = node;
  while (curr.parent) {
    const parent = curr.parent;

    if (
      ts.isBlock(parent) ||
      ts.isSourceFile(parent) ||
      ts.isCaseClause(parent) ||
      ts.isDefaultClause(parent)
    ) {
      for (const stmt of parent.statements) {
        if (stmt === curr) break;
        if (isEarlyExitGuardStatement(stmt)) return true;
      }
    } else if (ts.isIfStatement(parent)) {
      if (parent.thenStatement === curr && isNegatedGuardTest(parent.expression)) {
        return true;
      }
      if (parent.elseStatement === curr && isPositiveGuardTest(parent.expression)) {
        return true;
      }
    } else if (
      ts.isBinaryExpression(parent) &&
      parent.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken
    ) {
      if (parent.right === curr && isNegatedGuardTest(parent.left)) {
        return true;
      }
    } else if (ts.isConditionalExpression(parent)) {
      if (parent.whenTrue === curr && isNegatedGuardTest(parent.condition)) {
        return true;
      }
      if (parent.whenFalse === curr && isPositiveGuardTest(parent.condition)) {
        return true;
      }
    }

    // Do not leak an outer handler's guard into a nested key event listener registration.
    if (isFunctionLike(parent) && isKeyEventHandlerFunction(parent)) {
      return false;
    }

    curr = parent;
  }
  return false;
}

function isDirectKeyAccess(expr: ts.Expression): boolean {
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
  return false;
}

interface BindingScope {
  readonly keyAliases: Map<string, boolean>;
  readonly navKeyArrays: Map<string, ReadonlyArray<string>>;
  readonly navKeySets: Map<string, ReadonlyArray<string>>;
  readonly isFunction: boolean;
  readonly inKeyHandler: boolean;
}

function createScope(isFunction: boolean, inKeyHandler: boolean): BindingScope {
  return {
    keyAliases: new Map<string, boolean>(),
    navKeyArrays: new Map<string, ReadonlyArray<string>>(),
    navKeySets: new Map<string, ReadonlyArray<string>>(),
    isFunction,
    inKeyHandler,
  };
}

function collectDestructuredKeyNames(
  pattern: ts.ObjectBindingPattern,
  target: Map<string, boolean>,
): void {
  for (const el of pattern.elements) {
    const sourceKey = el.propertyName
      ? getPropertyNameText(el.propertyName)
      : ts.isIdentifier(el.name)
        ? el.name.text
        : undefined;
    if (ts.isIdentifier(el.name)) {
      target.set(el.name.text, sourceKey === "key");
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
  const scopes: Array<BindingScope> = [createScope(false, false)];

  const currentScope = (): BindingScope => scopes[scopes.length - 1] as BindingScope;
  const isInKeyHandler = (): boolean => {
    for (let i = scopes.length - 1; i >= 0; i -= 1) {
      const scope = scopes[i];
      if (scope?.isFunction) return scope.inKeyHandler;
    }
    return false;
  };

  const lookupKeyAlias = (name: string): boolean | undefined => {
    for (let i = scopes.length - 1; i >= 0; i -= 1) {
      const aliases = scopes[i]?.keyAliases;
      if (aliases?.has(name)) return aliases.get(name);
    }
    return undefined;
  };

  const lookupInScopes = (
    mapKey: "navKeyArrays" | "navKeySets",
    name: string,
  ): ReadonlyArray<string> | undefined => {
    for (let i = scopes.length - 1; i >= 0; i -= 1) {
      const map = scopes[i]?.[mapKey];
      if (map?.has(name)) return map.get(name);
    }
    return undefined;
  };

  const isKeyExpression = (expr: ts.Expression): boolean => {
    const unwrapped = unwrapExpr(expr);
    if (isDirectKeyAccess(unwrapped)) {
      return true;
    }
    if (ts.isIdentifier(unwrapped)) {
      const bound = lookupKeyAlias(unwrapped.text);
      if (bound !== undefined) {
        return bound;
      }
      if (unwrapped.text === "key" && isInKeyHandler()) {
        return true;
      }
    }
    return false;
  };

  const reportIfUnguarded = (node: ts.Node, detail: string): void => {
    if (isGuardedByControlFlow(node)) return;
    const { line } = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile));
    violations.push(`${fileLabel}:${line + 1}: unguarded navigation key check (${detail})`);
  };

  const registerVariableDeclaration = (decl: ts.VariableDeclaration): void => {
    const scope = currentScope();
    if (ts.isObjectBindingPattern(decl.name)) {
      collectDestructuredKeyNames(decl.name, scope.keyAliases);
      return;
    }
    if (!ts.isIdentifier(decl.name)) return;
    const name = decl.name.text;
    if (!decl.initializer) {
      scope.keyAliases.set(name, false);
      scope.navKeyArrays.set(name, []);
      scope.navKeySets.set(name, []);
      return;
    }

    const unwrappedInit = unwrapExpr(decl.initializer);
    const isAlias =
      isDirectKeyAccess(unwrappedInit) ||
      (ts.isIdentifier(unwrappedInit) &&
        unwrappedInit.text !== name &&
        (lookupKeyAlias(unwrappedInit.text) ?? (unwrappedInit.text === "key" && isInKeyHandler())));
    scope.keyAliases.set(name, isAlias);

    if (ts.isArrayLiteralExpression(unwrappedInit)) {
      scope.navKeyArrays.set(name, arrayLiteralHasNavKey(unwrappedInit));
      scope.navKeySets.set(name, []);
    } else if (
      ts.isNewExpression(unwrappedInit) &&
      ts.isIdentifier(unwrappedInit.expression) &&
      unwrappedInit.expression.text === "Set"
    ) {
      scope.navKeySets.set(name, newSetHasNavKey(unwrappedInit));
      scope.navKeyArrays.set(name, []);
    } else {
      scope.navKeyArrays.set(name, []);
      scope.navKeySets.set(name, []);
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
      const fnScope = createScope(true, isKeyEventHandlerFunction(node));
      scopes.push(fnScope);
      for (const param of node.parameters) {
        if (ts.isObjectBindingPattern(param.name)) {
          const isKeyboardParam =
            fnScope.inKeyHandler ||
            (param.type?.getText(sourceFile).includes("KeyboardEvent") ?? false);
          if (isKeyboardParam) {
            collectDestructuredKeyNames(param.name, fnScope.keyAliases);
          } else {
            for (const el of param.name.elements) {
              if (ts.isIdentifier(el.name)) {
                fnScope.keyAliases.set(el.name.text, false);
              }
            }
          }
        } else if (ts.isIdentifier(param.name)) {
          fnScope.keyAliases.set(param.name.text, false);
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
      scopes.push(createScope(false, false));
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
        reportIfUnguarded(node, rightNavKey);
      } else if (leftNavKey !== undefined && isKeyExpression(node.right)) {
        reportIfUnguarded(node, leftNavKey);
      }
    }

    // 2. switch (<keyExpr>) with case literals in NAV_KEYS
    if (ts.isSwitchStatement(node) && isKeyExpression(node.expression)) {
      for (const clause of node.caseBlock.clauses) {
        if (ts.isCaseClause(clause)) {
          const navKey = getNavKeyLiteral(clause.expression);
          if (navKey !== undefined) {
            reportIfUnguarded(clause, navKey);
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
            ? (lookupInScopes("navKeyArrays", target.text) ?? [])
            : arrayLiteralHasNavKey(target);
          if (matchedKeys.length > 0) {
            reportIfUnguarded(node, matchedKeys.join(", "));
          }
        } else if (callee.name.text === "has") {
          const matchedKeys = ts.isIdentifier(target)
            ? (lookupInScopes("navKeySets", target.text) ?? [])
            : newSetHasNavKey(target);
          if (matchedKeys.length > 0) {
            reportIfUnguarded(node, matchedKeys.join(", "));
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

    // Member-call other.hasNavigationModifier(event) must NOT satisfy the direct call guard.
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
    ).toHaveLength(1);

    // Zero-argument hasNavigationModifier() call must NOT satisfy the guard.
    expect(
      findUnguardedNavigationKeyHandlers(
        `
        const onKey = (event: KeyboardEvent) => {
          if (hasNavigationModifier()) return;
          if (event.key === "ArrowLeft") {
            event.preventDefault();
          }
        };
        `,
        "fixture-zero-arg-guard.ts",
      ),
    ).toHaveLength(1);

    // Guard placed AFTER the key check must NOT protect it.
    expect(
      findUnguardedNavigationKeyHandlers(
        `
        const onKey = (event: KeyboardEvent) => {
          if (event.key === "ArrowLeft") {
            event.preventDefault();
          }
          if (hasNavigationModifier(event)) return;
        };
        `,
        "fixture-post-check-guard.ts",
      ),
    ).toHaveLength(1);

    // Guard inside an unrelated sibling branch must NOT protect the key check.
    expect(
      findUnguardedNavigationKeyHandlers(
        `
        const onKey = (event: KeyboardEvent, other: boolean) => {
          if (other) {
            if (hasNavigationModifier(event)) return;
          }
          if (event.key === "ArrowRight") {
            event.preventDefault();
          }
        };
        `,
        "fixture-sibling-branch-guard.ts",
      ),
    ).toHaveLength(1);

    // Inverted && condition must NOT protect the key check.
    expect(
      findUnguardedNavigationKeyHandlers(
        `
        const onKey = (event: KeyboardEvent) => {
          if (hasNavigationModifier(event) && event.key === "ArrowLeft") {
            event.preventDefault();
          }
        };
        `,
        "fixture-inverted-and.ts",
      ),
    ).toHaveLength(1);

    // Non-destructured alias `const k = event.key` must be caught.
    expect(
      findUnguardedNavigationKeyHandlers(
        `
        element.addEventListener("keydown", (event) => {
          const k = event.key;
          if (k === "ArrowRight") {
            event.preventDefault();
          }
        });
        `,
        "fixture-key-alias.ts",
      ),
    ).toHaveLength(1);

    // Unrelated nested function inside a key handler must NOT inherit inKeyHandler for bare `key`.
    expect(
      findUnguardedNavigationKeyHandlers(
        `
        element.addEventListener("keydown", () => {
          const helper = (key: string) => {
            if (key === "ArrowLeft") return true;
            return false;
          };
          return helper("x");
        });
        `,
        "fixture-nested-non-handler.ts",
      ),
    ).toEqual([]);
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
        const onKey = (event: KeyboardEvent) =>
          !hasNavigationModifier(event) ? event.key === "ArrowLeft" : false;
        `,
        "fixture-guarded-ternary.ts",
      ),
    ).toEqual([]);

    expect(
      findUnguardedNavigationKeyHandlers(
        `
        const onKey = (event: KeyboardEvent) => {
          if (!hasNavigationModifier(event)) {
            if (event.key === "Home") {
              event.preventDefault();
            }
          }
        };
        `,
        "fixture-guarded-enclosing-if.ts",
      ),
    ).toEqual([]);

    // Nested callback inside an already-guarded handler inherits its ancestor's guard.
    expect(
      findUnguardedNavigationKeyHandlers(
        `
        const onKey = (event: KeyboardEvent, items: ReadonlyArray<string>) => {
          if (hasNavigationModifier(event)) return;
          items.forEach(() => {
            if (event.key === "ArrowLeft") {
              event.preventDefault();
            }
          });
        };
        `,
        "fixture-guarded-nested-callback.ts",
      ),
    ).toEqual([]);

    // Inner non-navigation Set shadows outer navigation Set.
    expect(
      findUnguardedNavigationKeyHandlers(
        `
        const NAV = new Set(["ArrowLeft"]);
        const onKey = (event: KeyboardEvent) => {
          const NAV = new Set(["Enter"]);
          if (NAV.has(event.key)) {
            event.preventDefault();
          }
        };
        `,
        "fixture-shadowed-set.ts",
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

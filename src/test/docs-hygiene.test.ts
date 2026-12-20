import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { extname, join, relative, resolve } from "node:path";
import { describe, expect, it } from "@effect/vitest";

const ROOT = resolve(process.cwd());

function collectLiveDocFiles(): ReadonlyArray<string> {
  const roots = ["README.md", "AGENTS.md", "CODING_STANDARDS.md", "DESIGN.md", "GLOSSARY.md"];
  const dirs = ["docs", ".agents"];
  const files: Array<string> = [];

  for (const name of roots) {
    const full = join(ROOT, name);
    if (existsSync(full)) {
      files.push(full);
    }
  }

  const walk = (dir: string): void => {
    if (!existsSync(dir)) return;
    for (const entry of readdirSync(dir)) {
      const full = join(dir, entry);
      const stat = statSync(full);
      if (stat.isDirectory()) {
        walk(full);
      } else if (extname(full) === ".md") {
        files.push(full);
      }
    }
  };

  for (const dir of dirs) {
    walk(join(ROOT, dir));
  }

  return files.sort();
}

const FENCED_CODE_BLOCK_REGEX = /```[\s\S]*?```/g;
const INLINE_BACKTICK_REGEX = /`([^`\n]+)`/g;
const DYNAMIC_OR_GLOB_REGEX = /[*<>{}\s]/;

function normalizeRouteToken(raw: string): string | undefined {
  const token = raw.trim().replace(/(?::\d+(?::\d+)?|#L\d+(?:-L\d+)?)$/, "");
  if (!token || DYNAMIC_OR_GLOB_REGEX.test(token)) {
    return undefined;
  }

  if (token === "src/routes/" || token === "src/routes") {
    return token;
  }

  if (token.startsWith("src/routes/")) {
    return token;
  }

  if (token.startsWith("#routes/")) {
    const subpath = token.slice("#routes/".length);
    if (!subpath || subpath.endsWith("/")) {
      return undefined;
    }
    return subpath.endsWith(".ts") ? `src/routes/${subpath}` : `src/routes/${subpath}.ts`;
  }

  return undefined;
}

function extractBacktickedRoutePaths(markdown: string): ReadonlyArray<string> {
  const withoutFences = markdown.replace(FENCED_CODE_BLOCK_REGEX, "");
  const results: Array<string> = [];

  for (const match of withoutFences.matchAll(INLINE_BACKTICK_REGEX)) {
    const normalized = normalizeRouteToken(match[1] ?? "");
    if (normalized !== undefined) {
      results.push(normalized);
    }
  }

  return results;
}

function findMissingRouteReferences(markdown: string, docLabel: string): ReadonlyArray<string> {
  const missing: Array<string> = [];
  for (const routePath of extractBacktickedRoutePaths(markdown)) {
    if (!existsSync(resolve(ROOT, routePath))) {
      missing.push(`${docLabel}: missing route path \`${routePath}\``);
    }
  }
  return missing;
}

describe("live documentation route-path hygiene", () => {
  it("flags missing backticked route file paths while ignoring globs and placeholders", () => {
    const synthetic = [
      "See `src/routes/home.ts`, `src/routes/login.ts:53`, `#routes/tasks`, and `src/routes/`.",
      "Globs `src/routes/**`, `#routes/*`, and templates `src/routes/<name>.ts` are ignored.",
      "Broken links `src/routes/does-not-exist.ts` and `#routes/missing-route` must fail.",
    ].join("\n");

    expect(extractBacktickedRoutePaths(synthetic)).toEqual([
      "src/routes/home.ts",
      "src/routes/login.ts",
      "src/routes/tasks.ts",
      "src/routes/",
      "src/routes/does-not-exist.ts",
      "src/routes/missing-route.ts",
    ]);

    expect(findMissingRouteReferences(synthetic, "synthetic.md")).toEqual([
      "synthetic.md: missing route path `src/routes/does-not-exist.ts`",
      "synthetic.md: missing route path `src/routes/missing-route.ts`",
    ]);
  });

  it("verifies every backticked route path in live documentation exists on disk", () => {
    const docFiles = collectLiveDocFiles();
    expect(docFiles.length).toBeGreaterThanOrEqual(5);

    const referencedPaths = new Set<string>();
    const missing: Array<string> = [];

    for (const file of docFiles) {
      const rel = relative(ROOT, file);
      const content = readFileSync(file, "utf8");
      for (const routePath of extractBacktickedRoutePaths(content)) {
        referencedPaths.add(routePath);
      }
      missing.push(...findMissingRouteReferences(content, rel));
    }

    expect(referencedPaths.size).toBeGreaterThanOrEqual(6);
    expect(missing).toEqual([]);
  });
});

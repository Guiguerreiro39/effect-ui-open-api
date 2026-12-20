import { readdirSync, readFileSync, statSync } from "node:fs";
import { basename, extname, join, relative, resolve } from "node:path";
import { describe, expect, it } from "@effect/vitest";

const ROOT = resolve(process.cwd());
const SRC_DIR = join(ROOT, "src");
const STYLES_DIR = join(SRC_DIR, "styles");
const SHARED_UI_DIR = join(SRC_DIR, "shared", "ui");
const SHOWCASE_MODEL_DIR = join(SRC_DIR, "features", "showcase", "model");

const TOP_LAYER_OVERLAY_MODULES: ReadonlyArray<string> = [
  "command.ts",
  "date-picker.ts",
  "menu.ts",
  "popover.ts",
  "select.ts",
  "toast.ts",
  "tooltip.ts",
];

/**
 * Exact 42-module `src/shared/ui/` catalog specified in `ADR-0005`:
 * 34 migrated baseline primitives + 8 Effect UI starter additions.
 */
const CANONICAL_42_UI_MODULES: ReadonlyArray<string> = [
  "accordion",
  "alert",
  "alert-dialog",
  "app-shell",
  "avatar",
  "badge",
  "button",
  "button-group",
  "can",
  "card",
  "checkbox",
  "command",
  "date-picker",
  "dialog",
  "drawer",
  "file-drop",
  "form",
  "icon",
  "input",
  "kbd",
  "label",
  "menu",
  "otp-field",
  "popover",
  "progress",
  "router-feedback",
  "select",
  "separator",
  "sheet",
  "skeleton",
  "slider",
  "spinner",
  "switch",
  "table",
  "tabs",
  "textarea",
  "theme-provider",
  "theme-switcher",
  "toast",
  "toggle",
  "toggle-group",
  "tooltip",
];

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
  return walkFiles(SRC_DIR).filter((file) => {
    const ext = extname(file);
    if (ext !== ".ts" && ext !== ".css") return false;
    if (basename(file) === "theme-hygiene.test.ts") return false;
    if (file.includes(`${join("src", "shared", "api", "generated")}`)) return false;
    return true;
  });
}

interface ContrastViolation {
  readonly theme: string;
  readonly fg: string;
  readonly bg: string;
  readonly ratio: number;
  readonly minRatio: number;
}

interface ContrastAuditResult {
  readonly checkedCount: number;
  readonly violations: ReadonlyArray<ContrastViolation>;
}

const SEMANTIC_CONTRAST_PAIRS: ReadonlyArray<readonly [fg: string, bg: string]> = [
  ["--foreground", "--background"],
  ["--on-surface", "--surface"],
  ["--on-surface", "--surface-dim"],
  ["--on-surface", "--surface-bright"],
  ["--on-surface", "--surface-container-lowest"],
  ["--on-surface", "--surface-container-low"],
  ["--on-surface", "--surface-container"],
  ["--on-surface", "--surface-container-high"],
  ["--on-surface", "--surface-container-highest"],
  ["--on-surface-variant", "--surface"],
  ["--on-surface-variant", "--surface-container-lowest"],
  ["--on-surface-variant", "--surface-container-low"],
  ["--on-surface-variant", "--surface-container"],
  ["--inverse-on-surface", "--inverse-surface"],
  ["--card-foreground", "--card"],
  ["--popover-foreground", "--popover"],
  ["--muted-foreground", "--muted"],
  ["--primary-foreground", "--primary"],
  ["--on-primary-container", "--primary-container"],
  ["--secondary-foreground", "--secondary"],
  ["--on-secondary-container", "--secondary-container"],
  ["--tertiary-foreground", "--tertiary"],
  ["--on-tertiary-container", "--tertiary-container"],
  ["--accent-foreground", "--accent"],
  ["--destructive-foreground", "--destructive"],
  ["--on-destructive-container", "--destructive-container"],
  ["--success-foreground", "--success"],
  ["--on-success-container", "--success-container"],
  ["--warning-foreground", "--warning"],
  ["--on-warning-container", "--warning-container"],
  ["--info-foreground", "--info"],
  ["--on-info-container", "--info-container"],
  ["--sidebar-foreground", "--sidebar"],
  ["--sidebar-primary-foreground", "--sidebar-primary"],
  ["--sidebar-accent-foreground", "--sidebar-accent"],
];

/**
 * Spec #32 explicitly keeps existing Theme Preset palettes out of scope for color edits.
 * These 4 light-mode solid accent pairs meet WCAG 2.1 AA large-text / UI-component contrast
 * (>= 3.0:1) rather than 4.5:1 normal text; all other pairs across all 6 blocks enforce >= 4.5:1.
 */
const AA_LARGE_ACCENT_EXCEPTIONS = new Set<string>([
  "editorial-slate (light):--tertiary-foreground/--tertiary",
  "editorial-slate (light):--warning-foreground/--warning",
  "neo-brutalist (light):--tertiary-foreground/--tertiary",
  "neo-brutalist (light):--success-foreground/--success",
]);

const THEME_CASCADES: ReadonlyArray<{
  readonly name: string;
  readonly selectors: ReadonlyArray<string>;
}> = [
  {
    name: "warm-tactile (light)",
    selectors: [':root, [data-theme="warm-tactile"]'],
  },
  {
    name: "editorial-slate (light)",
    selectors: [':root, [data-theme="warm-tactile"]', '[data-theme="editorial-slate"]'],
  },
  {
    name: "neo-brutalist (light)",
    selectors: [':root, [data-theme="warm-tactile"]', '[data-theme="neo-brutalist"]'],
  },
  {
    name: "warm-tactile (dark)",
    selectors: [':root, [data-theme="warm-tactile"]', '.dark, .dark[data-theme="warm-tactile"]'],
  },
  {
    name: "editorial-slate (dark)",
    selectors: [
      ':root, [data-theme="warm-tactile"]',
      '[data-theme="editorial-slate"]',
      '.dark, .dark[data-theme="warm-tactile"]',
      '.dark[data-theme="editorial-slate"]',
    ],
  },
  {
    name: "neo-brutalist (dark)",
    selectors: [
      ':root, [data-theme="warm-tactile"]',
      '[data-theme="neo-brutalist"]',
      '.dark, .dark[data-theme="warm-tactile"]',
      '.dark[data-theme="neo-brutalist"]',
    ],
  },
];

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

function oklchToRelativeLuminance(raw: string): number {
  const match = raw
    .trim()
    .match(/^oklch\(\s*([+-]?\d*\.?\d+)(%?)\s+([+-]?\d*\.?\d+)\s+([+-]?\d*\.?\d+)(?:deg)?\s*\)$/i);
  if (!match) {
    throw new Error(`Expected oklch(L C H) color token, got: "${raw}"`);
  }

  const rawL = Number(match[1]);
  const l = match[2] === "%" ? rawL / 100 : rawL;
  const c = Number(match[3]);
  const hDeg = Number(match[4]);
  const hRad = (hDeg * Math.PI) / 180;

  const a = c * Math.cos(hRad);
  const b = c * Math.sin(hRad);

  // Björn Ottosson OKLab -> LMS -> linear sRGB
  const l_ = l + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = l - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = l - 0.0894841775 * a - 1.291485548 * b;

  const l3 = l_ * l_ * l_;
  const m3 = m_ * m_ * m_;
  const s3 = s_ * s_ * s_;

  const rLin = clamp01(4.0767416621 * l3 - 3.3077115913 * m3 + 0.2309699292 * s3);
  const gLin = clamp01(-1.2684380046 * l3 + 2.6097574011 * m3 - 0.3413193965 * s3);
  const bLin = clamp01(-0.0041960863 * l3 - 0.7034186147 * m3 + 1.707614701 * s3);

  // WCAG 2.1 relative luminance over linear sRGB channels
  return 0.2126 * rLin + 0.7152 * gLin + 0.0722 * bLin;
}

function oklchContrastRatio(fg: string, bg: string): number {
  const y1 = oklchToRelativeLuminance(fg);
  const y2 = oklchToRelativeLuminance(bg);
  const lighter = Math.max(y1, y2);
  const darker = Math.min(y1, y2);
  return (lighter + 0.05) / (darker + 0.05);
}

function normalizeSelector(selector: string): string {
  return selector
    .replace(/\s+/g, " ")
    .replace(/\s*,\s*/g, ", ")
    .trim();
}

function parseCssCustomPropertyBlocks(
  css: string,
): ReadonlyMap<string, ReadonlyMap<string, string>> {
  const withoutComments = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const blocks = new Map<string, Map<string, string>>();
  const blockRegex = /([^{}@]+)\{([^{}]*)\}/g;

  for (const match of withoutComments.matchAll(blockRegex)) {
    const selector = normalizeSelector(match[1] ?? "");
    const body = match[2] ?? "";
    if (!selector) continue;

    const props = blocks.get(selector) ?? new Map<string, string>();
    const declRegex = /(--[a-z0-9-]+)\s*:\s*([^;]+);/gi;
    for (const decl of body.matchAll(declRegex)) {
      const name = decl[1]?.trim();
      const value = decl[2]?.trim();
      if (name && value) {
        props.set(name, value);
      }
    }
    blocks.set(selector, props);
  }

  return blocks;
}

function resolveTokenValue(
  tokenName: string,
  tokens: ReadonlyMap<string, string>,
  seen: ReadonlySet<string> = new Set(),
): string | undefined {
  if (seen.has(tokenName)) {
    throw new Error(`Circular CSS custom property reference involving ${tokenName}`);
  }
  const raw = tokens.get(tokenName);
  if (raw === undefined) return undefined;

  const varMatch = raw.match(/^var\(\s*(--[a-z0-9-]+)\s*\)$/i);
  if (!varMatch) return raw;

  const target = varMatch[1];
  if (!target) return raw;
  const nextSeen = new Set(seen);
  nextSeen.add(tokenName);
  return resolveTokenValue(target, tokens, nextSeen);
}

function auditThemeContrast(css: string): ContrastAuditResult {
  const blocks = parseCssCustomPropertyBlocks(css);
  const violations: Array<ContrastViolation> = [];
  let checkedCount = 0;

  for (const cascade of THEME_CASCADES) {
    const hasOwnSelector = blocks.has(cascade.selectors[cascade.selectors.length - 1] ?? "");
    if (!hasOwnSelector) continue;

    const merged = new Map<string, string>();
    for (const selector of cascade.selectors) {
      const block = blocks.get(selector);
      if (!block) continue;
      for (const [key, value] of block) {
        merged.set(key, value);
      }
    }

    for (const [fg, bg] of SEMANTIC_CONTRAST_PAIRS) {
      const fgValue = resolveTokenValue(fg, merged);
      const bgValue = resolveTokenValue(bg, merged);
      if (!fgValue || !bgValue) continue;

      const ratio = oklchContrastRatio(fgValue, bgValue);
      const exceptionKey = `${cascade.name}:${fg}/${bg}`;
      const minRatio = AA_LARGE_ACCENT_EXCEPTIONS.has(exceptionKey) ? 3.0 : 4.5;
      checkedCount += 1;

      if (ratio < minRatio) {
        violations.push({
          theme: cascade.name,
          fg,
          bg,
          ratio: Number(ratio.toFixed(2)),
          minRatio,
        });
      }
    }
  }

  return { checkedCount, violations };
}

const UNPREFIXED_LAYOUT_EXACT = new Set<string>([
  "static",
  "fixed",
  "absolute",
  "relative",
  "sticky",
  "block",
  "inline",
  "inline-block",
  "flex",
  "inline-flex",
  "grid",
  "inline-grid",
  "table",
  "inline-table",
  "contents",
  "flow-root",
]);

const UNPREFIXED_LAYOUT_PREFIX_REGEX =
  /^-?(?:inset|inset-x|inset-y|top|right|bottom|left|start|end|z|w|h|size|p|px|py|pt|pr|pb|pl|ps|pe|m|mx|my|mt|mr|mb|ml|ms|me|overflow|whitespace)-.+$/;

const FOCUS_NOT_SR_ONLY_REGEX = /\bfocus(?:-visible)?:not-sr-only\b/;
const QUOTED_LITERAL_REGEX =
  /"([^"\\]*(?:\\.[^"\\]*)*)"|'([^'\\]*(?:\\.[^'\\]*)*)'|`([^`\\]*(?:\\.[^`\\]*)*)`/g;
const CN_CALL_OPENER_REGEX = /\bcn\s*\(/g;

interface CnCallSpan {
  readonly start: number;
  readonly end: number;
  readonly argsText: string;
}

function extractCnCalls(source: string): ReadonlyArray<CnCallSpan> {
  const calls: Array<CnCallSpan> = [];

  for (const match of source.matchAll(CN_CALL_OPENER_REGEX)) {
    const start = match.index ?? 0;
    const argsStart = start + match[0].length;
    let depth = 1;
    let i = argsStart;
    let quote: '"' | "'" | "`" | null = null;

    while (i < source.length && depth > 0) {
      const ch = source[i];
      const next = source[i + 1];

      if (quote !== null) {
        if (ch === "\\") {
          i += 2;
          continue;
        }
        if (ch === quote) {
          quote = null;
        }
        i += 1;
        continue;
      }

      if (ch === "/" && next === "/") {
        const newline = source.indexOf("\n", i + 2);
        i = newline === -1 ? source.length : newline + 1;
        continue;
      }
      if (ch === "/" && next === "*") {
        const close = source.indexOf("*/", i + 2);
        i = close === -1 ? source.length : close + 2;
        continue;
      }
      if (ch === '"' || ch === "'" || ch === "`") {
        quote = ch;
        i += 1;
        continue;
      }
      if (ch === "(") {
        depth += 1;
      } else if (ch === ")") {
        depth -= 1;
        if (depth === 0) {
          calls.push({
            start,
            end: i + 1,
            argsText: source.slice(argsStart, i),
          });
          break;
        }
      }
      i += 1;
    }
  }

  return calls;
}

function collectUnprefixedLayoutTokens(classList: string): ReadonlyArray<string> {
  const cleaned = classList.replace(/\$\{[^}]*\}/g, " ");
  const bad: Array<string> = [];
  for (const token of cleaned.split(/\s+/)) {
    if (!token || token.includes(":")) continue;
    if (UNPREFIXED_LAYOUT_EXACT.has(token) || UNPREFIXED_LAYOUT_PREFIX_REGEX.test(token)) {
      bad.push(token);
    }
  }
  return bad;
}

function findFocusNotSrOnlyLayoutViolations(source: string): ReadonlyArray<string> {
  const violations: Array<string> = [];
  const coveredRanges: Array<readonly [start: number, end: number]> = [];

  for (const call of extractCnCalls(source)) {
    if (!FOCUS_NOT_SR_ONLY_REGEX.test(call.argsText)) continue;

    coveredRanges.push([call.start, call.end]);

    const combined = [...call.argsText.matchAll(QUOTED_LITERAL_REGEX)]
      .map((m) => m[1] ?? m[2] ?? m[3] ?? "")
      .join(" ");
    violations.push(...collectUnprefixedLayoutTokens(combined));
  }

  for (const literalMatch of source.matchAll(QUOTED_LITERAL_REGEX)) {
    const content = literalMatch[1] ?? literalMatch[2] ?? literalMatch[3] ?? "";
    if (!FOCUS_NOT_SR_ONLY_REGEX.test(content)) continue;

    const index = literalMatch.index ?? 0;
    const insideCoveredCall = coveredRanges.some(([start, end]) => index >= start && index <= end);
    if (insideCoveredCall) continue;

    violations.push(...collectUnprefixedLayoutTokens(content));
  }

  return violations;
}

describe("theme & 42-module catalog hygiene (ADR-0005, ADR-0008)", () => {
  it("pins Tailwind v4 scanning to the application source root in src/styles/index.css", () => {
    const indexCss = readFileSync(join(STYLES_DIR, "index.css"), "utf8");

    expect(indexCss).toContain('@import "tailwindcss" source("../");');
    expect(indexCss).not.toMatch(/@import\s+["']tailwindcss["']\s*;/);
  });

  it("enforces zero #hex literals and complete light/dark presets in src/styles/theme.css", () => {
    const css = readFileSync(join(STYLES_DIR, "theme.css"), "utf8");

    expect(css).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(css).toContain("accent-color: var(--primary);");
    expect(css).toContain('[data-theme="warm-tactile"]');
    expect(css).toContain('[data-theme="editorial-slate"]');
    expect(css).toContain('[data-theme="neo-brutalist"]');
    expect(css).toContain('.dark[data-theme="warm-tactile"]');
    expect(css).toContain('.dark[data-theme="editorial-slate"]');
    expect(css).toContain('.dark[data-theme="neo-brutalist"]');
    expect(css).toContain("@utility shadow-tactile");
    expect(css).toContain("@utility interactive-tactile");
    expect(css).toContain("--shadow-tactile:");

    // Verify all 3 light + 3 dark preset blocks declare --info contrast tokens
    const infoMatches = css.match(/--info:/g) ?? [];
    expect(infoMatches.length).toBeGreaterThanOrEqual(6);
  });

  it("computes WCAG AA contrast ratios from parsed OKLCH Design Token definitions across all 6 Theme Preset blocks", () => {
    // Independent WCAG 2.1 reference math anchors (non-tautological)
    expect(oklchContrastRatio("oklch(1 0 0)", "oklch(0 0 0)")).toBeCloseTo(21, 5);
    expect(oklchContrastRatio("oklch(0.5 0.1 180)", "oklch(0.5 0.1 180)")).toBeCloseTo(1, 5);
    expect(oklchContrastRatio("oklch(0.985 0.011 56.2)", "oklch(0.222 0.006 56)")).toBeGreaterThan(
      14,
    );

    // Negative synthetic fixture: low-contrast foreground/background must be flagged
    const failingCss = `
      :root, [data-theme="warm-tactile"] {
        --background: oklch(0.95 0 0);
        --foreground: oklch(0.8 0 0);
      }
    `;
    const syntheticAudit = auditThemeContrast(failingCss);
    expect(syntheticAudit.checkedCount).toBe(1);
    expect(syntheticAudit.violations.length).toBe(1);
    expect(syntheticAudit.violations[0]?.fg).toBe("--foreground");
    expect(syntheticAudit.violations[0]?.bg).toBe("--background");
    expect(syntheticAudit.violations[0]?.ratio).toBeLessThan(4.5);

    // Real stylesheet audit across all 6 preset/mode blocks
    const css = readFileSync(join(STYLES_DIR, "theme.css"), "utf8");
    const realAudit = auditThemeContrast(css);
    expect(realAudit.checkedCount).toBe(THEME_CASCADES.length * SEMANTIC_CONTRAST_PAIRS.length);
    expect(realAudit.violations).toEqual([]);
  });

  it("bans tw-animate-css and shadcn/tailwind.css imports in src/styles/**", () => {
    const styleFiles = walkFiles(STYLES_DIR).filter((file) => extname(file) === ".css");
    expect(styleFiles.length).toBeGreaterThan(0);

    for (const file of styleFiles) {
      const content = readFileSync(file, "utf8");
      expect(content).not.toContain("tw-animate-css");
      expect(content).not.toContain("shadcn/tailwind.css");
    }
  });

  it("bans arbitrary color utilities, transition-all, inline color/shadow literals, chunky-shadow, and Radix data-[state=*] selectors", () => {
    const files = listAuditedSourceFiles();

    const forbiddenPatterns: ReadonlyArray<{ readonly name: string; readonly regex: RegExp }> = [
      { name: "arbitrary hex utility", regex: /-\[#[0-9a-fA-F]{3,8}\]/ },
      { name: "arbitrary rgb utility", regex: /-\[rgba?\(/ },
      { name: "arbitrary hsl utility", regex: /-\[hsla?\(/ },
      { name: "arbitrary oklch utility", regex: /-\[oklch\(/ },
      { name: "transition-all utility", regex: /\btransition-all\b/ },
      { name: "legacy chunky-shadow", regex: /\bchunky-shadow\b/ },
      { name: "Radix data-[state=*] selector", regex: /data-\[state=/ },
      {
        name: "inline color/shadow style literal",
        regex:
          /style\(\s*\{[^}]*(?:color|background|backgroundColor|borderColor|fill|stroke|boxShadow)\s*:\s*["'](?:#|rgb|hsl|oklch)/,
      },
      {
        name: "inline style attribute color/shadow literal",
        regex:
          /style\s*[:=]\s*["'][^"']*(?:color|background|border-color|fill|stroke|box-shadow)\s*:\s*(?:#|rgb|hsl|oklch)/i,
      },
    ];

    const violations: Array<string> = [];
    for (const file of files) {
      const content = readFileSync(file, "utf8");
      for (const pattern of forbiddenPatterns) {
        if (pattern.regex.test(content)) {
          violations.push(`${relative(ROOT, file)}: matched ${pattern.name}`);
        }
      }
    }

    expect(violations).toEqual([]);
  });

  it("catches unprefixed layout utilities paired with Tailwind v4 focus:not-sr-only across src/", () => {
    // Compliant skip-link class string produces zero violations
    expect(
      findFocusNotSrOnlyLayoutViolations(
        'h.a.class("sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:px-4 focus:py-2")',
      ),
    ).toEqual([]);

    // Unprefixed layout utilities paired with focus:not-sr-only are caught
    expect(
      findFocusNotSrOnlyLayoutViolations(
        'h.a.class("sr-only focus:not-sr-only fixed top-3 left-3 z-50")',
      ),
    ).toEqual(["fixed", "top-3", "left-3", "z-50"]);
    expect(
      findFocusNotSrOnlyLayoutViolations(
        'h.a.class("sr-only focus:not-sr-only inline-flex px-4 py-2")',
      ),
    ).toEqual(["inline-flex", "px-4", "py-2"]);
    expect(
      findFocusNotSrOnlyLayoutViolations(
        'h.a.class(cn("sr-only focus:not-sr-only", "absolute top-2"))',
      ),
    ).toEqual(["absolute", "top-2"]);
    expect(
      findFocusNotSrOnlyLayoutViolations(
        'h.a.class(cn("sr-only focus:not-sr-only", isFoo() ? "fixed top-3" : "absolute"))',
      ),
    ).toEqual(["fixed", "top-3", "absolute"]);
    expect(
      findFocusNotSrOnlyLayoutViolations(
        'h.a.class(cn("sr-only focus:not-sr-only", getLabel("a(b)"), "left-2 z-50"))',
      ),
    ).toEqual(["left-2", "z-50"]);

    const files = listAuditedSourceFiles();

    let skipLinkMatches = 0;
    const violations: Array<string> = [];
    for (const file of files) {
      const content = readFileSync(file, "utf8");
      if (/focus(?:-visible)?:not-sr-only/.test(content)) {
        skipLinkMatches += 1;
      }
      const badTokens = findFocusNotSrOnlyLayoutViolations(content);
      if (badTokens.length > 0) {
        violations.push(`${relative(ROOT, file)}: unprefixed ${badTokens.join(", ")}`);
      }
    }

    expect(skipLinkMatches).toBeGreaterThanOrEqual(2);
    expect(violations).toEqual([]);
  });

  it("requires POPOVER_RESET in all 7 anchored top-layer overlay modules in src/shared/ui/", () => {
    const uiFiles = new Set(
      readdirSync(SHARED_UI_DIR).filter(
        (name) => name.endsWith(".ts") && !name.endsWith(".test.ts") && !name.endsWith(".cases.ts"),
      ),
    );

    expect(TOP_LAYER_OVERLAY_MODULES).toHaveLength(7);

    for (const overlay of TOP_LAYER_OVERLAY_MODULES) {
      expect(uiFiles.has(overlay), `${overlay} must exist in src/shared/ui/`).toBe(true);
      const content = readFileSync(join(SHARED_UI_DIR, overlay), "utf8");
      expect(content, `${overlay} must reference POPOVER_RESET`).toContain("POPOVER_RESET");
    }
  });

  it("enforces exact 42-module catalog completeness and 100% active non-test imports in src/shared/ui/", () => {
    const uiModules = readdirSync(SHARED_UI_DIR)
      .filter(
        (name) => name.endsWith(".ts") && !name.endsWith(".test.ts") && !name.endsWith(".cases.ts"),
      )
      .map((name) => name.slice(0, -3))
      .sort();

    expect(uiModules).toHaveLength(42);
    expect(uiModules).toEqual([...CANONICAL_42_UI_MODULES].sort());

    const nonTestSourceFiles = walkFiles(SRC_DIR).filter((file) => {
      if (!file.endsWith(".ts")) return false;
      if (file.endsWith(".test.ts") || file.endsWith(".cases.ts")) return false;
      if (file.startsWith(join(SRC_DIR, "test"))) return false;
      return true;
    });

    const sourceContents = nonTestSourceFiles.map((file) => ({
      file,
      content: readFileSync(file, "utf8"),
    }));

    const unused: Array<string> = [];
    for (const mod of uiModules) {
      const fullPath = join(SHARED_UI_DIR, `${mod}.ts`);
      const importedByAnother = sourceContents.some(({ file, content }) => {
        if (file === fullPath) return false;
        return (
          content.includes(`#shared/ui/${mod}"`) ||
          content.includes(`#shared/ui/${mod}'`) ||
          content.includes(`./${mod}.ts"`) ||
          content.includes(`./${mod}.ts'`)
        );
      });
      if (!importedByAnother) {
        unused.push(`src/shared/ui/${mod}.ts`);
      }
    }

    expect(unused).toEqual([]);
  });

  it("keeps src/features/showcase/model/ strictly host-agnostic (zero @effect/ui/html imports)", () => {
    const modelFiles = walkFiles(SHOWCASE_MODEL_DIR).filter(
      (file) => file.endsWith(".ts") && !file.endsWith(".test.ts"),
    );
    expect(modelFiles.length).toBeGreaterThan(0);

    for (const file of modelFiles) {
      const content = readFileSync(file, "utf8");
      expect(content).not.toContain("@effect/ui/html");
    }
  });
});

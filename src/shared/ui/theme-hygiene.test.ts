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

describe("theme & 42-module catalog hygiene (ADR-0005, ADR-0008)", () => {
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

  it("bans tw-animate-css and shadcn/tailwind.css imports in src/styles/**", () => {
    const styleFiles = walkFiles(STYLES_DIR).filter((file) => extname(file) === ".css");
    expect(styleFiles.length).toBeGreaterThan(0);

    for (const file of styleFiles) {
      const content = readFileSync(file, "utf8");
      expect(content).not.toContain("tw-animate-css");
      expect(content).not.toContain("shadcn/tailwind.css");
    }
  });

  it("bans arbitrary color utilities, inline color/shadow literals, chunky-shadow, and Radix data-[state=*] selectors", () => {
    const files = walkFiles(SRC_DIR).filter((file) => {
      const ext = extname(file);
      if (ext !== ".ts" && ext !== ".css") return false;
      if (basename(file) === "theme-hygiene.test.ts") return false;
      if (file.includes(`${join("src", "shared", "api", "generated")}`)) return false;
      return true;
    });

    const forbiddenPatterns: ReadonlyArray<{ readonly name: string; readonly regex: RegExp }> = [
      { name: "arbitrary hex utility", regex: /-\[#[0-9a-fA-F]{3,8}\]/ },
      { name: "arbitrary rgb utility", regex: /-\[rgba?\(/ },
      { name: "arbitrary hsl utility", regex: /-\[hsla?\(/ },
      { name: "arbitrary oklch utility", regex: /-\[oklch\(/ },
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

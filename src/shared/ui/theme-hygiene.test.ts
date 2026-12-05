import { readdirSync, readFileSync, statSync } from "node:fs";
import { basename, extname, join, relative, resolve } from "node:path";
import { describe, expect, it } from "@effect/vitest";

const ROOT = resolve(process.cwd());
const SRC_DIR = join(ROOT, "src");
const STYLES_DIR = join(SRC_DIR, "styles");
const SHARED_UI_DIR = join(SRC_DIR, "shared", "ui");

const TOP_LAYER_OVERLAY_MODULES = new Set([
  "menu.ts",
  "select.ts",
  "popover.ts",
  "tooltip.ts",
  "date-picker.ts",
  "command.ts",
  "toast.ts",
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

describe("theme hygiene (ADR-0008)", () => {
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

    // Verify all 3 dark preset blocks declare --info contrast overrides
    const darkInfoMatches = css.match(/--info:/g) ?? [];
    expect(darkInfoMatches.length).toBeGreaterThanOrEqual(6);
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
        regex: /style\(\s*\{[^}]*(?:color|background|boxShadow)\s*:\s*["'](?:#|rgb|hsl|oklch)/,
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

  it("requires POPOVER_RESET in every anchored top-layer overlay module in src/shared/ui/", () => {
    const uiFiles = readdirSync(SHARED_UI_DIR).filter(
      (name) => name.endsWith(".ts") && !name.endsWith(".test.ts") && !name.endsWith(".cases.ts"),
    );

    const presentOverlays = uiFiles.filter((name) => TOP_LAYER_OVERLAY_MODULES.has(name));
    expect(presentOverlays.length).toBeGreaterThan(0);

    for (const overlay of presentOverlays) {
      const content = readFileSync(join(SHARED_UI_DIR, overlay), "utf8");
      expect(content, `${overlay} must reference POPOVER_RESET`).toContain("POPOVER_RESET");
    }
  });

  it("ensures every module in src/shared/ui/ is actively imported by non-test application code", () => {
    const uiModules = readdirSync(SHARED_UI_DIR)
      .filter(
        (name) => name.endsWith(".ts") && !name.endsWith(".test.ts") && !name.endsWith(".cases.ts"),
      )
      .map((name) => name.slice(0, -3));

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
});

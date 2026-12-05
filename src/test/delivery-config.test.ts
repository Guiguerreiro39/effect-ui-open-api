import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "@effect/vitest";
import { CLIENT_ENV_KEYS } from "#shared/config/client";

const ROOT = process.cwd();

function readRepoFile(relativePath: string): string {
  return readFileSync(resolve(ROOT, relativePath), "utf8");
}

describe("Ticket #29 delivery, CI, governance, and verification contracts (ADR-0011)", () => {
  it("aligns 5-stage non-root Dockerfile with all 12 canonical ClientConfig keys (omitting VITE_DD_TRACE_SAMPLE_RATE)", () => {
    const dockerfile = readRepoFile("Dockerfile");
    const stages = [...dockerfile.matchAll(/^FROM\s+.+\s+AS\s+(\S+)$/gm)].map((m) => m[1]);
    expect(stages).toEqual(["base", "deps", "build", "prod-deps", "runtime"]);
    expect(dockerfile).toContain("FROM node:24-slim AS base");
    expect(dockerfile).toContain("FROM node:24-slim AS runtime");
    expect(dockerfile).toContain("USER node");
    expect(dockerfile).toContain('CMD ["node", "dist/server/index.js"]');
    expect(dockerfile).toContain("pnpm generate:api && pnpm build");
    expect(dockerfile).toContain(".map");
    expect(dockerfile).not.toContain("VITE_DD_TRACE_SAMPLE_RATE");

    for (const key of CLIENT_ENV_KEYS) {
      expect(dockerfile).toContain(`ARG ${key}=`);
      expect(dockerfile).toContain(`${key}=$${key}`);
    }
  });

  it("configures zero-JSX lefthook, zero-React 4-group renovate, release-please, and ruleset status checks", () => {
    const lefthook = readRepoFile("lefthook.yml");
    expect(lefthook).toContain("*.{js,ts,json,jsonc,css,html}");
    expect(lefthook).not.toContain("jsx");
    expect(lefthook).not.toContain("tsx");
    expect(lefthook).toContain("commitlint");
    expect(lefthook).toContain("scripts/check-branch-push.sh");

    const renovate = readRepoFile("renovate.json5");
    expect(renovate).not.toMatch(/react|tanstack|radix/i);
    expect(renovate).toContain('"@effect/ui"');
    expect(renovate).toContain('"@effect/ui-kit"');
    expect(renovate).toContain('"@effect/ui-devtools"');
    expect(renovate).toContain("Effect v4 ecosystem");
    expect(renovate).toContain("Vite / Vitest / Tailwind");
    expect(renovate).toContain("Observability adapters");
    expect(renovate).toContain("Lint & Git tooling");

    const releaseConfig = JSON.parse(readRepoFile("release-please-config.json")) as {
      readonly packages: { readonly ".": { readonly "package-name": string } };
    };
    const manifest = JSON.parse(readRepoFile(".release-please-manifest.json")) as {
      readonly ".": string;
    };
    expect(releaseConfig.packages["."]["package-name"]).toBe("effect-ui-open-api");
    expect(manifest["."]).toBe("0.1.0");

    const ruleset = JSON.parse(readRepoFile("docs/github-ruleset.json")) as {
      readonly rules: ReadonlyArray<{
        readonly type: string;
        readonly parameters?: {
          readonly required_status_checks?: ReadonlyArray<{ readonly context: string }>;
        };
      }>;
    };
    const statusRule = ruleset.rules.find((r) => r.type === "required_status_checks");
    const contexts = statusRule?.parameters?.required_status_checks?.map((c) => c.context) ?? [];
    expect(contexts).toEqual(["verify", "docker", "Lint PR Title (Conventional Commits)"]);
  });

  it("ships modular two-stage verify-effect-ui-open-api skill with all 5 feature flow guides", () => {
    const skillRoot = ".agents/skills/verify-effect-ui-open-api";
    const requiredFiles = [
      `${skillRoot}/SKILL.md`,
      `${skillRoot}/features/README.md`,
      `${skillRoot}/features/showcase-and-theming.md`,
      `${skillRoot}/features/auth-and-rbac.md`,
      `${skillRoot}/features/live-tasks.md`,
      `${skillRoot}/features/files-upload-and-download.md`,
      `${skillRoot}/features/observability-and-headers.md`,
    ];

    for (const file of requiredFiles) {
      expect(existsSync(resolve(ROOT, file)), `Missing ${file}`).toBe(true);
    }

    const skillMd = readRepoFile(`${skillRoot}/SKILL.md`);
    expect(skillMd).toContain("http://127.0.0.1:9999/health");
    expect(skillMd).toContain("DEVTOOLS_LOG_URL=ws://127.0.0.1:4774 pnpm dev");
    expect(skillMd).toContain("http://127.0.0.1:4774/mcp");
    expect(skillMd).toContain("Mcp-Session-Id");
    expect(skillMd).toContain("pnpm verify:replay");
    expect(skillMd).toContain("node dist/server/index.js");
    expect(skillMd).toContain(".verification/");
  });
});

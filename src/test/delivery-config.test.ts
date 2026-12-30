import { spawnSync } from "node:child_process";
import { accessSync, constants, existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "@effect/vitest";
import { CLIENT_ENV_KEYS } from "#shared/config/client";

const ROOT = process.cwd();

function readRepoFile(relativePath: string): string {
  return readFileSync(resolve(ROOT, relativePath), "utf8");
}

function readPackageScripts(): Readonly<Record<string, string>> {
  const pkg = JSON.parse(readRepoFile("package.json")) as {
    readonly scripts: Readonly<Record<string, string>>;
  };
  return pkg.scripts;
}

function readGlossary(): string {
  return readRepoFile("GLOSSARY.md");
}

function extractYamlRunBlock(yaml: string): string {
  const lines = yaml.split(/\r?\n/);
  const runHeaderIndex = lines.findIndex((line) => /^[ \t]*run:\s*\|[+-]?\s*$/.test(line));
  if (runHeaderIndex === -1) return "";

  const keyIndent = lines[runHeaderIndex]?.match(/^[ \t]*/)?.[0].length ?? 0;
  const blockLines: Array<string> = [];
  for (let i = runHeaderIndex + 1; i < lines.length; i += 1) {
    const line = lines[i] ?? "";
    if (line.trim().length > 0) {
      const lineIndent = line.match(/^[ \t]*/)?.[0].length ?? 0;
      if (lineIndent <= keyIndent) break;
    }
    blockLines.push(line);
  }

  const firstNonEmpty = blockLines.find((line) => line.trim().length > 0) ?? "";
  const bodyIndent = firstNonEmpty.match(/^[ \t]*/)?.[0] ?? "";
  return blockLines
    .map((line) => (line.startsWith(bodyIndent) ? line.slice(bodyIndent.length) : line))
    .join("\n")
    .trimEnd();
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

describe("Ticket #33 strict Biome CI, Node 24 pinning, Coding Standards, and agent docs contracts", () => {
  it("pins Node 24 via root .node-version and preserves worktree-safe prepare hook installation", () => {
    expect(existsSync(resolve(ROOT, ".node-version")), "Missing .node-version").toBe(true);
    expect(readRepoFile(".node-version").trim()).toBe("24");

    const scripts = readPackageScripts();
    expect(scripts.prepare).toContain("test -d .git || test -f .git");
    expect(scripts.prepare).toContain("lefthook install");
  });

  it("enforces --error-on-warnings across lint, lefthook, and CI while excluding CHANGELOG.md and preserving Biome Grit plugins", () => {
    const biome = JSON.parse(readRepoFile("biome.json")) as {
      readonly files: { readonly includes: ReadonlyArray<string> };
      readonly plugins: ReadonlyArray<{ readonly path: string }>;
      readonly linter: {
        readonly rules: {
          readonly nursery: { readonly useTailwindSortedClasses: string };
        };
      };
    };

    expect(biome.files.includes).toContain("!!CHANGELOG.md");
    expect(biome.linter.rules.nursery.useTailwindSortedClasses).toBe("off");
    expect(biome.plugins.map((p) => p.path)).toEqual([
      "./biome-plugins/no-import-meta-env.grit",
      "./biome-plugins/no-test-mocking.grit",
    ]);

    const scripts = readPackageScripts();
    expect(scripts.lint).toContain("biome check");
    expect(scripts.lint).toContain("--error-on-warnings");

    const lefthook = readRepoFile("lefthook.yml");
    expect(lefthook).toMatch(/biome check[^\n]*--error-on-warnings/);

    const ci = readRepoFile(".github/workflows/ci.yml");
    expect(ci).toMatch(/biome ci[^\n]*--error-on-warnings/);
  });

  it("provides a TEA/Effect UI CODING_STANDARDS.md checklist linked from AGENTS.md with offline Corepack fallback guidance", () => {
    expect(existsSync(resolve(ROOT, "CODING_STANDARDS.md")), "Missing CODING_STANDARDS.md").toBe(
      true,
    );

    const standards = readRepoFile("CODING_STANDARDS.md");
    expect(standards).toMatch(/route|param/i);
    expect(standards).toMatch(/identity transition/i);
    expect(standards).toMatch(/deferred-mutation|undo/i);
    expect(standards).toMatch(/modal.*keyboard|keyboard.*stacking/i);
    expect(standards).toMatch(/listbox.*pointer|pointer.*focus/i);
    expect(standards).toMatch(/stream.*cancellation|command.*cancellation/i);

    const agents = readRepoFile("AGENTS.md");
    expect(agents).toContain("CODING_STANDARDS.md");
    expect(agents).toMatch(/corepack/i);
    expect(agents).toMatch(/offline/i);
  });

  it("documents REST PR patching and clean Markdown spec export in issue-tracker docs and defines Coding Standards in GLOSSARY.md", () => {
    const issueTracker = readRepoFile("docs/agents/issue-tracker.md");
    expect(issueTracker).toContain("gh api -X PATCH");
    expect(issueTracker).toContain("--jq .body");

    const glossary = readGlossary();
    expect(glossary).toContain("**Coding Standards**:");
    expect(glossary).toContain("**FSD Layer**:");
  });
});

describe("Ticket #35 Vitest unit/server project split contracts", () => {
  it("defines socket-free unit and loopback server Vitest projects preserving concurrent execution and test scripts", () => {
    const scripts = readPackageScripts();

    expect(scripts.test).toBe("vitest run");
    expect(scripts["test:unit"]).toBe("vitest run --project unit");
    expect(scripts["test:server"]).toBe("vitest run --project server");
    expect(scripts["test:fuzz"]).toContain("EFFECT_UI_TEST_FLUSH=first");
    expect(scripts["test:fuzz"]).toContain("EFFECT_UI_TEST_FLUSH=last");

    const vitestConfig = readRepoFile("vitest.config.ts");
    expect(vitestConfig).toContain("projects:");
    expect(vitestConfig).toContain('name: "unit"');
    expect(vitestConfig).toContain('name: "server"');
    expect(vitestConfig).toContain("concurrent: true");
    expect(vitestConfig).toContain("src/app/server.contract.test.ts");
  });
});

describe("Ticket #36 port-free Contract Dump sync, opt-in Coolify deploy, and docs contracts", () => {
  it("exposes sync:openapi:dump in package.json backed by executable scripts/sync-openapi-dump.sh", () => {
    const scripts = readPackageScripts();
    expect(scripts["sync:openapi:dump"]).toContain("scripts/sync-openapi-dump.sh");

    const scriptPath = resolve(ROOT, "scripts/sync-openapi-dump.sh");
    expect(existsSync(scriptPath), "Missing scripts/sync-openapi-dump.sh").toBe(true);
    expect(() => accessSync(scriptPath, constants.X_OK)).not.toThrow();

    const script = readRepoFile("scripts/sync-openapi-dump.sh");
    expect(script).toContain("../hono-open-api");
    expect(script).toContain("openapi:dump");
    expect(script).toContain("generate:api");
  });

  it("provides an opt-in reusable Coolify deploy workflow chained from release.yml", () => {
    const deployPath = ".github/workflows/deploy-coolify.yml";
    expect(existsSync(resolve(ROOT, deployPath)), `Missing ${deployPath}`).toBe(true);

    const deployWorkflow = readRepoFile(deployPath);
    expect(deployWorkflow).toContain("workflow_call:");
    expect(deployWorkflow).toContain("workflow_dispatch:");
    expect(deployWorkflow).toMatch(/force:\s*\n[\s\S]*?type:\s*boolean/);
    expect(deployWorkflow).toContain("COOLIFY_WEBHOOK_URL");
    expect(deployWorkflow).toContain("COOLIFY_TOKEN");
    expect(deployWorkflow).toContain("Authorization: Bearer");
    expect(deployWorkflow).toContain("force=true");
    expect(deployWorkflow).toContain("exit 0");
    expect(deployWorkflow).toContain("exit 1");
    expect(deployWorkflow).toMatch(/200|300/);
    const runBlock = extractYamlRunBlock(deployWorkflow);
    expect(runBlock.length).toBeGreaterThan(0);
    expect(runBlock).not.toContain("${{ secrets.");

    const releaseWorkflow = readRepoFile(".github/workflows/release.yml");
    expect(releaseWorkflow).toContain("deploy-coolify:");
    expect(releaseWorkflow).toMatch(/needs:\s*\[release,\s*publish-container\]/);
    expect(releaseWorkflow).toContain("uses: ./.github/workflows/deploy-coolify.yml");
    expect(releaseWorkflow).toContain("secrets: inherit");
  });

  it("documents Coolify Compose deployment, full-stack Compose + Playwright E2E, and defines Contract Dump in GLOSSARY.md", () => {
    expect(existsSync(resolve(ROOT, "docs/deployment.md")), "Missing docs/deployment.md").toBe(
      true,
    );
    expect(existsSync(resolve(ROOT, "docs/development.md")), "Missing docs/development.md").toBe(
      true,
    );

    const deploymentDoc = readRepoFile("docs/deployment.md");
    expect(deploymentDoc).toMatch(/coolify/i);
    expect(deploymentDoc).toMatch(/docker compose|compose/i);
    expect(deploymentDoc).toContain("COOLIFY_WEBHOOK_URL");
    expect(deploymentDoc).toContain("COOLIFY_TOKEN");
    expect(deploymentDoc).toContain("deploy-coolify.yml");
    expect(deploymentDoc).toContain("force");
    expect(deploymentDoc).toContain("/health");

    const developmentDoc = readRepoFile("docs/development.md");
    expect(developmentDoc).toContain("sync:openapi:dump");
    expect(developmentDoc).toContain("API_DIR");
    expect(developmentDoc).toContain("Contract Dump");
    expect(developmentDoc).toMatch(/playwright/i);
    expect(developmentDoc).toMatch(/compose/i);

    const readme = readRepoFile("README.md");
    expect(readme).toContain("docs/deployment.md");
    expect(readme).toContain("docs/development.md");
    expect(readme).toContain("sync:openapi:dump");

    const glossary = readGlossary();
    expect(glossary).toContain("**Contract Dump**:");
    expect(glossary).toContain("**FSD Layer**:");
  });
});

describe("Ticket #37 Verification Harness, ADR amendments, and Glossary contracts", () => {
  it("wires executable verify.sh into verify-effect-ui-open-api SKILL.md", () => {
    const scriptPath = resolve(ROOT, ".agents/skills/verify-effect-ui-open-api/verify.sh");
    expect(existsSync(scriptPath), `Missing ${scriptPath}`).toBe(true);
    expect(() => accessSync(scriptPath, constants.X_OK)).not.toThrow();

    const skillMd = readRepoFile(".agents/skills/verify-effect-ui-open-api/SKILL.md");
    expect(skillMd).toContain("verify.sh");
    expect(skillMd).toContain("verify.sh launch");
    expect(skillMd).toContain("verify.sh doctor");
    expect(skillMd).toContain("verify.sh drive");
    expect(skillMd).toContain("verify.sh cleanup");
  });

  it("amends ADR-0007 and ADR-0011 in place and defines Verification Harness in GLOSSARY.md", () => {
    const adr0007 = readRepoFile(
      "docs/adr/0007-boundary-only-test-harness-and-devtools-verification.md",
    );
    expect(adr0007).toContain("test:unit");
    expect(adr0007).toContain("test:server");
    expect(adr0007).toContain("Verification Harness");
    expect(adr0007).toContain("verify.sh");

    const adr0011 = readRepoFile(
      "docs/adr/0011-static-guardrails-build-pipeline-and-runtime-verification.md",
    );
    expect(adr0011).toContain("--error-on-warnings");
    expect(adr0011).toContain("CHANGELOG.md");
    expect(adr0011).toContain(".node-version");
    expect(adr0011).toContain('source("../")');
    expect(adr0011).toContain("sync:openapi:dump");
    expect(adr0011).toContain("Contract Dump");
    expect(adr0011).toContain("deploy-coolify.yml");
    expect(adr0011).toContain("Verification Harness");
    expect(adr0011).toContain("verify.sh");

    const glossary = readGlossary();
    expect(glossary).toContain("**Verification Harness**:");
    expect(glossary).toContain("**FSD Layer**:");
  });
});

describe("Spec #39 Wave 2 Kora hardening contracts", () => {
  it("forwards git pre-push stdin to scripts/check-branch-push.sh via lefthook use_stdin", () => {
    const lefthook = readRepoFile("lefthook.yml");
    expect(lefthook).toContain("files: echo scripts/check-branch-push.sh");
    expect(lefthook).toContain("use_stdin: true");
    expect(lefthook).toContain("run: bash {files}");
  });

  it("preserves --ignore-scripts in the Dockerfile prod-deps stage", () => {
    const dockerfile = readRepoFile("Dockerfile");
    const prodDepsMatch = dockerfile.match(/FROM base AS prod-deps\n([\s\S]*?)(?:\nFROM |\s*$)/);
    expect(prodDepsMatch, "Missing prod-deps stage in Dockerfile").not.toBeNull();
    const prodDepsStage = prodDepsMatch?.[1] ?? "";
    expect(prodDepsStage).toContain("pnpm install --prod --frozen-lockfile --ignore-scripts");
  });

  it("hardens deploy-coolify.yml timeouts, drops unused tag input, documents :latest semantics, and validates secret pairing", () => {
    const deployWorkflow = readRepoFile(".github/workflows/deploy-coolify.yml");
    expect(deployWorkflow).not.toMatch(/^\s+tag:/m);
    expect(deployWorkflow).not.toContain("DEPLOY_TAG");
    expect(deployWorkflow).not.toContain("inputs.tag");
    expect(deployWorkflow).toContain("curl -sS --connect-timeout 15 --max-time 60");
    expect(deployWorkflow).toContain(":latest");

    const script = extractYamlRunBlock(deployWorkflow);
    expect(script.length).toBeGreaterThan(0);

    // Ensure the YAML block extractor stops before subsequent fields or steps.
    const syntheticExtracted = extractYamlRunBlock(
      [
        "      - name: First",
        "        run: |",
        "          echo ok",
        "",
        "          echo done",
        "        continue-on-error: true",
        "      - name: Second",
        "        run: echo leaked",
      ].join("\n"),
    );
    expect(syntheticExtracted).toBe("echo ok\n\necho done");

    const runWithEnv = (env: {
      readonly COOLIFY_WEBHOOK_URL: string;
      readonly COOLIFY_TOKEN: string;
    }) =>
      spawnSync("bash", ["-c", script], {
        env: {
          PATH: process.env.PATH ?? "",
          COOLIFY_WEBHOOK_URL: env.COOLIFY_WEBHOOK_URL,
          COOLIFY_TOKEN: env.COOLIFY_TOKEN,
        },
        encoding: "utf8",
      });

    const bothEmpty = runWithEnv({ COOLIFY_WEBHOOK_URL: "", COOLIFY_TOKEN: "" });
    expect(bothEmpty.status).toBe(0);
    expect(bothEmpty.stdout).toContain("::notice::");

    const onlyUrl = runWithEnv({
      COOLIFY_WEBHOOK_URL: "https://coolify.example.com/api/v1/deploy",
      COOLIFY_TOKEN: "",
    });
    expect(onlyUrl.status).toBe(1);
    expect(onlyUrl.stderr).toContain("::error::");

    const onlyToken = runWithEnv({
      COOLIFY_WEBHOOK_URL: "",
      COOLIFY_TOKEN: "test-token",
    });
    expect(onlyToken.status).toBe(1);
    expect(onlyToken.stderr).toContain("::error::");
  });

  it("drops the unused tag input from release.yml deploy-coolify job while keeping force and secrets", () => {
    const releaseWorkflow = readRepoFile(".github/workflows/release.yml");
    const deployJob = releaseWorkflow.split("deploy-coolify:")[1] ?? "";
    expect(deployJob).not.toMatch(/^\s+tag:/m);
    expect(deployJob).toContain("force: false");
    expect(deployJob).toContain("secrets: inherit");
  });
});

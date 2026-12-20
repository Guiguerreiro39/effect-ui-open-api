import { execFile } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "@effect/vitest";

const SYNC_DUMP_SCRIPT_PATH = resolve(process.cwd(), "scripts/sync-openapi-dump.sh");

interface TempWorkspace {
  readonly root: string;
  readonly frontendDir: string;
  readonly generatedMarkerPath: string;
  readonly cleanup: () => void;
}

function makeTempFrontendWorkspace(initialOpenApi?: string): TempWorkspace {
  const root = mkdtempSync(join(tmpdir(), "effect-ui-openapi-dump-"));
  const frontendDir = join(root, "effect-ui-open-api");
  mkdirSync(frontendDir, { recursive: true });

  const generatedMarkerPath = join(frontendDir, "generated-marker.json");
  writeFileSync(
    join(frontendDir, "fake-generate.mjs"),
    [
      'import { readFileSync, writeFileSync } from "node:fs";',
      'const spec = JSON.parse(readFileSync("./openapi.json", "utf8"));',
      'writeFileSync("./generated-marker.json", JSON.stringify({ generated: true, title: spec.info?.title ?? null, version: spec.openapi }), "utf8");',
    ].join("\n"),
    "utf8",
  );
  writeFileSync(
    join(frontendDir, "package.json"),
    JSON.stringify(
      {
        name: "mock-frontend",
        private: true,
        scripts: {
          "generate:api": "node ./fake-generate.mjs",
        },
      },
      null,
      2,
    ),
    "utf8",
  );

  if (initialOpenApi !== undefined) {
    writeFileSync(join(frontendDir, "openapi.json"), initialOpenApi, "utf8");
  }

  return {
    root,
    frontendDir,
    generatedMarkerPath,
    cleanup: () => rmSync(root, { recursive: true, force: true }),
  };
}

function writeMockApiDir(apiDir: string, dumpScriptBody: string): void {
  mkdirSync(apiDir, { recursive: true });
  writeFileSync(join(apiDir, "dump.mjs"), dumpScriptBody, "utf8");
  writeFileSync(
    join(apiDir, "package.json"),
    JSON.stringify(
      {
        name: "mock-hono-open-api",
        private: true,
        scripts: {
          "openapi:dump": "node ./dump.mjs",
        },
      },
      null,
      2,
    ),
    "utf8",
  );
}

function runSyncDump(
  cwd: string,
  envOverrides: Readonly<Record<string, string | undefined>> = {},
): Promise<{
  readonly status: number | null;
  readonly stdout: string;
  readonly stderr: string;
}> {
  const env: NodeJS.ProcessEnv = { ...process.env };
  delete env.API_DIR;
  for (const [key, value] of Object.entries(envOverrides)) {
    if (value === undefined) {
      delete env[key];
    } else {
      env[key] = value;
    }
  }

  return new Promise((resolvePromise) => {
    execFile(
      "bash",
      [SYNC_DUMP_SCRIPT_PATH],
      { cwd, env, encoding: "utf8" },
      (error, stdout, stderr) => {
        const status = error === null ? 0 : typeof error.code === "number" ? error.code : 1;
        resolvePromise({ status, stdout, stderr });
      },
    );
  });
}

describe("scripts/sync-openapi-dump.sh (port-free Contract Dump sync)", () => {
  it("dumps OpenAPI JSON from a configured API_DIR atomically and runs generate:api without a live backend port", async () => {
    const workspace = makeTempFrontendWorkspace(
      '{"openapi":"3.0.0","info":{"title":"stale"},"paths":{}}',
    );

    try {
      const apiDir = join(workspace.root, "custom-api");
      const dumpedSpec = {
        openapi: "3.0.0",
        info: { title: "Hono OpenAPI Contract Dump", version: "1.2.3" },
        paths: { "/health": { get: { responses: { "200": { description: "ok" } } } } },
      };
      writeMockApiDir(
        apiDir,
        `process.stdout.write(${JSON.stringify(JSON.stringify(dumpedSpec))});`,
      );

      const res = await runSyncDump(workspace.frontendDir, { API_DIR: apiDir });
      expect(res.status, res.stderr).toBe(0);

      const writtenSpec = JSON.parse(
        readFileSync(join(workspace.frontendDir, "openapi.json"), "utf8"),
      ) as typeof dumpedSpec;
      expect(writtenSpec).toEqual(dumpedSpec);

      expect(existsSync(workspace.generatedMarkerPath)).toBe(true);
      const marker = JSON.parse(readFileSync(workspace.generatedMarkerPath, "utf8")) as {
        readonly generated: boolean;
        readonly title: string;
        readonly version: string;
      };
      expect(marker).toEqual({
        generated: true,
        title: "Hono OpenAPI Contract Dump",
        version: "3.0.0",
      });

      const leftovers = readdirSync(workspace.frontendDir).filter((name) =>
        name.startsWith("openapi.json."),
      );
      expect(leftovers).toEqual([]);
    } finally {
      workspace.cleanup();
    }
  });

  it("defaults API_DIR to sibling ../hono-open-api when API_DIR is unset", async () => {
    const workspace = makeTempFrontendWorkspace();

    try {
      const siblingApiDir = join(workspace.root, "hono-open-api");
      const dumpedSpec = {
        openapi: "3.1.0",
        info: { title: "Default Sibling Dump", version: "0.1.0" },
        paths: {},
      };
      writeMockApiDir(
        siblingApiDir,
        `process.stdout.write(${JSON.stringify(JSON.stringify(dumpedSpec))});`,
      );

      const res = await runSyncDump(workspace.frontendDir);
      expect(res.status, res.stderr).toBe(0);

      const writtenSpec = JSON.parse(
        readFileSync(join(workspace.frontendDir, "openapi.json"), "utf8"),
      ) as typeof dumpedSpec;
      expect(writtenSpec).toEqual(dumpedSpec);
      expect(existsSync(workspace.generatedMarkerPath)).toBe(true);
    } finally {
      workspace.cleanup();
    }
  });

  it("fails clearly with actionable guidance when API_DIR is missing and leaves existing openapi.json untouched", async () => {
    const originalSpec = '{"openapi":"3.0.0","info":{"title":"keep-me"},"paths":{}}';
    const workspace = makeTempFrontendWorkspace(originalSpec);

    try {
      const missingDir = join(workspace.root, "does-not-exist");
      const res = await runSyncDump(workspace.frontendDir, { API_DIR: missingDir });

      expect(res.status).not.toBe(0);
      expect(res.stderr).toContain("API_DIR");
      expect(res.stderr).toContain(missingDir);
      expect(readFileSync(join(workspace.frontendDir, "openapi.json"), "utf8")).toBe(originalSpec);
      expect(existsSync(workspace.generatedMarkerPath)).toBe(false);
    } finally {
      workspace.cleanup();
    }
  });

  it("fails atomically when openapi:dump exits non-zero or emits empty/invalid JSON without corrupting openapi.json", async () => {
    const originalSpec = '{"openapi":"3.0.0","info":{"title":"preserved"},"paths":{}}';
    const workspace = makeTempFrontendWorkspace(originalSpec);

    try {
      const failingApiDir = join(workspace.root, "failing-api");
      writeMockApiDir(failingApiDir, 'console.error("boom"); process.exit(2);');

      const failedRes = await runSyncDump(workspace.frontendDir, { API_DIR: failingApiDir });
      expect(failedRes.status).not.toBe(0);
      expect(failedRes.stderr).toMatch(/openapi:dump/i);
      expect(readFileSync(join(workspace.frontendDir, "openapi.json"), "utf8")).toBe(originalSpec);
      expect(existsSync(workspace.generatedMarkerPath)).toBe(false);

      const invalidJsonApiDir = join(workspace.root, "invalid-json-api");
      writeMockApiDir(invalidJsonApiDir, 'process.stdout.write("not json at all");');

      const invalidRes = await runSyncDump(workspace.frontendDir, { API_DIR: invalidJsonApiDir });
      expect(invalidRes.status).not.toBe(0);
      expect(invalidRes.stderr).toMatch(/invalid|openapi/i);
      expect(readFileSync(join(workspace.frontendDir, "openapi.json"), "utf8")).toBe(originalSpec);
      expect(existsSync(workspace.generatedMarkerPath)).toBe(false);

      const emptyApiDir = join(workspace.root, "empty-api");
      writeMockApiDir(emptyApiDir, "");

      const emptyRes = await runSyncDump(workspace.frontendDir, { API_DIR: emptyApiDir });
      expect(emptyRes.status).not.toBe(0);
      expect(emptyRes.stderr).toMatch(/empty|invalid|openapi/i);
      expect(readFileSync(join(workspace.frontendDir, "openapi.json"), "utf8")).toBe(originalSpec);
      expect(existsSync(workspace.generatedMarkerPath)).toBe(false);

      const leftovers = readdirSync(workspace.frontendDir).filter((name) =>
        name.startsWith("openapi.json."),
      );
      expect(leftovers).toEqual([]);
    } finally {
      workspace.cleanup();
    }
  });
});

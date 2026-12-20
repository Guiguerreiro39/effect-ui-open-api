import { spawn, spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { createServer as createHttpServer, type Server as HttpServer } from "node:http";
import { createServer as createNetServer, type Server as NetServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "@effect/vitest";
import { isProcessGroupAlive, VERIFY_SCRIPT } from "./verify-harness.helpers.ts";

async function runVerifyAsync(
  args: ReadonlyArray<string>,
  env: NodeJS.ProcessEnv,
): Promise<{ readonly status: number | null; readonly stdout: string; readonly stderr: string }> {
  return await new Promise((resolvePromise, rejectPromise) => {
    const child = spawn("/bin/bash", [VERIFY_SCRIPT, ...args], { env });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => {
      stdout += String(chunk);
    });
    child.stderr.on("data", (chunk) => {
      stderr += String(chunk);
    });
    child.once("error", rejectPromise);
    child.once("close", (status) => {
      resolvePromise({ status, stdout, stderr });
    });
  });
}

async function listenEphemeralTcp(): Promise<{
  readonly server: NetServer;
  readonly port: number;
}> {
  return await new Promise((resolvePromise, rejectPromise) => {
    const server = createNetServer();
    server.once("error", rejectPromise);
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      if (addr === null || typeof addr === "string") {
        server.close();
        rejectPromise(new Error("Expected numeric ephemeral port"));
        return;
      }
      resolvePromise({ server, port: addr.port });
    });
  });
}

async function allocateFreePort(): Promise<number> {
  const { server, port } = await listenEphemeralTcp();
  await new Promise<void>((done) => server.close(() => done()));
  return port;
}

describe("Verification Harness loopback lifecycle contracts (Ticket #37)", () => {
  it("refuses double-driving on busy WEB_PORT or DEVTOOLS_PORT without killing existing listeners", async () => {
    const tempBase = mkdtempSync(join(tmpdir(), "verify-harness-busy-"));
    const evidenceDir = join(tempBase, "evidence");
    const stateDir = join(tempBase, "state");
    const busyWeb = await listenEphemeralTcp();
    const busyDevtools = await listenEphemeralTcp();
    const freePort = await allocateFreePort();

    try {
      const stageB = spawnSync("/bin/bash", [VERIFY_SCRIPT, "launch", "stage-b"], {
        encoding: "utf8",
        env: {
          ...process.env,
          WEB_PORT: String(busyWeb.port),
          VERIFY_EVIDENCE_DIR: evidenceDir,
          VERIFY_STATE_DIR: stateDir,
        },
      });
      expect(stageB.status).not.toBe(0);
      expect(stageB.stderr).toMatch(/port.*in use|busy|refusing/i);
      expect(busyWeb.server.listening).toBe(true);

      const stageA = spawnSync("/bin/bash", [VERIFY_SCRIPT, "launch", "stage-a"], {
        encoding: "utf8",
        env: {
          ...process.env,
          WEB_PORT: String(freePort),
          DEVTOOLS_PORT: String(busyDevtools.port),
          VERIFY_EVIDENCE_DIR: evidenceDir,
          VERIFY_STATE_DIR: stateDir,
        },
      });
      expect(stageA.status).not.toBe(0);
      expect(stageA.stderr).toMatch(/port.*in use|busy|refusing/i);
      expect(busyDevtools.server.listening).toBe(true);
    } finally {
      await new Promise<void>((done) => busyWeb.server.close(() => done()));
      await new Promise<void>((done) => busyDevtools.server.close(() => done()));
      rmSync(tempBase, { recursive: true, force: true });
    }
  });

  it("dumps log tails on failed readiness, launches healthy Stage B in a detached PGID with private state, and cleans up cleanly", async () => {
    const tempBase = mkdtempSync(join(tmpdir(), "verify-harness-launch-"));
    const fakeRoot = join(tempBase, "repo");
    const evidenceDir = join(tempBase, "evidence");
    const stateDir = join(tempBase, "state");

    mkdirSync(join(fakeRoot, "dist/client"), { recursive: true });
    mkdirSync(join(fakeRoot, "dist/server"), { recursive: true });
    writeFileSync(join(fakeRoot, "dist/client/index.html"), "<!doctype html><html></html>", "utf8");

    const crashPort = await allocateFreePort();
    const healthyPort = await allocateFreePort();

    try {
      // 1. Crashing server dumps log tail and exits non-zero
      writeFileSync(
        join(fakeRoot, "dist/server/index.js"),
        'console.error("BOOT_CRASH_SENTINEL_37"); process.exit(1);\n',
        "utf8",
      );

      const crashed = spawnSync("/bin/bash", [VERIFY_SCRIPT, "launch", "stage-b"], {
        encoding: "utf8",
        env: {
          ...process.env,
          VERIFY_ROOT: fakeRoot,
          WEB_PORT: String(crashPort),
          VERIFY_EVIDENCE_DIR: evidenceDir,
          VERIFY_STATE_DIR: stateDir,
          VERIFY_TIMEOUT_SECONDS: "5",
        },
      });
      expect(crashed.status).not.toBe(0);
      expect(crashed.stderr).toContain("BOOT_CRASH_SENTINEL_37");

      // 2. Healthy server launches in detached PGID, writes 0700 state dir + 0600 cookie jar, and stops via cleanup
      writeFileSync(
        join(fakeRoot, "dist/server/index.js"),
        [
          'import { createServer } from "node:http";',
          "const port = Number(process.env.PORT || 3000);",
          'const host = process.env.HOST || "127.0.0.1";',
          "const server = createServer((req, res) => {",
          '  if (req.url === "/health") {',
          '    res.writeHead(200, { "content-type": "application/json", "cache-control": "no-cache, no-store, must-revalidate" });',
          '    res.end(JSON.stringify({ status: "ok", timestamp: new Date().toISOString() }));',
          "    return;",
          "  }",
          "  res.writeHead(404);",
          "  res.end();",
          "});",
          "server.listen(port, host);",
        ].join("\n"),
        "utf8",
      );
      writeFileSync(join(fakeRoot, "package.json"), '{"type":"module"}\n', "utf8");

      const env = {
        ...process.env,
        VERIFY_ROOT: fakeRoot,
        WEB_PORT: String(healthyPort),
        VERIFY_EVIDENCE_DIR: evidenceDir,
        VERIFY_STATE_DIR: stateDir,
        VERIFY_TIMEOUT_SECONDS: "10",
      };

      const launched = spawnSync("/bin/bash", [VERIFY_SCRIPT, "launch", "stage-b"], {
        encoding: "utf8",
        env,
      });
      expect(launched.status, `${launched.stdout}\n${launched.stderr}`).toBe(0);

      const stateMode = statSync(stateDir).mode & 0o777;
      expect(stateMode).toBe(0o700);
      const cookieMode = statSync(join(stateDir, "cookies.txt")).mode & 0o777;
      expect(cookieMode).toBe(0o600);

      const pgid = Number(readFileSync(join(stateDir, "server.pgid"), "utf8").trim());
      expect(Number.isInteger(pgid) && pgid > 1).toBe(true);
      expect(isProcessGroupAlive(pgid)).toBe(true);

      const cleaned = spawnSync("/bin/bash", [VERIFY_SCRIPT, "cleanup"], {
        encoding: "utf8",
        env,
      });
      expect(cleaned.status, cleaned.stderr).toBe(0);
      expect(isProcessGroupAlive(pgid)).toBe(false);
    } finally {
      spawnSync("/bin/bash", [VERIFY_SCRIPT, "cleanup"], {
        encoding: "utf8",
        env: {
          ...process.env,
          VERIFY_ROOT: fakeRoot,
          VERIFY_EVIDENCE_DIR: evidenceDir,
          VERIFY_STATE_DIR: stateDir,
        },
      });
      rmSync(tempBase, { recursive: true, force: true });
    }
  });

  it("doctor runs strictly read-only PID, HTTP, and DevTools MCP health probes without mutating state or evidence", async () => {
    const tempBase = mkdtempSync(join(tmpdir(), "verify-harness-doctor-live-"));
    const evidenceDir = join(tempBase, "evidence");
    const stateDir = join(tempBase, "state");
    mkdirSync(evidenceDir, { recursive: true });
    mkdirSync(stateDir, { recursive: true, mode: 0o700 });

    let receivedOriginHeader = false;
    const webServer: HttpServer = createHttpServer((req, res) => {
      if (req.url === "/health") {
        res.writeHead(200, {
          "content-type": "application/json",
          "cache-control": "no-cache, no-store, must-revalidate",
        });
        res.end(JSON.stringify({ status: "ok", timestamp: new Date().toISOString() }));
        return;
      }
      if (req.url === "/showcase") {
        res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
        res.end("<!doctype html><html><body><h1>Design System Showcase</h1></body></html>");
        return;
      }
      res.writeHead(404);
      res.end();
    });

    const mcpServer: HttpServer = createHttpServer((req, res) => {
      if (req.headers.origin !== undefined) {
        receivedOriginHeader = true;
        res.writeHead(403);
        res.end("Origin rejected");
        return;
      }
      let body = "";
      req.on("data", (chunk) => {
        body += String(chunk);
      });
      req.on("end", () => {
        const parsed = JSON.parse(body || "{}") as {
          readonly method?: string;
          readonly id?: number;
        };
        if (parsed.method === "initialize") {
          res.writeHead(200, {
            "content-type": "application/json",
            "mcp-session-id": "test-mcp-session-37",
          });
          res.end(
            JSON.stringify({
              jsonrpc: "2.0",
              id: parsed.id ?? 1,
              result: { protocolVersion: "2025-03-26", serverInfo: { name: "mock-mcp" } },
            }),
          );
          return;
        }
        if (
          parsed.method === "tools/call" &&
          req.headers["mcp-session-id"] === "test-mcp-session-37"
        ) {
          res.writeHead(200, { "content-type": "application/json" });
          res.end(
            JSON.stringify({
              jsonrpc: "2.0",
              id: parsed.id ?? 2,
              result: { content: [{ type: "text", text: JSON.stringify({ sessions: [] }) }] },
            }),
          );
          return;
        }
        res.writeHead(400);
        res.end();
      });
    });

    await new Promise<void>((done) => webServer.listen(0, "127.0.0.1", () => done()));
    await new Promise<void>((done) => mcpServer.listen(0, "127.0.0.1", () => done()));

    const webAddr = webServer.address();
    const mcpAddr = mcpServer.address();
    if (
      webAddr === null ||
      typeof webAddr === "string" ||
      mcpAddr === null ||
      typeof mcpAddr === "string"
    ) {
      throw new Error("Expected numeric ports");
    }

    try {
      writeFileSync(join(stateDir, "server.pid"), `${process.pid}\n`, "utf8");
      writeFileSync(join(stateDir, "stage.env"), "VERIFY_ACTIVE_STAGE=stage-a\n", "utf8");

      const beforeStateEntries = readdirSync(stateDir).sort();
      const beforeEvidenceEntries = readdirSync(evidenceDir).sort();
      const beforePidMtime = statSync(join(stateDir, "server.pid")).mtimeMs;

      const doctor = await runVerifyAsync(["doctor"], {
        ...process.env,
        WEB_PORT: String(webAddr.port),
        DEVTOOLS_PORT: String(mcpAddr.port),
        API_URL: "http://127.0.0.1:1",
        VERIFY_EVIDENCE_DIR: evidenceDir,
        VERIFY_STATE_DIR: stateDir,
      });

      expect(doctor.status, `${doctor.stdout}\n${doctor.stderr}`).toBe(0);
      expect(doctor.stdout).toMatch(/pid/i);
      expect(doctor.stdout).toMatch(/\/health/i);
      expect(doctor.stdout).toMatch(/mcp/i);
      expect(receivedOriginHeader).toBe(false);

      // Strictly read-only: zero mutations to state or evidence dirs
      expect(readdirSync(stateDir).sort()).toEqual(beforeStateEntries);
      expect(readdirSync(evidenceDir).sort()).toEqual(beforeEvidenceEntries);
      expect(statSync(join(stateDir, "server.pid")).mtimeMs).toBe(beforePidMtime);
    } finally {
      await new Promise<void>((done) => webServer.close(() => done()));
      await new Promise<void>((done) => mcpServer.close(() => done()));
      rmSync(tempBase, { recursive: true, force: true });
    }
  });

  it("drive writes timestamped evidence bundles and summary rows, isolates cookie jars in private state, and fails if @effect/ui-devtools bytes appear in dist/", async () => {
    const tempBase = mkdtempSync(join(tmpdir(), "verify-harness-drive-"));
    const fakeRoot = join(tempBase, "repo");
    const evidenceDir = join(tempBase, "evidence");
    const stateDir = join(tempBase, "state");

    mkdirSync(join(fakeRoot, "dist/client"), { recursive: true });
    mkdirSync(join(fakeRoot, "dist/server"), { recursive: true });
    writeFileSync(
      join(fakeRoot, "dist/client/index.html"),
      "<!doctype html><html></html>\n",
      "utf8",
    );
    writeFileSync(join(fakeRoot, "dist/server/index.js"), "export const ok = true;\n", "utf8");

    const secretCookie = "SUPER_SECRET_COOKIE_VALUE_37";
    const prodServer: HttpServer = createHttpServer((req, res) => {
      const requestId =
        typeof req.headers["x-request-id"] === "string" ? req.headers["x-request-id"] : "req_gen";
      if (req.url === "/health") {
        res.writeHead(200, {
          "content-type": "application/json",
          "cache-control": "no-cache, no-store, must-revalidate",
        });
        res.end(JSON.stringify({ status: "ok", timestamp: new Date().toISOString() }));
        return;
      }
      if (req.url === "/showcase") {
        res.writeHead(200, {
          "content-type": "text/html; charset=utf-8",
          "cache-control": "private, no-store",
          "x-request-id": requestId,
        });
        res.end("<!doctype html><html><body><h1>Design System Showcase</h1></body></html>");
        return;
      }
      if (req.url === "/__workbench/") {
        res.writeHead(404, { "content-type": "text/html; charset=utf-8" });
        res.end("<!doctype html><html><body>Not Found</body></html>");
        return;
      }
      if (req.url === "/otlp/v1/traces" && req.method === "POST") {
        res.writeHead(404);
        res.end("Not Found");
        return;
      }
      if (req.url === "/tasks") {
        res.writeHead(302, {
          location: "/login?redirect=%2Ftasks",
          "cache-control": "no-store",
          "set-cookie": `better-auth.session_token=${secretCookie}; Path=/; HttpOnly`,
          "x-request-id": requestId,
        });
        res.end();
        return;
      }
      if (req.url === "/api/health") {
        res.writeHead(502, { "content-type": "application/json" });
        res.end(
          JSON.stringify({
            error: {
              code: "BAD_GATEWAY",
              message: "Upstream service unreachable",
              requestId,
            },
          }),
        );
        return;
      }
      res.writeHead(404);
      res.end();
    });

    await new Promise<void>((done) => prodServer.listen(0, "127.0.0.1", () => done()));
    const addr = prodServer.address();
    if (addr === null || typeof addr === "string") {
      throw new Error("Expected numeric port");
    }

    const env = {
      ...process.env,
      VERIFY_ROOT: fakeRoot,
      WEB_PORT: String(addr.port),
      API_URL: "http://127.0.0.1:1",
      VERIFY_EVIDENCE_DIR: evidenceDir,
      VERIFY_STATE_DIR: stateDir,
    };

    try {
      const cleanDrive = await runVerifyAsync(["drive", "stage-b"], env);
      expect(cleanDrive.status, `${cleanDrive.stdout}\n${cleanDrive.stderr}`).toBe(0);

      const bundles = readdirSync(evidenceDir).filter((name) =>
        /^\d{8}T\d{6}Z-stage-b$/.test(name),
      );
      expect(bundles.length).toBe(1);
      const bundleDir = join(evidenceDir, bundles[0] as string);

      const summaryTsv = readFileSync(join(bundleDir, "summary.tsv"), "utf8");
      const summaryMd = readFileSync(join(bundleDir, "summary.md"), "utf8");
      expect(summaryTsv).toContain("devtools-zero-bytes\tPASS");
      expect(summaryTsv).toContain("health\tPASS");
      expect(summaryMd).toContain("devtools-zero-bytes");

      // Private cookie jar stays strictly in private stateDir (0700 dir, 0600 jar)
      expect(statSync(stateDir).mode & 0o777).toBe(0o700);
      const cookieJarPath = join(stateDir, "cookies.txt");
      expect(statSync(cookieJarPath).mode & 0o777).toBe(0o600);
      expect(readFileSync(cookieJarPath, "utf8")).toContain(secretCookie);

      // Evidence bundle must NEVER contain cookie jars or raw Set-Cookie secrets
      for (const file of readdirSync(bundleDir)) {
        expect(file).not.toMatch(/cookie/i);
        const content = readFileSync(join(bundleDir, file), "utf8");
        expect(content).not.toContain(secretCookie);
      }

      // Inject @effect/ui-devtools into dist/client and assert drive fails loudly
      writeFileSync(
        join(fakeRoot, "dist/client/leaked.js"),
        'console.log("@effect/ui-devtools");\n',
        "utf8",
      );
      const dirtyDrive = await runVerifyAsync(["drive", "stage-b"], env);
      expect(dirtyDrive.status).not.toBe(0);
      expect(`${dirtyDrive.stdout}\n${dirtyDrive.stderr}`).toMatch(/devtools/i);
    } finally {
      await new Promise<void>((done) => prodServer.close(() => done()));
      rmSync(tempBase, { recursive: true, force: true });
    }
  });

  it("fails closed in doctor and drive stage-a when DevTools MCP returns JSON-RPC errors, isError results, or empty/malformed responses", async () => {
    const tempBase = mkdtempSync(join(tmpdir(), "verify-harness-mcp-failclosed-"));
    const evidenceDir = join(tempBase, "evidence");
    const stateDir = join(tempBase, "state");
    mkdirSync(evidenceDir, { recursive: true });
    mkdirSync(stateDir, { recursive: true, mode: 0o700 });

    const webServer: HttpServer = createHttpServer((req, res) => {
      const requestId =
        typeof req.headers["x-request-id"] === "string" ? req.headers["x-request-id"] : "req_gen";
      if (req.url === "/health") {
        res.writeHead(200, {
          "content-type": "application/json",
          "cache-control": "no-cache, no-store, must-revalidate",
        });
        res.end(JSON.stringify({ status: "ok", timestamp: new Date().toISOString() }));
        return;
      }
      if (req.url === "/showcase") {
        res.writeHead(200, {
          "content-type": "text/html; charset=utf-8",
          "x-request-id": requestId,
        });
        res.end("<!doctype html><html><body><h1>Showcase</h1></body></html>");
        return;
      }
      if (req.url === "/__workbench/") {
        res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
        res.end("<!doctype html><html><body>Workbench</body></html>");
        return;
      }
      if (req.url === "/otlp/v1/traces" && req.method === "POST") {
        res.writeHead(404);
        res.end("Not Found");
        return;
      }
      if (req.url === "/tasks") {
        res.writeHead(302, { location: "/login?redirect=%2Ftasks" });
        res.end();
        return;
      }
      if (req.url === "/api/health") {
        res.writeHead(502, { "content-type": "application/json" });
        res.end(JSON.stringify({ error: { code: "BAD_GATEWAY", message: "offline" } }));
        return;
      }
      res.writeHead(404);
      res.end();
    });

    type McpMode =
      | "list-jsonrpc-error"
      | "list-malformed"
      | "count-jsonrpc-error"
      | "count-is-error"
      | "count-empty"
      | "count-nonzero-failed"
      | "count-ok";
    let mode: McpMode = "list-jsonrpc-error";

    const mcpServer: HttpServer = createHttpServer((req, res) => {
      let body = "";
      req.on("data", (chunk) => {
        body += String(chunk);
      });
      req.on("end", () => {
        const parsed = JSON.parse(body || "{}") as {
          readonly method?: string;
          readonly id?: number;
          readonly params?: { readonly name?: string };
        };
        if (parsed.method === "initialize") {
          res.writeHead(200, {
            "content-type": "application/json",
            "mcp-session-id": "fail-closed-session",
          });
          res.end(
            JSON.stringify({
              jsonrpc: "2.0",
              id: parsed.id ?? 1,
              result: { protocolVersion: "2025-03-26", serverInfo: { name: "mock-mcp" } },
            }),
          );
          return;
        }
        const toolName = parsed.params?.name;
        if (toolName === "list_sessions") {
          if (mode === "list-jsonrpc-error") {
            res.writeHead(200, { "content-type": "application/json" });
            res.end(
              JSON.stringify({
                jsonrpc: "2.0",
                id: parsed.id ?? 2,
                error: { code: -32000, message: "boom" },
              }),
            );
            return;
          }
          if (mode === "list-malformed") {
            res.writeHead(200, { "content-type": "text/plain" });
            res.end("not-json-at-all");
            return;
          }
          res.writeHead(200, { "content-type": "application/json" });
          res.end(
            JSON.stringify({
              jsonrpc: "2.0",
              id: parsed.id ?? 2,
              result: {
                content: [{ type: "text", text: JSON.stringify({ sessions: [{ id: "sess-1" }] }) }],
              },
            }),
          );
          return;
        }
        if (toolName === "count_entries") {
          if (mode === "count-jsonrpc-error") {
            res.writeHead(200, { "content-type": "application/json" });
            res.end(
              JSON.stringify({
                jsonrpc: "2.0",
                id: parsed.id ?? 3,
                error: { code: -32000, message: "boom" },
              }),
            );
            return;
          }
          if (mode === "count-is-error") {
            res.writeHead(200, { "content-type": "application/json" });
            res.end(
              JSON.stringify({
                jsonrpc: "2.0",
                id: parsed.id ?? 3,
                result: {
                  isError: true,
                  content: [{ type: "text", text: "Unknown session sess-1" }],
                },
              }),
            );
            return;
          }
          if (mode === "count-empty") {
            res.writeHead(200, { "content-type": "text/event-stream" });
            res.end("");
            return;
          }
          if (mode === "count-nonzero-failed") {
            res.writeHead(200, { "content-type": "application/json" });
            res.end(
              JSON.stringify({
                jsonrpc: "2.0",
                id: parsed.id ?? 3,
                result: {
                  content: [
                    {
                      type: "text",
                      text: JSON.stringify({ entries: { Failed: 1 }, messages: {} }),
                    },
                  ],
                },
              }),
            );
            return;
          }
          if (mode === "count-ok") {
            res.writeHead(200, { "content-type": "text/event-stream" });
            res.end(
              `event: message\ndata: ${JSON.stringify({
                jsonrpc: "2.0",
                id: parsed.id ?? 3,
                result: {
                  content: [
                    {
                      type: "text",
                      text: JSON.stringify({ entries: { Update: 3 }, messages: { Ping: 1 } }),
                    },
                  ],
                },
              })}\n\n`,
            );
            return;
          }
        }
        res.writeHead(400);
        res.end();
      });
    });

    await new Promise<void>((done) => webServer.listen(0, "127.0.0.1", () => done()));
    await new Promise<void>((done) => mcpServer.listen(0, "127.0.0.1", () => done()));

    const webAddr = webServer.address();
    const mcpAddr = mcpServer.address();
    if (
      webAddr === null ||
      typeof webAddr === "string" ||
      mcpAddr === null ||
      typeof mcpAddr === "string"
    ) {
      throw new Error("Expected numeric ports");
    }

    const env = {
      ...process.env,
      WEB_PORT: String(webAddr.port),
      DEVTOOLS_PORT: String(mcpAddr.port),
      API_URL: "http://127.0.0.1:1",
      VERIFY_EVIDENCE_DIR: evidenceDir,
      VERIFY_STATE_DIR: stateDir,
    };

    try {
      mode = "list-jsonrpc-error";
      const docErr = await runVerifyAsync(["doctor", "stage-a"], env);
      expect(docErr.status).not.toBe(0);
      const driveListErr = await runVerifyAsync(["drive", "stage-a"], env);
      expect(driveListErr.status).not.toBe(0);

      mode = "list-malformed";
      const docMalformed = await runVerifyAsync(["doctor", "stage-a"], env);
      expect(docMalformed.status).not.toBe(0);

      mode = "count-jsonrpc-error";
      const driveErr = await runVerifyAsync(["drive", "stage-a"], env);
      expect(driveErr.status).not.toBe(0);

      mode = "count-is-error";
      const driveIsErr = await runVerifyAsync(["drive", "stage-a"], env);
      expect(driveIsErr.status).not.toBe(0);

      mode = "count-empty";
      const driveEmpty = await runVerifyAsync(["drive", "stage-a"], env);
      expect(driveEmpty.status).not.toBe(0);

      mode = "count-nonzero-failed";
      const driveNonZero = await runVerifyAsync(["drive", "stage-a"], env);
      expect(driveNonZero.status).not.toBe(0);

      mode = "count-ok";
      const driveOk = await runVerifyAsync(["drive", "stage-a"], env);
      expect(driveOk.status, `${driveOk.stdout}\n${driveOk.stderr}`).toBe(0);
    } finally {
      await new Promise<void>((done) => webServer.close(() => done()));
      await new Promise<void>((done) => mcpServer.close(() => done()));
      rmSync(tempBase, { recursive: true, force: true });
    }
  });

  it("allows drive observability-and-headers in Stage A without dist/ and records a single 000 status when curl fails to connect", async () => {
    const tempBase = mkdtempSync(join(tmpdir(), "verify-harness-obs-and-000-"));
    const fakeRootWithoutDist = join(tempBase, "repo-no-dist");
    const evidenceDir = join(tempBase, "evidence");
    const stateDir = join(tempBase, "state");
    mkdirSync(fakeRootWithoutDist, { recursive: true });
    mkdirSync(stateDir, { recursive: true, mode: 0o700 });
    writeFileSync(join(stateDir, "stage.env"), "VERIFY_ACTIVE_STAGE=stage-a\n", "utf8");

    const stageAServer: HttpServer = createHttpServer((req, res) => {
      const requestId =
        typeof req.headers["x-request-id"] === "string" ? req.headers["x-request-id"] : "req_gen";
      if (req.url === "/health") {
        res.writeHead(200, {
          "content-type": "application/json",
          "cache-control": "no-cache, no-store, must-revalidate",
        });
        res.end(JSON.stringify({ status: "ok", timestamp: new Date().toISOString() }));
        return;
      }
      if (req.url === "/showcase") {
        res.writeHead(200, {
          "content-type": "text/html; charset=utf-8",
          "x-request-id": requestId,
        });
        res.end("<!doctype html><html><body><h1>Showcase</h1></body></html>");
        return;
      }
      if (req.url === "/otlp/v1/traces" && req.method === "POST") {
        res.writeHead(404);
        res.end("Not Found");
        return;
      }
      if (req.url === "/api/health") {
        res.writeHead(502, { "content-type": "application/json" });
        res.end(JSON.stringify({ error: { code: "BAD_GATEWAY", message: "offline" } }));
        return;
      }
      res.writeHead(404);
      res.end();
    });

    await new Promise<void>((done) => stageAServer.listen(0, "127.0.0.1", () => done()));
    const addr = stageAServer.address();
    if (addr === null || typeof addr === "string") {
      throw new Error("Expected numeric port");
    }

    const unreachablePort = await allocateFreePort();

    try {
      // 1. Stage A drive observability-and-headers succeeds even when dist/ does not exist
      const obsDrive = await runVerifyAsync(["drive", "observability-and-headers"], {
        ...process.env,
        VERIFY_ROOT: fakeRootWithoutDist,
        WEB_PORT: String(addr.port),
        API_URL: "http://127.0.0.1:1",
        VERIFY_EVIDENCE_DIR: evidenceDir,
        VERIFY_STATE_DIR: stateDir,
      });
      expect(obsDrive.status, `${obsDrive.stdout}\n${obsDrive.stderr}`).toBe(0);

      // 2. Unreachable port records single "000" (never duplicated "000 000") in summary.tsv
      const offlineEvidence = join(tempBase, "evidence-offline");
      const offlineDrive = await runVerifyAsync(["drive", "observability-and-headers"], {
        ...process.env,
        VERIFY_ROOT: fakeRootWithoutDist,
        WEB_PORT: String(unreachablePort),
        API_URL: "http://127.0.0.1:1",
        VERIFY_EVIDENCE_DIR: offlineEvidence,
        VERIFY_STATE_DIR: stateDir,
      });
      expect(offlineDrive.status).not.toBe(0);

      const bundles = readdirSync(offlineEvidence).filter((name) =>
        /^\d{8}T\d{6}Z-observability-and-headers$/.test(name),
      );
      expect(bundles.length).toBe(1);
      const summaryTsv = readFileSync(
        join(offlineEvidence, bundles[0] as string, "summary.tsv"),
        "utf8",
      );
      expect(summaryTsv).toContain("status=000)");
      expect(summaryTsv).not.toContain("000 000");
      expect(summaryTsv).not.toContain("000\n000");
    } finally {
      await new Promise<void>((done) => stageAServer.close(() => done()));
      rmSync(tempBase, { recursive: true, force: true });
    }
  });
});

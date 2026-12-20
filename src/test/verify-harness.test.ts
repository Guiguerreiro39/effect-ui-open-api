import { spawn, spawnSync } from "node:child_process";
import {
  accessSync,
  chmodSync,
  constants,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "@effect/vitest";
import { isProcessGroupAlive, runVerifyAsync, VERIFY_SCRIPT } from "./verify-harness.helpers.ts";

function isProcessAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

describe("Verification Harness script contracts (Ticket #37)", () => {
  it("ships an executable Bash 3.2-safe verify.sh implementing launch, doctor, drive, and cleanup without pkill/killall", () => {
    expect(existsSync(VERIFY_SCRIPT), `Missing ${VERIFY_SCRIPT}`).toBe(true);
    expect(() => accessSync(VERIFY_SCRIPT, constants.X_OK)).not.toThrow();

    const syntaxCheck = spawnSync("/bin/bash", ["-n", VERIFY_SCRIPT], { encoding: "utf8" });
    expect(syntaxCheck.status, syntaxCheck.stderr).toBe(0);

    const script = readFileSync(VERIFY_SCRIPT, "utf8");
    const nonCommentLines = script
      .split("\n")
      .filter((line) => !/^\s*#/.test(line))
      .join("\n");

    // Must be Bash 3.2-compatible (macOS /bin/bash is 3.2.57)
    expect(nonCommentLines).not.toMatch(/\bdeclare\s+-[Anlu]/);
    expect(nonCommentLines).not.toMatch(/\b(mapfile|readarray)\b/);
    expect(nonCommentLines).not.toMatch(/\$\{[A-Za-z0-9_]+(\^\^|,,|\^|,)\}/);
    expect(nonCommentLines).not.toMatch(/\|&|&>>/);
    expect(nonCommentLines).not.toMatch(/\bwait\s+-n\b/);

    // Must never kill processes by name
    expect(nonCommentLines).not.toMatch(/\b(pkill|killall)\b/);

    // Must expose the four canonical subcommands
    const help = spawnSync("/bin/bash", [VERIFY_SCRIPT, "--help"], { encoding: "utf8" });
    expect(help.status, help.stderr).toBe(0);
    expect(help.stdout).toContain("launch");
    expect(help.stdout).toContain("doctor");
    expect(help.stdout).toContain("drive");
    expect(help.stdout).toContain("cleanup");

    const invalid = spawnSync("/bin/bash", [VERIFY_SCRIPT, "nonexistent-subcommand"], {
      encoding: "utf8",
    });
    expect(invalid.status).not.toBe(0);
    expect(invalid.stderr).toMatch(/usage|unknown/i);
  });

  it("cleanup terminates only recorded process groups, removes private state, preserves evidence, and is idempotent", async () => {
    const tempBase = mkdtempSync(join(tmpdir(), "verify-harness-cleanup-"));
    const evidenceDir = join(tempBase, "evidence");
    const stateDir = join(tempBase, "state");
    const bundleDir = join(evidenceDir, "20261220T000000Z-stage-a");
    const summaryPath = join(bundleDir, "summary.tsv");

    mkdirSync(bundleDir, { recursive: true });
    mkdirSync(stateDir, { recursive: true, mode: 0o700 });
    chmodSync(stateDir, 0o700);
    writeFileSync(summaryPath, "check\tstatus\nhealth\tPASS\n", "utf8");
    writeFileSync(join(stateDir, "cookies.txt"), "secret-cookie-jar\n", { mode: 0o600 });

    const recorded = spawn("/bin/bash", ["-c", "sleep 60 & wait"], {
      detached: true,
      stdio: "ignore",
    });
    const recordedExited = new Promise<void>((resolve) => {
      recorded.once("exit", () => resolve());
    });
    const unrelated = spawn("/bin/sleep", ["60"], {
      detached: true,
      stdio: "ignore",
    });

    try {
      const recordedPid = recorded.pid;
      const unrelatedPid = unrelated.pid;
      expect(recordedPid).toBeDefined();
      expect(unrelatedPid).toBeDefined();
      if (recordedPid === undefined || unrelatedPid === undefined) {
        return;
      }

      // Detached child is its own process group leader (PGID === PID)
      writeFileSync(join(stateDir, "server.pid"), `${recordedPid}\n`, "utf8");
      writeFileSync(join(stateDir, "server.pgid"), `${recordedPid}\n`, "utf8");

      expect(isProcessGroupAlive(recordedPid)).toBe(true);
      expect(isProcessAlive(unrelatedPid)).toBe(true);

      const env = {
        ...process.env,
        VERIFY_EVIDENCE_DIR: evidenceDir,
        VERIFY_STATE_DIR: stateDir,
      };

      // Run cleanup asynchronously so Node's event loop reaps the terminated
      // child immediately on Linux instead of leaving an unreaped zombie while
      // spawnSync blocks SIGCHLD handling.
      const res = await runVerifyAsync(["cleanup"], env);
      expect(res.status, res.stderr).toBe(0);
      await recordedExited;

      // Recorded process group must be gone, unrelated process must still be alive
      expect(isProcessGroupAlive(recordedPid)).toBe(false);
      expect(isProcessAlive(unrelatedPid)).toBe(true);

      // Private state dir (and cookie jar) removed, evidence preserved
      expect(existsSync(stateDir)).toBe(false);
      expect(existsSync(summaryPath)).toBe(true);
      expect(readFileSync(summaryPath, "utf8")).toContain("health\tPASS");

      // Idempotent second cleanup call
      const second = await runVerifyAsync(["cleanup"], env);
      expect(second.status, second.stderr).toBe(0);
    } finally {
      if (recorded.pid !== undefined) {
        try {
          process.kill(-recorded.pid, "SIGKILL");
        } catch {
          // already terminated
        }
      }
      if (unrelated.pid !== undefined) {
        try {
          process.kill(-unrelated.pid, "SIGKILL");
        } catch {
          // already terminated
        }
      }
      rmSync(tempBase, { recursive: true, force: true });
    }
  });

  it("doctor is strictly read-only and never creates or mutates state or evidence directories when offline", () => {
    const tempBase = mkdtempSync(join(tmpdir(), "verify-harness-doctor-ro-"));
    const evidenceDir = join(tempBase, "evidence");
    const stateDir = join(tempBase, "state");

    try {
      const res = spawnSync("/bin/bash", [VERIFY_SCRIPT, "doctor", "stage-b"], {
        encoding: "utf8",
        env: {
          ...process.env,
          WEB_PORT: "1",
          VERIFY_EVIDENCE_DIR: evidenceDir,
          VERIFY_STATE_DIR: stateDir,
        },
      });
      expect(res.status).not.toBe(0);
      expect(existsSync(stateDir)).toBe(false);
      expect(existsSync(evidenceDir)).toBe(false);
    } finally {
      rmSync(tempBase, { recursive: true, force: true });
    }
  });
});

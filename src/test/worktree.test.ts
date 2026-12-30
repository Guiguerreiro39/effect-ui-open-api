import { execFile, execFileSync } from "node:child_process";
import {
  accessSync,
  constants,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "@effect/vitest";

const ROOT = resolve(process.cwd());
const WORKTREE_SCRIPT_PATH = resolve(ROOT, "scripts/worktree.sh");

interface TempRepo {
  readonly dir: string;
  readonly nodeModulesDir: string;
  readonly markerPath: string;
  readonly cleanup: () => void;
}

function makeTempGitRepo(): TempRepo {
  const dir = mkdtempSync(join(tmpdir(), "effect-ui-worktree-"));
  const nodeModulesDir = join(dir, "node_modules");
  const markerPath = join(nodeModulesDir, "marker.txt");

  try {
    execFileSync("git", ["init"], { cwd: dir, stdio: "ignore" });
    execFileSync("git", ["config", "user.email", "test@example.com"], { cwd: dir });
    execFileSync("git", ["config", "user.name", "Test User"], { cwd: dir });
    writeFileSync(join(dir, ".gitignore"), "node_modules\n.worktrees/\n", "utf8");
    writeFileSync(join(dir, "README.md"), "smoke\n", "utf8");
    execFileSync("git", ["add", "."], { cwd: dir });
    execFileSync("git", ["commit", "-m", "chore: initial commit"], { cwd: dir, stdio: "ignore" });

    mkdirSync(nodeModulesDir, { recursive: true });
    writeFileSync(markerPath, "keep-me\n", "utf8");
  } catch (error) {
    rmSync(dir, { recursive: true, force: true });
    throw error;
  }

  return {
    dir,
    nodeModulesDir,
    markerPath,
    cleanup: () => rmSync(dir, { recursive: true, force: true }),
  };
}

function runWorktreeScript(
  cwd: string,
  args: ReadonlyArray<string>,
): Promise<{
  readonly status: number;
  readonly stdout: string;
  readonly stderr: string;
}> {
  return new Promise((resolvePromise) => {
    execFile(
      WORKTREE_SCRIPT_PATH,
      [...args],
      { cwd, encoding: "utf8" },
      (error, stdout, stderr) => {
        const status = error === null ? 0 : typeof error.code === "number" ? error.code : 1;
        resolvePromise({ status, stdout, stderr });
      },
    );
  });
}

describe("scripts/worktree.sh", () => {
  it("exists, is executable, passes bash -n, and is documented and ignored", () => {
    expect(existsSync(WORKTREE_SCRIPT_PATH)).toBe(true);
    expect(() => accessSync(WORKTREE_SCRIPT_PATH, constants.X_OK)).not.toThrow();
    expect(() => execFileSync("bash", ["-n", WORKTREE_SCRIPT_PATH])).not.toThrow();

    const gitignore = readFileSync(resolve(ROOT, ".gitignore"), "utf8");
    expect(gitignore.split(/\r?\n/)).toContain(".worktrees/");

    const dockerignore = readFileSync(resolve(ROOT, ".dockerignore"), "utf8");
    expect(dockerignore.split(/\r?\n/)).toContain(".worktrees");

    const agents = readFileSync(resolve(ROOT, "AGENTS.md"), "utf8");
    expect(agents).toContain("scripts/worktree.sh");
  });

  it("creates branch and detached worktrees with symlinked node_modules and removes them cleanly", async () => {
    const repo = makeTempGitRepo();
    try {
      const realNodeModules = realpathSync(repo.nodeModulesDir);

      const addRes = await runWorktreeScript(repo.dir, [
        "add",
        "feat/smoke-branch",
        "HEAD",
        "smoke-add",
      ]);
      expect(addRes.status, addRes.stderr).toBe(0);

      const addDir = join(repo.dir, ".worktrees", "smoke-add");
      expect(realpathSync(addRes.stdout.trim())).toBe(realpathSync(addDir));
      expect(
        execFileSync("git", ["symbolic-ref", "--short", "HEAD"], {
          cwd: addDir,
          encoding: "utf8",
        }).trim(),
      ).toBe("feat/smoke-branch");
      const addModules = join(addDir, "node_modules");
      expect(lstatSync(addModules).isSymbolicLink()).toBe(true);
      expect(realpathSync(readlinkSync(addModules))).toBe(realNodeModules);

      const detachRes = await runWorktreeScript(repo.dir, ["detach", "smoke-detach", "HEAD"]);
      expect(detachRes.status, detachRes.stderr).toBe(0);

      const detachDir = join(repo.dir, ".worktrees", "smoke-detach");
      expect(realpathSync(detachRes.stdout.trim())).toBe(realpathSync(detachDir));
      expect(() =>
        execFileSync("git", ["symbolic-ref", "-q", "HEAD"], { cwd: detachDir, stdio: "ignore" }),
      ).toThrow();
      const detachModules = join(detachDir, "node_modules");
      expect(lstatSync(detachModules).isSymbolicLink()).toBe(true);
      expect(realpathSync(readlinkSync(detachModules))).toBe(realNodeModules);

      const rmRes = await runWorktreeScript(repo.dir, ["rm", "smoke-add", "smoke-detach"]);
      expect(rmRes.status, rmRes.stderr).toBe(0);
      expect(existsSync(addDir)).toBe(false);
      expect(existsSync(detachDir)).toBe(false);
      expect(existsSync(repo.markerPath)).toBe(true);
      expect(readFileSync(repo.markerPath, "utf8")).toBe("keep-me\n");
    } finally {
      repo.cleanup();
    }
  });

  it("rejects invalid slugs and path traversal attempts with non-zero exit status", async () => {
    const repo = makeTempGitRepo();
    try {
      const invalidSlugs = ["../escape", "foo/bar", ".", "..", ""];
      for (const badSlug of invalidSlugs) {
        const detachRes = await runWorktreeScript(repo.dir, ["detach", badSlug]);
        expect(detachRes.status, `detach ${JSON.stringify(badSlug)}`).not.toBe(0);

        const addRes = await runWorktreeScript(repo.dir, ["add", "feat/bad-slug", "HEAD", badSlug]);
        expect(addRes.status, `add ${JSON.stringify(badSlug)}`).not.toBe(0);

        const rmRes = await runWorktreeScript(repo.dir, ["rm", badSlug]);
        expect(rmRes.status, `rm ${JSON.stringify(badSlug)}`).not.toBe(0);
      }

      expect(existsSync(join(repo.dir, ".worktrees"))).toBe(false);
    } finally {
      repo.cleanup();
    }
  });

  it("handles default slugification, existing branch rules, subdirectory invocation, and force removal", async () => {
    const repo = makeTempGitRepo();
    try {
      const subdir = join(repo.dir, "nested", "dir");
      mkdirSync(subdir, { recursive: true });

      const addFromSubdir = await runWorktreeScript(subdir, ["add", "feat/nested-work"]);
      expect(addFromSubdir.status, addFromSubdir.stderr).toBe(0);

      const nestedDir = join(repo.dir, ".worktrees", "feat-nested-work");
      expect(realpathSync(addFromSubdir.stdout.trim())).toBe(realpathSync(nestedDir));
      expect(lstatSync(join(nestedDir, "node_modules")).isSymbolicLink()).toBe(true);

      const duplicateWithBase = await runWorktreeScript(repo.dir, [
        "add",
        "feat/nested-work",
        "HEAD",
        "dup-slug",
      ]);
      expect(duplicateWithBase.status).not.toBe(0);
      expect(duplicateWithBase.stderr).toMatch(/already exists/i);

      writeFileSync(join(nestedDir, "README.md"), "dirty\n", "utf8");
      const forceRm = await runWorktreeScript(nestedDir, ["rm", "-f", "feat-nested-work"]);
      expect(forceRm.status, forceRm.stderr).toBe(0);
      expect(existsSync(nestedDir)).toBe(false);

      const reattach = await runWorktreeScript(repo.dir, ["add", "feat/nested-work"]);
      expect(reattach.status, reattach.stderr).toBe(0);
      expect(existsSync(join(repo.dir, ".worktrees", "feat-nested-work"))).toBe(true);

      const cleanRm = await runWorktreeScript(repo.dir, ["rm", "feat-nested-work"]);
      expect(cleanRm.status, cleanRm.stderr).toBe(0);
      expect(existsSync(repo.markerPath)).toBe(true);

      const helpRes = await runWorktreeScript(repo.dir, ["--help"]);
      expect(helpRes.status).toBe(0);
      const unknownRes = await runWorktreeScript(repo.dir, ["nope"]);
      expect(unknownRes.status).not.toBe(0);
    } finally {
      repo.cleanup();
    }
  });

  it("preserves node_modules symlink on dirty rm without -f, rejects symlinked worktree dirs, and deduplicates rm slugs", async () => {
    const repo = makeTempGitRepo();
    const externalDir = mkdtempSync(join(tmpdir(), "effect-ui-worktree-ext-"));
    try {
      const extNodeModules = join(externalDir, "node_modules");
      mkdirSync(extNodeModules, { recursive: true });
      const extMarker = join(extNodeModules, "ext.txt");
      writeFileSync(extMarker, "external\n", "utf8");

      // Dirty rm without -f must fail and preserve the node_modules symlink.
      const addDirty = await runWorktreeScript(repo.dir, ["add", "feat/dirty-rm", "HEAD", "dirty"]);
      expect(addDirty.status, addDirty.stderr).toBe(0);
      const dirtyDir = join(repo.dir, ".worktrees", "dirty");
      writeFileSync(join(dirtyDir, "README.md"), "modified\n", "utf8");

      const dirtyRm = await runWorktreeScript(repo.dir, ["rm", "dirty"]);
      expect(dirtyRm.status).not.toBe(0);
      expect(lstatSync(join(dirtyDir, "node_modules")).isSymbolicLink()).toBe(true);
      expect(existsSync(repo.markerPath)).toBe(true);

      // Deduplicated rm foo foo succeeds cleanly.
      const forceDupRm = await runWorktreeScript(repo.dir, ["rm", "-f", "dirty", "dirty"]);
      expect(forceDupRm.status, forceDupRm.stderr).toBe(0);
      expect(existsSync(dirtyDir)).toBe(false);

      // Symlinked .worktrees/<slug> must be rejected without touching external node_modules.
      const symlinkSlugDir = join(repo.dir, ".worktrees", "ext-link");
      symlinkSync(externalDir, symlinkSlugDir);
      const symlinkRm = await runWorktreeScript(repo.dir, ["rm", "-f", "ext-link"]);
      expect(symlinkRm.status).not.toBe(0);
      expect(existsSync(extMarker)).toBe(true);
      expect(lstatSync(symlinkSlugDir).isSymbolicLink()).toBe(true);
      unlinkSync(symlinkSlugDir);

      // Unknown rm flags must be rejected.
      const unknownFlagRm = await runWorktreeScript(repo.dir, ["rm", "--bogus", "dirty"]);
      expect(unknownFlagRm.status).not.toBe(0);
    } finally {
      rmSync(externalDir, { recursive: true, force: true });
      repo.cleanup();
    }
  });

  it("rejects option-like branch/base arguments and avoids creating .worktrees on existing-branch conflict", async () => {
    const repo = makeTempGitRepo();
    try {
      const currentBranch = execFileSync("git", ["symbolic-ref", "--short", "HEAD"], {
        cwd: repo.dir,
        encoding: "utf8",
      }).trim();

      const conflictRes = await runWorktreeScript(repo.dir, [
        "add",
        currentBranch,
        "HEAD",
        "conflict",
      ]);
      expect(conflictRes.status).not.toBe(0);
      expect(existsSync(join(repo.dir, ".worktrees"))).toBe(false);

      const dashBranch = await runWorktreeScript(repo.dir, ["add", "-b"]);
      expect(dashBranch.status).not.toBe(0);
      const dashBaseAdd = await runWorktreeScript(repo.dir, ["add", "feat/dash-base", "--detach"]);
      expect(dashBaseAdd.status).not.toBe(0);
      const dashBaseDetach = await runWorktreeScript(repo.dir, ["detach", "dash-detach", "-f"]);
      expect(dashBaseDetach.status).not.toBe(0);
      expect(existsSync(join(repo.dir, ".worktrees"))).toBe(false);
    } finally {
      repo.cleanup();
    }
  });
});

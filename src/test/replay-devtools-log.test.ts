import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import * as HtmlPlay from "@effect/ui/html/testing/HtmlPlay";
import * as MessageLog from "@effect/ui/MessageLog";
import * as Locator from "@effect/ui/testing/Locator";
import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import { FilesWorkspaceCases } from "#features/files/ui/files.cases";
import { TasksWorkspaceCases } from "#features/tasks/ui/tasks.cases";
import { makeCaseHostLayer } from "#test/fakes/app-layer";

const REPLAY_SCRIPT_PATH = resolve(process.cwd(), "scripts/replay-devtools-log.ts");

function runReplayCli(args: ReadonlyArray<string>): {
  readonly status: number | null;
  readonly stdout: string;
  readonly stderr: string;
} {
  const result = spawnSync(process.execPath, [REPLAY_SCRIPT_PATH, ...args], {
    cwd: process.cwd(),
    encoding: "utf8",
  });
  return {
    status: result.status,
    stdout: result.stdout,
    stderr: result.stderr,
  };
}

const captureTasksAndFilesWireLog = Effect.fnUntraced(function* () {
  const encoder = MessageLog.makeEncoder();

  const tasksEntries = yield* Effect.scoped(
    Effect.gen(function* () {
      const play = yield* HtmlPlay.fromCase(TasksWorkspaceCases.populatedLive);
      yield* play.click(Locator.text("Completed"));
      yield* play.click(Locator.text("All"));
      return play.root.log().map((entry) => encoder.encode(entry));
    }).pipe(Effect.provide(makeCaseHostLayer())),
  );

  const filesEntries = yield* Effect.scoped(
    Effect.gen(function* () {
      const play = yield* HtmlPlay.fromCase(FilesWorkspaceCases.populatedUser);
      yield* play.click(Locator.testId("strategy-presigned"));
      yield* play.click(Locator.testId("strategy-direct"));
      return play.root.log().map((entry) => encoder.encode(entry));
    }).pipe(Effect.provide(makeCaseHostLayer())),
  );

  return {
    tasksEntries,
    filesEntries,
    combined: [...tasksEntries, ...filesEntries],
  };
});

describe("scripts/replay-devtools-log.ts (Story.fromLog offline replay)", () => {
  it.effect(
    "replays captured TasksWorkspace and FilesWorkspace wire logs with divergence === undefined across JSON array, wrapper, and NDJSON inputs",
    () =>
      Effect.gen(function* () {
        const { combined } = yield* captureTasksAndFilesWireLog();
        const dir = mkdtempSync(join(tmpdir(), "effect-ui-replay-"));

        try {
          // 1. JSON array with --require-all
          const arrayFile = join(dir, "wire-array.json");
          writeFileSync(arrayFile, JSON.stringify(combined, null, 2), "utf8");

          const arrayRes = runReplayCli([arrayFile, "--require-all"]);
          expect(arrayRes.status, arrayRes.stderr).toBe(0);
          expect(arrayRes.stdout).toContain("TasksWorkspace");
          expect(arrayRes.stdout).toContain("FilesWorkspace");
          expect(arrayRes.stdout).toContain("divergence: none");

          // 2. Wrapper object { entries: [...] } targeting a single component
          const wrapperFile = join(dir, "wire-wrapper.json");
          writeFileSync(wrapperFile, JSON.stringify({ entries: combined }), "utf8");

          const singleRes = runReplayCli([wrapperFile, "--component", "TasksWorkspace"]);
          expect(singleRes.status, singleRes.stderr).toBe(0);
          expect(singleRes.stdout).toContain("TasksWorkspace");
          expect(singleRes.stdout).not.toContain("FilesWorkspace");

          // 3. NDJSON (one frame per line)
          const ndjsonFile = join(dir, "wire.ndjson");
          writeFileSync(
            ndjsonFile,
            combined.map((entry) => JSON.stringify(entry)).join("\n"),
            "utf8",
          );

          const ndjsonRes = runReplayCli([ndjsonFile]);
          expect(ndjsonRes.status, ndjsonRes.stderr).toBe(0);
          expect(ndjsonRes.stdout).toContain("TasksWorkspace");
          expect(ndjsonRes.stdout).toContain("FilesWorkspace");
        } finally {
          rmSync(dir, { recursive: true, force: true });
        }
      }),
  );

  it.effect(
    "exits non-zero and reports exact divergence when a recorded Update frame is tampered",
    () =>
      Effect.gen(function* () {
        const { filesEntries } = yield* captureTasksAndFilesWireLog();
        const dir = mkdtempSync(join(tmpdir(), "effect-ui-replay-tamper-"));

        try {
          let tampered = false;
          const modified = filesEntries.map((entry) => {
            if (!tampered && entry._tag === "Update" && entry.component === "FilesWorkspace") {
              tampered = true;
              const recordedModel = entry.model as Record<string, unknown>;
              return {
                ...entry,
                model: {
                  ...recordedModel,
                  strategy: recordedModel.strategy === "presigned" ? "direct" : "presigned",
                },
              };
            }
            return entry;
          });
          expect(tampered).toBe(true);

          const tamperedFile = join(dir, "tampered.json");
          writeFileSync(tamperedFile, JSON.stringify(modified), "utf8");

          const res = runReplayCli([tamperedFile, "--component", "FilesWorkspace"]);
          expect(res.status).toBe(1);
          expect(res.stderr).toContain("FilesWorkspace");
          expect(res.stderr).toContain("divergence");
        } finally {
          rmSync(dir, { recursive: true, force: true });
        }
      }),
  );

  it.effect(
    "exits non-zero when wire log has no matching TasksWorkspace or FilesWorkspace entries",
    () =>
      Effect.sync(() => {
        const dir = mkdtempSync(join(tmpdir(), "effect-ui-replay-empty-"));
        try {
          const emptyFile = join(dir, "empty.json");
          writeFileSync(emptyFile, "[]", "utf8");

          const res = runReplayCli([emptyFile]);
          expect(res.status).toBe(1);
          expect(res.stderr).toContain("No matching");
        } finally {
          rmSync(dir, { recursive: true, force: true });
        }
      }),
  );
});

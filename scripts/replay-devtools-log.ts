#!/usr/bin/env node
/**
 * Offline DevTools wire-log replay (`ADR-0007`, `ADR-0011`).
 *
 * Replays exported `@effect/ui-devtools` `MessageLog.Wire` JSON frames natively on Node 24+
 * using `Story.fromLog` against `TasksWorkspaceNoDeps` and `FilesWorkspaceNoDeps`, asserting
 * `replay.divergence === undefined` for every matched instance.
 *
 * Usage:
 *   pnpm verify:replay <wire-log.json> [--component TasksWorkspace|FilesWorkspace] [--path <path>] [--require-all]
 */

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import type * as MessageLog from "@effect/ui/MessageLog";
import * as Story from "@effect/ui/testing/Story";
import { FilesWorkspaceNoDeps } from "#features/files/ui/files-workspace";
import { TasksWorkspaceNoDeps } from "#features/tasks/ui/tasks-workspace";

const REPLAY_TARGETS = [
  {
    name: "TasksWorkspace",
    component: TasksWorkspaceNoDeps,
  },
  {
    name: "FilesWorkspace",
    component: FilesWorkspaceNoDeps,
  },
] as const;

export type ReplayTargetName = (typeof REPLAY_TARGETS)[number]["name"];

export interface ReplayTargetResult {
  readonly component: ReplayTargetName;
  readonly path: string;
  readonly replayed: number;
  readonly divergence: Story.Divergence<unknown, unknown, unknown> | undefined;
}

export interface ReplayOptions {
  readonly component?: ReplayTargetName | undefined;
  readonly path?: string | undefined;
  readonly requireAll?: boolean | undefined;
}

const STATEFUL_ENTRY_TAGS = new Set(["Mounted", "Update", "QueryChanged", "PropsChanged"]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isWireFrame(value: unknown): value is MessageLog.Wire {
  return isRecord(value) && typeof value._tag === "string";
}

function assertWireFrameArray(items: ReadonlyArray<unknown>): ReadonlyArray<MessageLog.Wire> {
  const frames: Array<MessageLog.Wire> = [];
  for (let index = 0; index < items.length; index++) {
    const item = items[index];
    if (!isWireFrame(item)) {
      throw new Error(`Invalid wire frame at index ${index}: expected object with string "_tag".`);
    }
    frames.push(item);
  }
  return frames;
}

export function parseWireLogText(raw: string): ReadonlyArray<MessageLog.Wire> {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return [];
  }

  try {
    const parsed: unknown = JSON.parse(trimmed);
    if (Array.isArray(parsed)) {
      return assertWireFrameArray(parsed);
    }
    if (isRecord(parsed)) {
      if (Array.isArray(parsed.entries)) {
        return assertWireFrameArray(parsed.entries);
      }
      if (Array.isArray(parsed.frames)) {
        return assertWireFrameArray(parsed.frames);
      }
      if (isWireFrame(parsed)) {
        return [parsed];
      }
    }
    throw new Error('Expected a JSON array of wire frames or an object with "entries" / "frames".');
  } catch (jsonError) {
    // Fallback: NDJSON (one JSON Wire frame per line, matching DevTools /log stream format).
    const lines = trimmed
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0);
    if (lines.length <= 1) {
      throw new Error(
        `Failed to parse wire log JSON: ${jsonError instanceof Error ? jsonError.message : String(jsonError)}`,
      );
    }
    const parsedLines: Array<unknown> = lines.map((line, index) => {
      try {
        return JSON.parse(line) as unknown;
      } catch (lineError) {
        throw new Error(
          `Failed to parse NDJSON wire log at line ${index + 1}: ${
            lineError instanceof Error ? lineError.message : String(lineError)
          }`,
        );
      }
    });
    return assertWireFrameArray(parsedLines);
  }
}

function collectComponentPaths(
  frames: ReadonlyArray<MessageLog.Wire>,
  componentName: ReplayTargetName,
): ReadonlyArray<string> {
  const paths = new Set<string>();
  for (const frame of frames) {
    if (
      STATEFUL_ENTRY_TAGS.has(frame._tag) &&
      "component" in frame &&
      frame.component === componentName &&
      "path" in frame &&
      typeof frame.path === "string"
    ) {
      paths.add(frame.path);
    }
  }
  return [...paths];
}

export function replayDevToolsWireLog(
  frames: ReadonlyArray<MessageLog.Wire>,
  options: ReplayOptions = {},
): ReadonlyArray<ReplayTargetResult> {
  const selectedTargets =
    options.component !== undefined
      ? REPLAY_TARGETS.filter((target) => target.name === options.component)
      : REPLAY_TARGETS;

  const results: Array<ReplayTargetResult> = [];

  for (const target of selectedTargets) {
    const discoveredPaths =
      options.path !== undefined ? [options.path] : collectComponentPaths(frames, target.name);

    if (discoveredPaths.length === 0) {
      if (options.component !== undefined || options.requireAll === true) {
        throw new Error(`No matching stateful entries found for ${target.name} in wire log.`);
      }
      continue;
    }

    for (const path of discoveredPaths) {
      const replay = Story.fromLog(target.component, frames, { path });
      results.push({
        component: target.name,
        path: replay.path,
        replayed: replay.replayed,
        divergence: replay.divergence,
      });
    }
  }

  if (results.length === 0) {
    throw new Error(
      `No matching stateful entries found for ${REPLAY_TARGETS.map((t) => t.name).join(" or ")} in wire log.`,
    );
  }

  return results;
}

interface ParsedCliArgs {
  readonly filePath: string;
  readonly component?: ReplayTargetName | undefined;
  readonly path?: string | undefined;
  readonly requireAll: boolean;
}

function printUsage(): void {
  console.error(
    "Usage: pnpm verify:replay <wire-log.json> [--component TasksWorkspace|FilesWorkspace] [--path <instancePath>] [--require-all]",
  );
}

function parseCliArgs(argv: ReadonlyArray<string>): ParsedCliArgs {
  let filePath: string | undefined;
  let component: ReplayTargetName | undefined;
  let path: string | undefined;
  let requireAll = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--require-all") {
      requireAll = true;
      continue;
    }
    if (arg === "--component") {
      const value = argv[++i];
      if (value !== "TasksWorkspace" && value !== "FilesWorkspace") {
        throw new Error(
          `Invalid --component value "${value ?? ""}". Expected "TasksWorkspace" or "FilesWorkspace".`,
        );
      }
      component = value;
      continue;
    }
    if (arg === "--path") {
      const value = argv[++i];
      if (value === undefined || value.length === 0) {
        throw new Error("Missing value for --path.");
      }
      path = value;
      continue;
    }
    if (arg?.startsWith("-")) {
      throw new Error(`Unknown option: ${arg}`);
    }
    if (filePath === undefined && arg !== undefined) {
      filePath = arg;
      continue;
    }
    throw new Error(`Unexpected argument: ${arg ?? ""}`);
  }

  if (filePath === undefined) {
    throw new Error("Missing <wire-log.json> file path.");
  }

  return { filePath, component, path, requireAll };
}

function main(argv: ReadonlyArray<string>): number {
  let cli: ParsedCliArgs;
  try {
    cli = parseCliArgs(argv);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    printUsage();
    return 1;
  }

  try {
    const resolvedPath = resolve(process.cwd(), cli.filePath);
    const raw = readFileSync(resolvedPath, "utf8");
    const frames = parseWireLogText(raw);
    const results = replayDevToolsWireLog(frames, {
      component: cli.component,
      path: cli.path,
      requireAll: cli.requireAll,
    });

    const divergences = results.filter((entry) => entry.divergence !== undefined);
    for (const entry of results) {
      if (entry.divergence === undefined) {
        console.log(
          `[verify:replay] PASS ${entry.component} (${entry.path}) — replayed=${entry.replayed}, divergence: none`,
        );
      } else {
        console.error(
          `[verify:replay] FAIL ${entry.component} (${entry.path}) — divergence at seq #${entry.divergence.seq}:\n${JSON.stringify(
            {
              component: entry.component,
              path: entry.path,
              replayed: entry.replayed,
              divergence: entry.divergence,
            },
            null,
            2,
          )}`,
        );
      }
    }

    return divergences.length === 0 ? 0 : 1;
  } catch (error) {
    console.error(
      `[verify:replay] ERROR ${error instanceof Error ? error.message : String(error)}`,
    );
    return 1;
  }
}

const isDirectExecution =
  process.argv[1] !== undefined && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;

if (isDirectExecution) {
  process.exit(main(process.argv.slice(2)));
}

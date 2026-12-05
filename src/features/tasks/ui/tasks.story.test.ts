import * as Component from "@effect/ui/Component";
import * as Story from "@effect/ui/testing/Story";
import { describe, expect, it } from "@effect/vitest";
import * as Arbitrary from "effect/Arbitrary";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import {
  CreateTaskCommand,
  DeleteTaskCommand,
  InvalidateTasksQueryCommand,
  NotifyTasksToastCommand,
  SyncTasksCacheCommand,
  TasksApiError,
  ToggleTaskCommand,
} from "#features/tasks/api/tasks";
import { applyOptimisticView } from "#features/tasks/model/optimistic";
import {
  isOptimisticTaskId,
  resolveEffectiveTasksParams,
  type TaskItem,
  type TaskListPage,
  tasksParamsKey,
} from "#features/tasks/model/schema";
import {
  TasksWorkspaceMessage,
  TasksWorkspaceModel,
  TasksWorkspaceNoDeps,
  type TasksWorkspaceProps,
} from "#features/tasks/ui/tasks-workspace";
import { FormFocusInvalid } from "#shared/ui/form";
import { TEST_USER_SESSION } from "#test/fakes/app-layer";

const BASE_PROPS: TasksWorkspaceProps = {
  user: TEST_USER_SESSION.user,
};
const PARAMS_KEY = tasksParamsKey(resolveEffectiveTasksParams(BASE_PROPS, BASE_PROPS.user));

const TASK_1: TaskItem = {
  id: "550e8400-e29b-41d4-a716-446655440001",
  name: "Task One",
  done: false,
  userId: TEST_USER_SESSION.user.id,
  createdAt: "2026-01-15T10:00:00.000Z",
  updatedAt: "2026-01-15T10:00:00.000Z",
};

const TASK_2: TaskItem = {
  id: "550e8400-e29b-41d4-a716-446655440002",
  name: "Task Two",
  done: false,
  userId: TEST_USER_SESSION.user.id,
  createdAt: "2026-01-15T09:00:00.000Z",
  updatedAt: "2026-01-15T09:00:00.000Z",
};

const TASK_1_TOGGLED: TaskItem = {
  ...TASK_1,
  done: true,
  updatedAt: "2026-01-15T10:05:00.000Z",
};

const TASK_CREATED: TaskItem = {
  id: "550e8400-e29b-41d4-a716-446655440099",
  name: "Created Task",
  done: false,
  userId: TEST_USER_SESSION.user.id,
  createdAt: "2026-01-15T10:06:00.000Z",
  updatedAt: "2026-01-15T10:06:00.000Z",
};

const TASK_REMOTE: TaskItem = {
  id: "550e8400-e29b-41d4-a716-446655440077",
  name: "Remote SSE Task",
  done: false,
  userId: TEST_USER_SESSION.user.id,
  createdAt: "2026-01-15T10:02:00.000Z",
  updatedAt: "2026-01-15T10:02:00.000Z",
};

const PAGE_INITIAL: TaskListPage = {
  data: [TASK_1, TASK_2],
  meta: { nextCursor: null, hasMore: false },
};

const PAGE_SSE_WITH_REMOTE: TaskListPage = {
  data: [TASK_REMOTE, TASK_1, TASK_2],
  meta: { nextCursor: null, hasMore: false },
};

const SERVER_500 = new TasksApiError({
  code: "INTERNAL_SERVER_ERROR",
  message: "Server error",
  status: 500,
  requestId: "req-story-500",
});

function assertTasksLedgerInvariants(model: TasksWorkspaceModel) {
  // 1. Model MUST remain strictly Schema-serializable at every single step
  const encoded = Schema.encodeSync(TasksWorkspaceModel)(model);
  const decoded = Schema.decodeSync(TasksWorkspaceModel)(encoded);
  expect(decoded).toEqual(model);

  // 2. When pendingMutations drains to 0, settledInBatch and bufferedSnapshot MUST be empty
  if (model.ledger.pendingMutations.length === 0) {
    expect(model.ledger.settledInBatch).toEqual([]);
    expect(Option.isNone(model.ledger.bufferedSnapshot)).toBe(true);
  }

  // 3. Delete deduplication: NEVER more than one pending Delete per taskId
  const pendingDeleteIds = model.ledger.pendingMutations
    .filter((m): m is Extract<typeof m, { readonly _tag: "Delete" }> => m._tag === "Delete")
    .map((m) => m.taskId);
  expect(new Set(pendingDeleteIds).size).toBe(pendingDeleteIds.length);

  // 4. Visible projection NEVER introduces duplicate IDs beyond basePage, and NEVER leaks optimistic-* IDs after creates settle
  const view = applyOptimisticView(model.ledger);
  if (view !== null) {
    const ids = view.data.map((t) => t.id);
    const baseIds = model.ledger.basePage?.data.map((t) => t.id) ?? [];
    if (new Set(baseIds).size === baseIds.length) {
      expect(new Set(ids).size).toBe(ids.length);
    }
    const hasPendingCreate = model.ledger.pendingMutations.some((m) => m._tag === "Create");
    const baseHasOptimistic = baseIds.some(isOptimisticTaskId);
    if (!hasPendingCreate && !baseHasOptimistic) {
      expect(ids.some(isOptimisticTaskId)).toBe(false);
    }
  }
}

describe("TasksWorkspaceNoDeps state-space verification (Story.explore & Story.check)", () => {
  it("exhaustively proves optimistic ledger, SSE buffering, and delete dedup via Story.explore", () => {
    const explored = Story.explore(TasksWorkspaceNoDeps, BASE_PROPS, {
      depth: 4,
      states: 20_000,
      messages: [
        TasksWorkspaceMessage.SyncedTasksQuery({ page: PAGE_INITIAL }),
        TasksWorkspaceMessage.LiveSnapshotReceived({
          paramsKey: PARAMS_KEY,
          kind: "init",
          page: PAGE_INITIAL,
        }),
        TasksWorkspaceMessage.LiveSnapshotReceived({
          paramsKey: PARAMS_KEY,
          kind: "update",
          page: PAGE_SSE_WITH_REMOTE,
        }),
        TasksWorkspaceMessage.UpdatedTaskName({ value: "Created Task" }),
        TasksWorkspaceMessage.SubmittedCreateTask(),
        TasksWorkspaceMessage.ClickedToggleTask({ taskId: TASK_1.id, nextDone: true }),
        TasksWorkspaceMessage.ClickedDeleteTask({ taskId: TASK_2.id }),
        TasksWorkspaceMessage.LiveReconnecting({
          paramsKey: PARAMS_KEY,
          message: "Reconnecting",
          attempt: 1,
        }),
      ],
      commands: [
        [
          CreateTaskCommand,
          {
            success: (args) => [{ ...TASK_CREATED, id: `server-${args.tempId}` }],
            error: [SERVER_500],
          },
        ],
        [
          ToggleTaskCommand,
          {
            success: (args) => [{ ...TASK_1_TOGGLED, id: args.taskId, done: args.done }],
            error: [SERVER_500],
          },
        ],
        [
          DeleteTaskCommand,
          {
            success: [undefined],
            error: [SERVER_500],
          },
        ],
        [SyncTasksCacheCommand, { success: [Component.noop] }],
        [InvalidateTasksQueryCommand, { success: [Component.noop] }],
        [NotifyTasksToastCommand, { success: [Component.noop] }],
        [FormFocusInvalid, { success: [Component.noop] }],
      ],
      transition: ({ before, message, after }) => {
        // Incoming SSE snapshot while mutations are pending MUST buffer without mutating basePage
        if (
          message._tag === "LiveSnapshotReceived" &&
          message.paramsKey === PARAMS_KEY &&
          before.ledger.pendingMutations.length > 0
        ) {
          expect(after.ledger.basePage).toEqual(before.ledger.basePage);
          expect(Option.isSome(after.ledger.bufferedSnapshot)).toBe(true);
        }
      },
      invariant: (story) => {
        assertTasksLedgerInvariants(story.model);
      },
    });

    expect(explored.states).toBeGreaterThan(25);
  });

  it.effect(
    "verifies randomized interleavings of concurrent mutations, rollbacks, SSE frames, and disconnects via Story.check",
    () =>
      Story.check(TasksWorkspaceNoDeps, BASE_PROPS, {
        runs: 80,
        messages: Arbitrary.schema(
          Schema.Literals([
            "syncQuery",
            "liveInit",
            "liveUpdateRemote",
            "typeName",
            "submitCreate",
            "toggleT1True",
            "toggleT1False",
            "deleteT2",
            "liveReconnect",
            "liveWarning",
            "liveFatal",
            "clickReconnect",
          ]),
        ).pipe(
          Arbitrary.map((kind) => {
            switch (kind) {
              case "syncQuery":
                return TasksWorkspaceMessage.SyncedTasksQuery({ page: PAGE_INITIAL });
              case "liveInit":
                return TasksWorkspaceMessage.LiveSnapshotReceived({
                  paramsKey: PARAMS_KEY,
                  kind: "init",
                  page: PAGE_INITIAL,
                });
              case "liveUpdateRemote":
                return TasksWorkspaceMessage.LiveSnapshotReceived({
                  paramsKey: PARAMS_KEY,
                  kind: "update",
                  page: PAGE_SSE_WITH_REMOTE,
                });
              case "typeName":
                return TasksWorkspaceMessage.UpdatedTaskName({ value: "Created Task" });
              case "submitCreate":
                return TasksWorkspaceMessage.SubmittedCreateTask();
              case "toggleT1True":
                return TasksWorkspaceMessage.ClickedToggleTask({
                  taskId: TASK_1.id,
                  nextDone: true,
                });
              case "toggleT1False":
                return TasksWorkspaceMessage.ClickedToggleTask({
                  taskId: TASK_1.id,
                  nextDone: false,
                });
              case "deleteT2":
                return TasksWorkspaceMessage.ClickedDeleteTask({ taskId: TASK_2.id });
              case "liveReconnect":
                return TasksWorkspaceMessage.LiveReconnecting({
                  paramsKey: PARAMS_KEY,
                  message: "Reconnecting",
                  attempt: 1,
                });
              case "liveWarning":
                return TasksWorkspaceMessage.LiveStreamWarning({
                  paramsKey: PARAMS_KEY,
                  code: "SCHEMA_DECODE_ERROR",
                  message: "Malformed frame",
                });
              case "liveFatal":
                return TasksWorkspaceMessage.LiveStreamFatal({
                  paramsKey: PARAMS_KEY,
                  error: new TasksApiError({
                    code: "FORBIDDEN",
                    message: "Denied",
                    status: 403,
                  }),
                });
              default:
                return TasksWorkspaceMessage.ClickedReconnect();
            }
          }),
        ),
        commands: [
          [
            CreateTaskCommand,
            {
              success: (args) =>
                Arbitrary.Constant({ ...TASK_CREATED, id: `server-${args.tempId}` }),
              error: Arbitrary.Constant(SERVER_500),
            },
          ],
          [
            ToggleTaskCommand,
            {
              success: (args) =>
                Arbitrary.Constant({ ...TASK_1_TOGGLED, id: args.taskId, done: args.done }),
              error: Arbitrary.Constant(SERVER_500),
            },
          ],
          [
            DeleteTaskCommand,
            {
              success: Arbitrary.Constant(undefined),
              error: Arbitrary.Constant(SERVER_500),
            },
          ],
          [SyncTasksCacheCommand, { success: Arbitrary.Constant(Component.noop) }],
          [InvalidateTasksQueryCommand, { success: Arbitrary.Constant(Component.noop) }],
          [NotifyTasksToastCommand, { success: Arbitrary.Constant(Component.noop) }],
          [FormFocusInvalid, { success: Arbitrary.Constant(Component.noop) }],
        ],
        invariant: (story) => {
          assertTasksLedgerInvariants(story.model);
        },
      }),
  );

  it.effect(
    "issues SyncTasksCacheCommand without InvalidateTasksQueryCommand when connected, and falls back to InvalidateTasksQueryCommand when disconnected",
    () =>
      Effect.gen(function* () {
        const s = yield* Story.make(TasksWorkspaceNoDeps, BASE_PROPS);
        s.loaded("tasks", PAGE_INITIAL);

        // Connected via SSE init (identical to loaded query -> no redundant SyncTasksCacheCommand)
        s.send(
          TasksWorkspaceMessage.LiveSnapshotReceived({
            paramsKey: PARAMS_KEY,
            kind: "init",
            page: PAGE_INITIAL,
          }),
        );
        expect(s.model.liveStatus).toBe("connected");

        // Toggle while connected + receive stale SSE mid-flight -> buffers and reconciles via SyncTasksCacheCommand ONLY (zero InvalidateTasksQueryCommand!)
        s.send(TasksWorkspaceMessage.ClickedToggleTask({ taskId: TASK_1.id, nextDone: true }))
          .keepPending(ToggleTaskCommand)
          .send(
            TasksWorkspaceMessage.LiveSnapshotReceived({
              paramsKey: PARAMS_KEY,
              kind: "update",
              page: PAGE_SSE_WITH_REMOTE,
            }),
          );
        expect(Option.isSome(s.model.ledger.bufferedSnapshot)).toBe(true);

        s.resolve(ToggleTaskCommand, TASK_1_TOGGLED)
          .expectExact(
            SyncTasksCacheCommand.make({
              params: { scope: "own" },
              page: {
                data: [TASK_REMOTE, TASK_1_TOGGLED, TASK_2],
                meta: { nextCursor: null, hasMore: false },
              },
            }),
          )
          .resolve(SyncTasksCacheCommand, Component.noop);

        // Disconnect via fatal 403 -> next mutation settlement MUST fall back to InvalidateTasksQueryCommand
        s.send(
          TasksWorkspaceMessage.LiveStreamFatal({
            paramsKey: PARAMS_KEY,
            error: new TasksApiError({ code: "FORBIDDEN", message: "Denied", status: 403 }),
          }),
        );
        expect(s.model.liveStatus).toBe("error");

        s.send(TasksWorkspaceMessage.ClickedDeleteTask({ taskId: TASK_2.id }))
          .resolve(DeleteTaskCommand, undefined)
          .resolve(SyncTasksCacheCommand, Component.noop)
          .expectExact(InvalidateTasksQueryCommand.make({ params: { scope: "own" } }))
          .resolve(InvalidateTasksQueryCommand, Component.noop);
      }).pipe(Effect.scoped),
  );
});

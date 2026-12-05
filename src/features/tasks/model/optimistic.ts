import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import {
  type TaskItem,
  TaskItemSchema,
  type TaskListPage,
  TaskListPageSchema,
  type TasksQueryParams,
} from "#features/tasks/model/schema";

export const PendingCreateMutationSchema = Schema.Struct({
  _tag: Schema.Literal("Create"),
  tempId: Schema.String,
  task: TaskItemSchema,
  shouldPrepend: Schema.Boolean,
});

export const PendingToggleMutationSchema = Schema.Struct({
  _tag: Schema.Literal("Toggle"),
  mutationId: Schema.String,
  taskId: Schema.String,
  targetDone: Schema.Boolean,
});

export const PendingDeleteMutationSchema = Schema.Struct({
  _tag: Schema.Literal("Delete"),
  mutationId: Schema.String,
  taskId: Schema.String,
});

export const PendingMutationSchema = Schema.Union([
  PendingCreateMutationSchema,
  PendingToggleMutationSchema,
  PendingDeleteMutationSchema,
]);
export type PendingMutation = typeof PendingMutationSchema.Type;

export const SettledCreatedMutationSchema = Schema.Struct({
  _tag: Schema.Literal("Created"),
  tempId: Schema.String,
  task: TaskItemSchema,
  shouldPrepend: Schema.Boolean,
});

export const SettledToggledMutationSchema = Schema.Struct({
  _tag: Schema.Literal("Toggled"),
  task: TaskItemSchema,
});

export const SettledDeletedMutationSchema = Schema.Struct({
  _tag: Schema.Literal("Deleted"),
  taskId: Schema.String,
});

export const SettledMutationSchema = Schema.Union([
  SettledCreatedMutationSchema,
  SettledToggledMutationSchema,
  SettledDeletedMutationSchema,
]);
export type SettledMutation = typeof SettledMutationSchema.Type;

export const OptimisticLedgerSchema = Schema.Struct({
  basePage: Schema.NullOr(TaskListPageSchema),
  pendingMutations: Schema.Array(PendingMutationSchema),
  settledInBatch: Schema.Array(SettledMutationSchema),
  bufferedSnapshot: Schema.Option(TaskListPageSchema),
});
export type OptimisticLedger = typeof OptimisticLedgerSchema.Type;

export interface LedgerMutationSettlement {
  readonly ledger: OptimisticLedger;
  readonly commitPage: Option.Option<TaskListPage>;
  readonly drained: boolean;
  readonly hadBufferedSnapshot: boolean;
  readonly hadSucceededInBatch: boolean;
}

export interface LedgerSseReceipt {
  readonly ledger: OptimisticLedger;
  readonly commitPage: Option.Option<TaskListPage>;
  readonly buffered: boolean;
}

export function emptyOptimisticLedger(): OptimisticLedger {
  return {
    basePage: null,
    pendingMutations: [],
    settledInBatch: [],
    bufferedSnapshot: Option.none(),
  };
}

/**
 * Determines whether a newly created task should prepend into the visible list (`ADR-0004`):
 * true only on page 1 (`cursor === undefined`) when `userId` is unset or matches the acting user.
 */
export function shouldPrependOptimisticCreate(
  params: TasksQueryParams,
  sessionUserId: string | undefined,
): boolean {
  if (params.cursor !== undefined) {
    return false;
  }
  return (
    params.userId === undefined || (sessionUserId !== undefined && params.userId === sessionUserId)
  );
}

export function hasPendingDelete(ledger: OptimisticLedger, taskId: string): boolean {
  return ledger.pendingMutations.some((m) => m._tag === "Delete" && m.taskId === taskId);
}

function isNewerOrEqualTimestamp(candidate: string, existing: string): boolean {
  const candidateMs = Date.parse(candidate);
  const existingMs = Date.parse(existing);
  if (!Number.isNaN(candidateMs) && !Number.isNaN(existingMs)) {
    return candidateMs >= existingMs;
  }
  return candidate >= existing;
}

function isStrictlyNewerTimestamp(candidate: string, existing: string): boolean {
  const candidateMs = Date.parse(candidate);
  const existingMs = Date.parse(existing);
  if (!Number.isNaN(candidateMs) && !Number.isNaN(existingMs)) {
    return candidateMs > existingMs;
  }
  return candidate > existing;
}

function applySettledList(
  baseItems: ReadonlyArray<TaskItem>,
  settled: ReadonlyArray<SettledMutation>,
): ReadonlyArray<TaskItem> {
  let items = [...baseItems];

  for (const entry of settled) {
    switch (entry._tag) {
      case "Created": {
        if (!entry.shouldPrepend) {
          break;
        }
        const existingIndex = items.findIndex((t) => t.id === entry.task.id);
        const existing = existingIndex === -1 ? undefined : items[existingIndex];
        if (existing === undefined) {
          items = [entry.task, ...items];
        } else if (isNewerOrEqualTimestamp(entry.task.updatedAt, existing.updatedAt)) {
          items[existingIndex] = entry.task;
        }
        break;
      }
      case "Toggled": {
        items = items.map((item) =>
          item.id === entry.task.id && isNewerOrEqualTimestamp(entry.task.updatedAt, item.updatedAt)
            ? entry.task
            : item,
        );
        break;
      }
      case "Deleted": {
        items = items.filter((item) => item.id !== entry.taskId);
        break;
      }
    }
  }

  return items;
}

/**
 * Pure reconciler executed when `pendingMutations` drains to `0` and an SSE snapshot
 * arrived mid-batch (`ADR-0004`):
 * - Omits batch-deleted task IDs
 * - Keeps batch-toggled rows when their `updatedAt` is strictly newer than the buffered row
 * - Preserves batch-created server IDs (`shouldPrepend === true`) missing from an earlier buffered frame
 */
export function reconcileBufferedSnapshot(
  buffered: TaskListPage,
  settledInBatch: ReadonlyArray<SettledMutation>,
): TaskListPage {
  const deletedIds = new Set<string>();
  const latestToggleById = new Map<string, TaskItem>();
  const createdToPreserve: Array<TaskItem> = [];

  for (const entry of settledInBatch) {
    switch (entry._tag) {
      case "Deleted":
        deletedIds.add(entry.taskId);
        latestToggleById.delete(entry.taskId);
        break;
      case "Toggled": {
        if (deletedIds.has(entry.task.id)) {
          break;
        }
        const prev = latestToggleById.get(entry.task.id);
        if (prev === undefined || isNewerOrEqualTimestamp(entry.task.updatedAt, prev.updatedAt)) {
          latestToggleById.set(entry.task.id, entry.task);
        }
        break;
      }
      case "Created": {
        if (entry.shouldPrepend && !deletedIds.has(entry.task.id)) {
          createdToPreserve.push(entry.task);
        }
        break;
      }
    }
  }

  let items = buffered.data
    .filter((item) => !deletedIds.has(item.id))
    .map((item) => {
      const toggled = latestToggleById.get(item.id);
      if (toggled !== undefined && isStrictlyNewerTimestamp(toggled.updatedAt, item.updatedAt)) {
        return toggled;
      }
      return item;
    });

  for (const created of createdToPreserve) {
    if (deletedIds.has(created.id)) {
      continue;
    }
    const existingIndex = items.findIndex((item) => item.id === created.id);
    const existing = existingIndex === -1 ? undefined : items[existingIndex];
    if (existing === undefined) {
      const toggled = latestToggleById.get(created.id);
      const effectiveCreated =
        toggled !== undefined && isNewerOrEqualTimestamp(toggled.updatedAt, created.updatedAt)
          ? toggled
          : created;
      items = [effectiveCreated, ...items];
    } else if (isStrictlyNewerTimestamp(created.updatedAt, existing.updatedAt)) {
      items[existingIndex] = created;
    }
  }

  return {
    data: items,
    meta: buffered.meta,
  };
}

/**
 * Pure projection computing the currently visible `TaskListPage` from
 * `basePage` + `settledInBatch` + `pendingMutations`.
 */
export function applyOptimisticView(ledger: OptimisticLedger): TaskListPage | null {
  if (ledger.basePage === null) {
    return null;
  }

  let items = [...applySettledList(ledger.basePage.data, ledger.settledInBatch)];

  for (const pending of ledger.pendingMutations) {
    switch (pending._tag) {
      case "Create": {
        if (pending.shouldPrepend && !items.some((item) => item.id === pending.tempId)) {
          items = [pending.task, ...items];
        }
        break;
      }
      case "Toggle": {
        items = items.map((item) =>
          item.id === pending.taskId ? { ...item, done: pending.targetDone } : item,
        );
        break;
      }
      case "Delete": {
        items = items.filter((item) => item.id !== pending.taskId);
        break;
      }
    }
  }

  return {
    data: items,
    meta: ledger.basePage.meta,
  };
}

/**
 * Records a REST `TasksListQuery` snapshot without clobbering in-flight optimistic mutations.
 */
export function receiveQueryPage(ledger: OptimisticLedger, page: TaskListPage): OptimisticLedger {
  if (ledger.pendingMutations.length > 0) {
    return ledger.basePage === null ? { ...ledger, basePage: page } : ledger;
  }
  return {
    basePage: page,
    pendingMutations: [],
    settledInBatch: [],
    bufferedSnapshot: Option.none(),
  };
}

/**
 * Handles an incoming SSE `init` or `update` snapshot (`ADR-0004`):
 * - While `pendingMutations.length > 0`, buffers the snapshot without mutating the visible list.
 * - Otherwise commits immediately and returns `commitPage = Option.some(snapshot)`.
 */
export function receiveSseSnapshot(
  ledger: OptimisticLedger,
  snapshot: TaskListPage,
): LedgerSseReceipt {
  if (ledger.pendingMutations.length > 0) {
    return {
      ledger: {
        ...ledger,
        bufferedSnapshot: Option.some(snapshot),
      },
      commitPage: Option.none(),
      buffered: true,
    };
  }
  return {
    ledger: {
      basePage: snapshot,
      pendingMutations: [],
      settledInBatch: [],
      bufferedSnapshot: Option.none(),
    },
    commitPage: Option.some(snapshot),
    buffered: false,
  };
}

export function enqueueCreate(
  ledger: OptimisticLedger,
  input: {
    readonly tempId: string;
    readonly task: TaskItem;
    readonly shouldPrepend: boolean;
  },
): OptimisticLedger {
  return {
    ...ledger,
    pendingMutations: [
      ...ledger.pendingMutations,
      {
        _tag: "Create",
        tempId: input.tempId,
        task: input.task,
        shouldPrepend: input.shouldPrepend,
      },
    ],
  };
}

export function enqueueToggle(
  ledger: OptimisticLedger,
  input: {
    readonly mutationId: string;
    readonly taskId: string;
    readonly targetDone: boolean;
  },
): OptimisticLedger {
  return {
    ...ledger,
    pendingMutations: [
      ...ledger.pendingMutations,
      {
        _tag: "Toggle",
        mutationId: input.mutationId,
        taskId: input.taskId,
        targetDone: input.targetDone,
      },
    ],
  };
}

export function enqueueDelete(
  ledger: OptimisticLedger,
  input: {
    readonly mutationId: string;
    readonly taskId: string;
  },
): OptimisticLedger {
  if (hasPendingDelete(ledger, input.taskId)) {
    return ledger;
  }
  return {
    ...ledger,
    pendingMutations: [
      ...ledger.pendingMutations,
      {
        _tag: "Delete",
        mutationId: input.mutationId,
        taskId: input.taskId,
      },
    ],
  };
}

function finalizeSettlement(
  ledger: OptimisticLedger,
  nextPending: ReadonlyArray<PendingMutation>,
  nextSettled: ReadonlyArray<SettledMutation>,
): LedgerMutationSettlement {
  if (nextPending.length > 0) {
    return {
      ledger: {
        ...ledger,
        pendingMutations: nextPending,
        settledInBatch: nextSettled,
      },
      commitPage: Option.none(),
      drained: false,
      hadBufferedSnapshot: Option.isSome(ledger.bufferedSnapshot),
      hadSucceededInBatch: nextSettled.length > 0,
    };
  }

  const hadSucceededInBatch = nextSettled.length > 0;
  if (Option.isSome(ledger.bufferedSnapshot)) {
    const reconciled = reconcileBufferedSnapshot(ledger.bufferedSnapshot.value, nextSettled);
    return {
      ledger: {
        basePage: reconciled,
        pendingMutations: [],
        settledInBatch: [],
        bufferedSnapshot: Option.none(),
      },
      commitPage: Option.some(reconciled),
      drained: true,
      hadBufferedSnapshot: true,
      hadSucceededInBatch,
    };
  }

  const nextBase: TaskListPage | null =
    ledger.basePage === null
      ? null
      : {
          data: applySettledList(ledger.basePage.data, nextSettled),
          meta: ledger.basePage.meta,
        };

  return {
    ledger: {
      basePage: nextBase,
      pendingMutations: [],
      settledInBatch: [],
      bufferedSnapshot: Option.none(),
    },
    commitPage: nextBase !== null ? Option.some(nextBase) : Option.none(),
    drained: true,
    hadBufferedSnapshot: false,
    hadSucceededInBatch,
  };
}

function noopSettlement(ledger: OptimisticLedger): LedgerMutationSettlement {
  return {
    ledger,
    commitPage: Option.none(),
    drained: false,
    hadBufferedSnapshot: false,
    hadSucceededInBatch: false,
  };
}

export function settleCreateSuccess(
  ledger: OptimisticLedger,
  tempId: string,
  createdTask: TaskItem,
): LedgerMutationSettlement {
  const matched = ledger.pendingMutations.find(
    (m): m is Extract<PendingMutation, { readonly _tag: "Create" }> =>
      m._tag === "Create" && m.tempId === tempId,
  );
  if (matched === undefined) {
    return noopSettlement(ledger);
  }
  const nextPending = ledger.pendingMutations.filter(
    (m) => !(m._tag === "Create" && m.tempId === tempId),
  );
  const nextSettled: ReadonlyArray<SettledMutation> = [
    ...ledger.settledInBatch,
    {
      _tag: "Created",
      tempId,
      task: createdTask,
      shouldPrepend: matched.shouldPrepend,
    },
  ];

  return finalizeSettlement(ledger, nextPending, nextSettled);
}

export function settleCreateFailure(
  ledger: OptimisticLedger,
  tempId: string,
): LedgerMutationSettlement {
  const existed = ledger.pendingMutations.some((m) => m._tag === "Create" && m.tempId === tempId);
  if (!existed) {
    return noopSettlement(ledger);
  }
  const nextPending = ledger.pendingMutations.filter(
    (m) => !(m._tag === "Create" && m.tempId === tempId),
  );
  return finalizeSettlement(ledger, nextPending, ledger.settledInBatch);
}

export function settleToggleSuccess(
  ledger: OptimisticLedger,
  mutationId: string,
  updatedTask: TaskItem,
): LedgerMutationSettlement {
  const existed = ledger.pendingMutations.some(
    (m) => m._tag === "Toggle" && m.mutationId === mutationId,
  );
  if (!existed) {
    return noopSettlement(ledger);
  }
  const nextPending = ledger.pendingMutations.filter(
    (m) => !(m._tag === "Toggle" && m.mutationId === mutationId),
  );
  const nextSettled: ReadonlyArray<SettledMutation> = [
    ...ledger.settledInBatch,
    { _tag: "Toggled", task: updatedTask },
  ];

  return finalizeSettlement(ledger, nextPending, nextSettled);
}

export function settleToggleFailure(
  ledger: OptimisticLedger,
  mutationId: string,
): LedgerMutationSettlement {
  const existed = ledger.pendingMutations.some(
    (m) => m._tag === "Toggle" && m.mutationId === mutationId,
  );
  if (!existed) {
    return noopSettlement(ledger);
  }
  const nextPending = ledger.pendingMutations.filter(
    (m) => !(m._tag === "Toggle" && m.mutationId === mutationId),
  );
  return finalizeSettlement(ledger, nextPending, ledger.settledInBatch);
}

export function settleDeleteSuccess(
  ledger: OptimisticLedger,
  mutationId: string,
): LedgerMutationSettlement {
  const matched = ledger.pendingMutations.find(
    (m): m is Extract<PendingMutation, { readonly _tag: "Delete" }> =>
      m._tag === "Delete" && m.mutationId === mutationId,
  );
  if (matched === undefined) {
    return noopSettlement(ledger);
  }
  const nextPending = ledger.pendingMutations.filter(
    (m) => !(m._tag === "Delete" && m.mutationId === mutationId),
  );
  const nextSettled: ReadonlyArray<SettledMutation> = [
    ...ledger.settledInBatch,
    { _tag: "Deleted", taskId: matched.taskId },
  ];

  return finalizeSettlement(ledger, nextPending, nextSettled);
}

export function settleDeleteFailure(
  ledger: OptimisticLedger,
  mutationId: string,
): LedgerMutationSettlement {
  const existed = ledger.pendingMutations.some(
    (m) => m._tag === "Delete" && m.mutationId === mutationId,
  );
  if (!existed) {
    return noopSettlement(ledger);
  }
  const nextPending = ledger.pendingMutations.filter(
    (m) => !(m._tag === "Delete" && m.mutationId === mutationId),
  );
  return finalizeSettlement(ledger, nextPending, ledger.settledInBatch);
}

/**
 * Clears in-flight optimistic overlay, settled batch, and buffered SSE snapshot when
 * `{ cursor, limit, scope, userId }` changes (`ADR-0004`).
 */
export function resetLedgerForParamsChange(ledger: OptimisticLedger): OptimisticLedger {
  return {
    basePage: ledger.basePage,
    pendingMutations: [],
    settledInBatch: [],
    bufferedSnapshot: Option.none(),
  };
}

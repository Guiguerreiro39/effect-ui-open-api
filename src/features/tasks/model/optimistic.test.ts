import { describe, expect, it } from "@effect/vitest";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import {
  applyOptimisticView,
  emptyOptimisticLedger,
  enqueueCreate,
  enqueueDelete,
  enqueueToggle,
  hasPendingDelete,
  OptimisticLedgerSchema,
  receiveQueryPage,
  receiveSseSnapshot,
  reconcileBufferedSnapshot,
  resetLedgerForParamsChange,
  settleCreateFailure,
  settleCreateSuccess,
  settleDeleteFailure,
  settleDeleteSuccess,
  settleToggleFailure,
  settleToggleSuccess,
  shouldPrependOptimisticCreate,
} from "#features/tasks/model/optimistic";
import {
  filterTasksByStatus,
  formatShortUserId,
  isOptimisticTaskId,
  resolveEffectiveTasksParams,
  type TaskItem,
  type TaskListPage,
} from "#features/tasks/model/schema";
import { CreateTaskValidation } from "#features/tasks/model/validation";

const makeTask = (overrides: Partial<TaskItem> & { readonly id: string }): TaskItem => ({
  id: overrides.id,
  name: overrides.name ?? `Task ${overrides.id}`,
  done: overrides.done ?? false,
  userId: overrides.userId ?? "user_ada_1",
  createdAt: overrides.createdAt ?? "2026-01-15T10:00:00.000Z",
  updatedAt: overrides.updatedAt ?? "2026-01-15T10:00:00.000Z",
});

const makePage = (
  data: ReadonlyArray<TaskItem>,
  meta: { readonly nextCursor?: string | null; readonly hasMore?: boolean } = {},
): TaskListPage => ({
  data,
  meta: {
    nextCursor: meta.nextCursor ?? null,
    hasMore: meta.hasMore ?? false,
  },
});

describe("tasks model helpers & validation", () => {
  it("clamps non-admin scope=all and foreign userId while allowing admin scope and drill-down", () => {
    const standardUser = { id: "user_ada_1", role: "user" };
    const adminUser = { id: "user_grace_admin", role: "admin" };

    expect(
      resolveEffectiveTasksParams(
        { scope: "all", userId: "user_other_2", cursor: "cur_1", limit: 20 },
        standardUser,
      ),
    ).toEqual({
      scope: "own",
      cursor: "cur_1",
      limit: 20,
    });

    expect(
      resolveEffectiveTasksParams(
        { scope: "all", userId: "user_ada_1", cursor: "cur_1", limit: 20 },
        adminUser,
      ),
    ).toEqual({
      scope: "all",
      userId: "user_ada_1",
      cursor: "cur_1",
      limit: 20,
    });

    // Null/unknown role fails closed to own
    expect(resolveEffectiveTasksParams({ scope: "all", userId: "u1" }, null)).toEqual({
      scope: "own",
    });
  });

  it("filters tasks client-side by status without mutating input", () => {
    const t1 = makeTask({ id: "t1", done: false });
    const t2 = makeTask({ id: "t2", done: true });
    expect(filterTasksByStatus([t1, t2], "all")).toEqual([t1, t2]);
    expect(filterTasksByStatus([t1, t2], "active")).toEqual([t1]);
    expect(filterTasksByStatus([t1, t2], "completed")).toEqual([t2]);
  });

  it("validates task creation name (1..500 trimmed code points)", () => {
    const emptyState = CreateTaskValidation.submit(CreateTaskValidation.init({ name: "   " }));
    expect(Option.isNone(CreateTaskValidation.validate(emptyState).value)).toBe(true);

    const tooLong = CreateTaskValidation.submit(
      CreateTaskValidation.init({ name: "a".repeat(501) }),
    );
    expect(Option.isNone(CreateTaskValidation.validate(tooLong).value)).toBe(true);

    const valid = CreateTaskValidation.submit(
      CreateTaskValidation.init({ name: "  Ship realtime SSE  " }),
    );
    expect(Option.isSome(CreateTaskValidation.validate(valid).value)).toBe(true);
  });

  it("identifies optimistic IDs and formats short user IDs", () => {
    expect(isOptimisticTaskId("optimistic-1234")).toBe(true);
    expect(isOptimisticTaskId("550e8400-e29b-41d4-a716-446655440000")).toBe(false);
    expect(formatShortUserId("user_very_long_identifier")).toBe("user_ver…");
    expect(formatShortUserId("short_id")).toBe("short_id");
  });
});

describe("pure TEA optimistic ledger & SSE reconciler (ADR-0004)", () => {
  it("prepends optimistic creates only on page 1 when userId is undefined or matches session user", () => {
    expect(shouldPrependOptimisticCreate({ scope: "own" }, "user_ada_1")).toBe(true);
    expect(shouldPrependOptimisticCreate({ scope: "all" }, "user_ada_1")).toBe(true);
    expect(
      shouldPrependOptimisticCreate({ scope: "all", userId: "user_ada_1" }, "user_ada_1"),
    ).toBe(true);
    expect(
      shouldPrependOptimisticCreate({ scope: "all", userId: "user_other" }, "user_ada_1"),
    ).toBe(false);
    expect(shouldPrependOptimisticCreate({ scope: "own", cursor: "page-2" }, "user_ada_1")).toBe(
      false,
    );
  });

  it("handles concurrent creates with surgical rollback of only the failed mutation", () => {
    const existing = makeTask({ id: "t-existing" });
    let ledger = receiveQueryPage(emptyOptimisticLedger(), makePage([existing]));

    const tempA = makeTask({ id: "optimistic-a", name: "First" });
    const tempB = makeTask({ id: "optimistic-b", name: "Second" });
    ledger = enqueueCreate(ledger, { tempId: "optimistic-a", task: tempA, shouldPrepend: true });
    ledger = enqueueCreate(ledger, { tempId: "optimistic-b", task: tempB, shouldPrepend: true });

    expect(applyOptimisticView(ledger)?.data.map((t) => t.id)).toEqual([
      "optimistic-b",
      "optimistic-a",
      "t-existing",
    ]);

    // First create fails -> surgical rollback removes only optimistic-a; optimistic-b stays!
    const afterFailA = settleCreateFailure(ledger, "optimistic-a");
    ledger = afterFailA.ledger;
    expect(afterFailA.drained).toBe(false);
    expect(applyOptimisticView(ledger)?.data.map((t) => t.id)).toEqual([
      "optimistic-b",
      "t-existing",
    ]);

    // Second create succeeds -> replaces optimistic-b with real server ID and drains
    const realB = makeTask({ id: "server-b", name: "Second" });
    const afterSuccessB = settleCreateSuccess(ledger, "optimistic-b", realB);
    ledger = afterSuccessB.ledger;
    expect(afterSuccessB.drained).toBe(true);
    expect(applyOptimisticView(ledger)?.data.map((t) => t.id)).toEqual(["server-b", "t-existing"]);
  });

  it("queues rapid toggles per task ID and rolls back a second failed toggle to the first succeeded server state", () => {
    const initial = makeTask({ id: "t1", done: false, updatedAt: "2026-01-15T10:00:00.000Z" });
    let ledger = receiveQueryPage(emptyOptimisticLedger(), makePage([initial]));

    ledger = enqueueToggle(ledger, { mutationId: "m1", taskId: "t1", targetDone: true });
    ledger = enqueueToggle(ledger, { mutationId: "m2", taskId: "t1", targetDone: false });

    // Optimistic view reflects latest queued intent (false)
    expect(applyOptimisticView(ledger)?.data[0]?.done).toBe(false);

    // First toggle succeeds on server -> done: true
    const serverT1 = makeTask({ id: "t1", done: true, updatedAt: "2026-01-15T10:01:00.000Z" });
    ledger = settleToggleSuccess(ledger, "m1", serverT1).ledger;
    // Still shows pending m2 intent (false)
    expect(applyOptimisticView(ledger)?.data[0]?.done).toBe(false);

    // Second toggle fails -> rolls back to serverT1 (done: true), NOT original false!
    const afterFailM2 = settleToggleFailure(ledger, "m2");
    ledger = afterFailM2.ledger;
    expect(afterFailM2.drained).toBe(true);
    expect(applyOptimisticView(ledger)?.data[0]?.done).toBe(true);
    expect(applyOptimisticView(ledger)?.data[0]?.updatedAt).toBe("2026-01-15T10:01:00.000Z");
  });

  it("deduplicates in-flight deletes per task ID and restores surgically on failure", () => {
    const t1 = makeTask({ id: "t1" });
    const t2 = makeTask({ id: "t2" });
    let ledger = receiveQueryPage(emptyOptimisticLedger(), makePage([t1, t2]));

    expect(hasPendingDelete(ledger, "t1")).toBe(false);
    ledger = enqueueDelete(ledger, { mutationId: "d1", taskId: "t1" });
    expect(hasPendingDelete(ledger, "t1")).toBe(true);
    expect(applyOptimisticView(ledger)?.data.map((t) => t.id)).toEqual(["t2"]);

    // Failure restores t1 in its original position
    const afterFail = settleDeleteFailure(ledger, "d1");
    ledger = afterFail.ledger;
    expect(hasPendingDelete(ledger, "t1")).toBe(false);
    expect(applyOptimisticView(ledger)?.data.map((t) => t.id)).toEqual(["t1", "t2"]);
  });

  it("buffers incoming SSE snapshots during pending mutations and reconciles on drain (creates, deletes, newer toggles)", () => {
    const t1 = makeTask({ id: "t1", done: false, updatedAt: "2026-01-15T10:00:00.000Z" });
    const t2 = makeTask({ id: "t2", done: false, updatedAt: "2026-01-15T10:00:00.000Z" });
    const t3 = makeTask({ id: "t3", done: false, updatedAt: "2026-01-15T10:00:00.000Z" });
    let ledger = receiveQueryPage(emptyOptimisticLedger(), makePage([t1, t2, t3]));

    // Start 3 concurrent mutations: create, toggle t1, delete t2
    const tempCreate = makeTask({ id: "optimistic-c1", name: "New Task" });
    ledger = enqueueCreate(ledger, {
      tempId: "optimistic-c1",
      task: tempCreate,
      shouldPrepend: true,
    });
    ledger = enqueueToggle(ledger, { mutationId: "tog-1", taskId: "t1", targetDone: true });
    ledger = enqueueDelete(ledger, { mutationId: "del-2", taskId: "t2" });

    // Stale SSE snapshot arrives mid-batch (from before create/delete/toggle, plus a new remote t4!)
    const t4Remote = makeTask({ id: "t4-remote", name: "From another tab" });
    const staleSseSnapshot = makePage([t4Remote, t1, t2, t3]);
    const sseMid = receiveSseSnapshot(ledger, staleSseSnapshot);
    ledger = sseMid.ledger;
    // Must buffer WITHOUT emitting commitPage or clobbering optimistic UI
    expect(Option.isNone(sseMid.commitPage)).toBe(true);
    expect(Option.isSome(ledger.bufferedSnapshot)).toBe(true);
    expect(applyOptimisticView(ledger)?.data.map((t) => t.id)).toEqual([
      "optimistic-c1",
      "t1",
      "t3",
    ]);

    // Settle create + toggle while delete still pending
    const createdServer = makeTask({
      id: "server-c1",
      name: "New Task",
      updatedAt: "2026-01-15T10:05:00.000Z",
    });
    const toggledServer = makeTask({
      id: "t1",
      done: true,
      updatedAt: "2026-01-15T10:05:00.000Z",
    });
    ledger = settleCreateSuccess(ledger, "optimistic-c1", createdServer).ledger;
    ledger = settleToggleSuccess(ledger, "tog-1", toggledServer).ledger;

    // Final pending mutation (delete t2) settles -> drains & reconciles bufferedSnapshot!
    const drained = settleDeleteSuccess(ledger, "del-2");
    ledger = drained.ledger;
    expect(drained.drained).toBe(true);
    expect(drained.hadBufferedSnapshot).toBe(true);
    expect(Option.isSome(drained.commitPage)).toBe(true);
    expect(ledger.pendingMutations).toEqual([]);
    expect(ledger.settledInBatch).toEqual([]);
    expect(Option.isNone(ledger.bufferedSnapshot)).toBe(true);

    const finalTasks = applyOptimisticView(ledger)?.data ?? [];
    // Must include server-c1 (preserved), t4-remote (from SSE), t1 with done: true (newer updatedAt), t3, and OMIT t2 (deleted)!
    expect(finalTasks.map((t) => t.id)).toEqual(["server-c1", "t4-remote", "t1", "t3"]);
    expect(finalTasks.find((t) => t.id === "t1")?.done).toBe(true);
  });

  it("reconcileBufferedSnapshot keeps newer SSE toggle over older settled toggle", () => {
    const olderSettled = makeTask({ id: "t1", done: true, updatedAt: "2026-01-15T10:01:00.000Z" });
    const newerSse = makeTask({ id: "t1", done: false, updatedAt: "2026-01-15T10:02:00.000Z" });
    const reconciled = reconcileBufferedSnapshot(makePage([newerSse]), [
      { _tag: "Toggled", task: olderSettled },
    ]);
    expect(reconciled.data[0]?.done).toBe(false);
    expect(reconciled.data[0]?.updatedAt).toBe("2026-01-15T10:02:00.000Z");
  });

  it("resets cleanly on route param change and round-trips through Schema codec", () => {
    const t1 = makeTask({ id: "t1" });
    let ledger = receiveQueryPage(emptyOptimisticLedger(), makePage([t1]));
    ledger = enqueueToggle(ledger, { mutationId: "m1", taskId: "t1", targetDone: true });
    ledger = receiveSseSnapshot(ledger, makePage([t1])).ledger;

    // Verify strict Schema serialization round-trip
    const encoded = Schema.encodeSync(OptimisticLedgerSchema)(ledger);
    const decoded = Schema.decodeSync(OptimisticLedgerSchema)(encoded);
    expect(decoded).toEqual(ledger);

    const reset = resetLedgerForParamsChange(ledger);
    expect(reset.pendingMutations).toEqual([]);
    expect(reset.settledInBatch).toEqual([]);
    expect(Option.isNone(reset.bufferedSnapshot)).toBe(true);

    // Stale settlements from a prior params epoch must be no-ops and NEVER emit commitPage
    const staleToggle = settleToggleSuccess(reset, "m1", makeTask({ id: "t1", done: true }));
    expect(staleToggle.drained).toBe(false);
    expect(Option.isNone(staleToggle.commitPage)).toBe(true);

    const staleToggleFail = settleToggleFailure(reset, "m1");
    expect(staleToggleFail.drained).toBe(false);
    expect(Option.isNone(staleToggleFail.commitPage)).toBe(true);

    const staleCreate = settleCreateSuccess(reset, "optimistic-old", makeTask({ id: "t-new" }));
    expect(staleCreate.drained).toBe(false);
    expect(Option.isNone(staleCreate.commitPage)).toBe(true);

    const staleDelete = settleDeleteSuccess(reset, "del-old");
    expect(staleDelete.drained).toBe(false);
    expect(Option.isNone(staleDelete.commitPage)).toBe(true);
  });
});

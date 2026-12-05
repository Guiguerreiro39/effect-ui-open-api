import * as Command from "@effect/ui/Command";
import * as Component from "@effect/ui/Component";
import * as Html from "@effect/ui/html/Html";
import * as Router from "@effect/ui/Router";
import * as UiSchema from "@effect/ui/UiSchema";
import * as Equal from "effect/Equal";
import * as Option from "effect/Option";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Schema from "effect/Schema";
import { RefreshCw } from "lucide";
import {
  CreateTaskCommand,
  DeleteTaskCommand,
  InvalidateTasksQueryCommand,
  makeTasksLiveSubscription,
  NotifyTasksToastCommand,
  SyncTasksCacheCommand,
  TasksApiError,
  TasksLayer,
  TasksListQuery,
  type TasksLiveEvent,
  ToggleTaskCommand,
} from "#features/tasks/api/tasks";
import {
  applyOptimisticView,
  emptyOptimisticLedger,
  enqueueCreate,
  enqueueDelete,
  enqueueToggle,
  hasPendingDelete,
  type LedgerMutationSettlement,
  OptimisticLedgerSchema,
  receiveQueryPage,
  receiveSseSnapshot,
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
  isOptimisticTaskId,
  LiveConnectionStatusSchema,
  OPTIMISTIC_TASK_ID_PREFIX,
  resolveEffectiveTasksParams,
  TaskItemSchema,
  TaskListPageSchema,
  type TasksQueryParams,
  tasksParamsKey,
} from "#features/tasks/model/schema";
import { CreateTaskValidation } from "#features/tasks/model/validation";
import { LiveIndicator } from "#features/tasks/ui/live-indicator";
import { ScopeToolbar } from "#features/tasks/ui/scope-toolbar";
import { TaskForm } from "#features/tasks/ui/task-form";
import { TaskList } from "#features/tasks/ui/task-list";
import { AuthUserSchema } from "#shared/api/auth-client";
import { isInvalidCursorError } from "#shared/api/errors";
import { AppRoute, ResourceScopeSchema, TaskStatusFilterSchema } from "#shared/routing/routes";
import { Alert } from "#shared/ui/alert";
import { Button } from "#shared/ui/button";
import { cardClass, cardContentClass, cardHeaderClass } from "#shared/ui/card";
import { applyApiFormError, FormFocusInvalid } from "#shared/ui/form";
import { Icon } from "#shared/ui/icon";
import { Spinner } from "#shared/ui/spinner";

const CreateTaskFormRef = Html.ref("TasksWorkspace", "form");

export const TasksWorkspaceProps = Schema.Struct({
  cursor: Schema.optional(Schema.String),
  limit: Schema.optional(Schema.Number),
  scope: Schema.optional(ResourceScopeSchema),
  userId: Schema.optional(Schema.String),
  status: Schema.optional(TaskStatusFilterSchema),
  user: Schema.NullOr(AuthUserSchema),
});
export type TasksWorkspaceProps = typeof TasksWorkspaceProps.Type;

export const TasksWorkspaceModel = Schema.Struct({
  paramsKey: Schema.String,
  ledger: OptimisticLedgerSchema,
  liveStatus: LiveConnectionStatusSchema,
  liveTooltipOpen: Schema.Boolean,
  lastPingAt: Schema.Option(Schema.Finite),
  streamError: Schema.Option(Schema.String),
  queryError: Schema.Option(Schema.String),
  retryingQuery: Schema.Boolean,
  reconnectNonce: Schema.Number,
  mutationSeq: Schema.Number,
  cursorHistory: Schema.Array(Schema.NullOr(Schema.String)),
  form: CreateTaskValidation.State,
  formError: Schema.Option(Schema.String),
});
export type TasksWorkspaceModel = typeof TasksWorkspaceModel.Type;

export const TasksWorkspaceMessage = UiSchema.TaggedEnum({
  SyncedTasksQuery: {
    page: TaskListPageSchema,
  },
  FailedTasksQuery: {
    error: TasksApiError,
  },
  ClickedRetryQuery: {},
  LiveConnecting: {
    paramsKey: Schema.String,
    attempt: Schema.Number,
  },
  LiveSnapshotReceived: {
    paramsKey: Schema.String,
    kind: Schema.Literals(["init", "update"]),
    page: TaskListPageSchema,
  },
  LivePingReceived: {
    paramsKey: Schema.String,
    timestamp: Schema.Finite,
  },
  LiveReconnecting: {
    paramsKey: Schema.String,
    message: Schema.String,
    attempt: Schema.Number,
  },
  LiveOffline: {
    paramsKey: Schema.String,
  },
  LiveStreamWarning: {
    paramsKey: Schema.String,
    code: Schema.String,
    message: Schema.String,
  },
  LiveStreamFatal: {
    paramsKey: Schema.String,
    error: TasksApiError,
  },
  ClickedReconnect: {},
  ToggledLiveTooltip: { open: Schema.Boolean },
  UpdatedTaskName: { value: Schema.String },
  BlurredTaskName: {},
  SubmittedCreateTask: {},
  SucceededCreateTask: {
    tempId: Schema.String,
    task: TaskItemSchema,
    createdOnOtherPage: Schema.Boolean,
  },
  FailedCreateTask: {
    tempId: Schema.String,
    submittedName: Schema.String,
    error: TasksApiError,
  },
  ClickedToggleTask: {
    taskId: Schema.String,
    nextDone: Schema.Boolean,
  },
  SucceededToggleTask: {
    mutationId: Schema.String,
    task: TaskItemSchema,
  },
  FailedToggleTask: {
    mutationId: Schema.String,
    error: TasksApiError,
  },
  ClickedDeleteTask: {
    taskId: Schema.String,
  },
  SucceededDeleteTask: {
    mutationId: Schema.String,
  },
  FailedDeleteTask: {
    mutationId: Schema.String,
    error: TasksApiError,
  },
  SelectedStatusFilter: {
    status: TaskStatusFilterSchema,
  },
  SelectedScope: {
    scope: ResourceScopeSchema,
  },
  FilteredByUser: {
    userId: Schema.String,
  },
  ClearedUserFilter: {},
  ClickedNextPage: {
    nextCursor: Schema.String,
  },
  ClickedPreviousPage: {},
  ClickedFirstPage: {},
});
export type TasksWorkspaceMessage = typeof TasksWorkspaceMessage.Type;

function makeOptimisticTaskId(seq: number): string {
  return `${OPTIMISTIC_TASK_ID_PREFIX}00000000-0000-4000-8000-${String(seq).padStart(12, "0")}`;
}

function toTasksRoute(props: TasksWorkspaceProps) {
  return AppRoute.Tasks({
    search: {
      ...(props.cursor !== undefined ? { cursor: props.cursor } : {}),
      ...(props.limit !== undefined ? { limit: props.limit } : {}),
      ...(props.scope !== undefined ? { scope: props.scope } : {}),
      ...(props.userId !== undefined ? { userId: props.userId } : {}),
      ...(props.status !== undefined ? { status: props.status } : {}),
    },
  });
}

function mapLiveEventToMessage(paramsKey: string, event: TasksLiveEvent): TasksWorkspaceMessage {
  switch (event._tag) {
    case "Connecting":
      return TasksWorkspaceMessage.LiveConnecting({ paramsKey, attempt: event.attempt });
    case "Init":
      return TasksWorkspaceMessage.LiveSnapshotReceived({
        paramsKey,
        kind: "init",
        page: event.page,
      });
    case "Update":
      return TasksWorkspaceMessage.LiveSnapshotReceived({
        paramsKey,
        kind: "update",
        page: event.page,
      });
    case "Ping":
      return TasksWorkspaceMessage.LivePingReceived({
        paramsKey,
        timestamp: event.timestamp,
      });
    case "Reconnecting":
      return TasksWorkspaceMessage.LiveReconnecting({
        paramsKey,
        message: event.message,
        attempt: event.attempt,
      });
    case "Offline":
      return TasksWorkspaceMessage.LiveOffline({ paramsKey });
    case "StreamWarning":
      return TasksWorkspaceMessage.LiveStreamWarning({
        paramsKey,
        code: event.code,
        message: event.message,
      });
    case "StreamFatal":
      return TasksWorkspaceMessage.LiveStreamFatal({
        paramsKey,
        error: event.error,
      });
  }
}

function defectToTasksApiError(defect: unknown): TasksApiError {
  const message =
    typeof defect === "object" &&
    defect !== null &&
    "message" in defect &&
    typeof defect.message === "string" &&
    defect.message.trim().length > 0
      ? defect.message.trim()
      : "Unexpected error while loading tasks.";
  return new TasksApiError({
    code: "UNEXPECTED_ERROR",
    message,
  });
}

function syncBaseForParams(model: TasksWorkspaceModel, effectiveKey: string): TasksWorkspaceModel {
  if (model.paramsKey === effectiveKey) {
    return model;
  }
  return {
    ...model,
    paramsKey: effectiveKey,
    ledger: resetLedgerForParamsChange(model.ledger),
    streamError: Option.none(),
    queryError: Option.none(),
    retryingQuery: false,
  };
}

function settlementCommands(
  settlement: LedgerMutationSettlement,
  effectiveParams: TasksQueryParams,
  liveStatus: TasksWorkspaceModel["liveStatus"],
) {
  const commands: Array<
    | ReturnType<typeof SyncTasksCacheCommand.make>
    | ReturnType<typeof InvalidateTasksQueryCommand.make>
  > = [];

  if (Option.isSome(settlement.commitPage)) {
    commands.push(
      SyncTasksCacheCommand.make({
        params: effectiveParams,
        page: settlement.commitPage.value,
      }),
    );
  }

  // Fallback to REST invalidation ONLY when mutations settle while SSE is NOT connected (ADR-0004).
  if (settlement.drained && settlement.hadSucceededInBatch && liveStatus !== "connected") {
    commands.push(InvalidateTasksQueryCommand.make({ params: effectiveParams }));
  }

  return commands;
}

/**
 * Unprovided `TasksWorkspace` (`ADR-0004`, `ADR-0010`):
 * - Pairs REST `TasksListQuery` (`staleTime: "Infinity"`, `[UserScopedTag, TasksTag]`) with
 *   a browser-only TEA `Subscription` streaming `/api/v1/tasks/live`
 * - Owns the strictly `Schema`-serializable optimistic mutation ledger (`PendingMutation` +
 *   `settledInBatch` + `bufferedSnapshot`), `cursorHistory`, and `CreateTaskValidation` form
 * - Exported as `*NoDeps` for `Story.explore` / `Story.check` state-space verification
 */
export const TasksWorkspaceNoDeps = Html.component({
  name: "TasksWorkspace",
  props: TasksWorkspaceProps,
  model: TasksWorkspaceModel,
  message: TasksWorkspaceMessage,
  queries: {
    tasks: {
      query: TasksListQuery,
      args: ({ props }) => resolveEffectiveTasksParams(props, props.user),
      onChange: (result) =>
        AsyncResult.matchWithError(result, {
          onInitial: () => undefined,
          onError: (error) => TasksWorkspaceMessage.FailedTasksQuery({ error }),
          onDefect: (defect) =>
            TasksWorkspaceMessage.FailedTasksQuery({
              error: defectToTasksApiError(defect),
            }),
          onSuccess: ({ value }) => TasksWorkspaceMessage.SyncedTasksQuery({ page: value }),
        }),
    },
  },
}).make({
  init: ({ props }) => ({
    paramsKey: tasksParamsKey(resolveEffectiveTasksParams(props, props.user)),
    ledger: emptyOptimisticLedger(),
    liveStatus: "connecting",
    liveTooltipOpen: false,
    lastPingAt: Option.none(),
    streamError: Option.none(),
    queryError: Option.none(),
    retryingQuery: false,
    reconnectNonce: 0,
    mutationSeq: 0,
    cursorHistory: [],
    form: CreateTaskValidation.init({ name: "" }),
    formError: Option.none(),
  }),
  update: {
    SyncedTasksQuery: ($, { page }) => {
      const effectiveKey = tasksParamsKey(resolveEffectiveTasksParams($.props, $.props.user));
      const aligned = syncBaseForParams($.model, effectiveKey);
      return $.set({
        ...aligned,
        ledger: receiveQueryPage(aligned.ledger, page),
        queryError: Option.none(),
        retryingQuery: false,
      });
    },

    FailedTasksQuery: ($, { error }) => {
      const effectiveParams = resolveEffectiveTasksParams($.props, $.props.user);
      const effectiveKey = tasksParamsKey(effectiveParams);
      const aligned = syncBaseForParams($.model, effectiveKey);
      if (isInvalidCursorError(error) && $.props.cursor !== undefined) {
        return $.set({
          ...aligned,
          cursorHistory: [],
          queryError: Option.none(),
          retryingQuery: false,
        }).run(
          Router.patchSearch(AppRoute, toTasksRoute($.props), { cursor: undefined }).pipe(
            Command.asNoop,
          ),
        );
      }
      return $.set({
        ...aligned,
        queryError: Option.some(error.message || "Unable to load tasks right now."),
        retryingQuery: false,
      });
    },

    ClickedRetryQuery: ($) => {
      if ($.model.retryingQuery) {
        return $.model;
      }
      const effectiveParams = resolveEffectiveTasksParams($.props, $.props.user);
      return $.evolve({ retryingQuery: true }).run(
        InvalidateTasksQueryCommand.make({ params: effectiveParams }),
      );
    },

    LiveConnecting: ($, { paramsKey, attempt }) => {
      const effectiveKey = tasksParamsKey(resolveEffectiveTasksParams($.props, $.props.user));
      if (paramsKey !== effectiveKey) {
        return $.model;
      }
      const aligned = syncBaseForParams($.model, effectiveKey);
      return $.set({
        ...aligned,
        liveStatus: attempt === 0 ? "connecting" : "reconnecting",
      });
    },

    LiveSnapshotReceived: ($, { paramsKey, page }) => {
      const effectiveParams = resolveEffectiveTasksParams($.props, $.props.user);
      const effectiveKey = tasksParamsKey(effectiveParams);
      if (paramsKey !== effectiveKey) {
        return $.model;
      }
      const aligned = syncBaseForParams($.model, effectiveKey);
      const receipt = receiveSseSnapshot(aligned.ledger, page);
      const next = $.set({
        ...aligned,
        ledger: receipt.ledger,
        liveStatus: "connected",
        streamError: Option.none(),
        queryError: Option.none(),
        retryingQuery: false,
      });
      const currentQuery = $.queries.tasks;
      const shouldSyncCache =
        Option.isSome(receipt.commitPage) &&
        !AsyncResult.isWaiting(currentQuery) &&
        (!AsyncResult.isSuccess(currentQuery) ||
          !Equal.equals(currentQuery.value, receipt.commitPage.value));

      return shouldSyncCache && Option.isSome(receipt.commitPage)
        ? next.run(
            SyncTasksCacheCommand.make({
              params: effectiveParams,
              page: receipt.commitPage.value,
            }),
          )
        : next;
    },

    LivePingReceived: ($, { paramsKey, timestamp }) => {
      const effectiveKey = tasksParamsKey(resolveEffectiveTasksParams($.props, $.props.user));
      if (paramsKey !== effectiveKey) {
        return $.model;
      }
      return $.evolve({
        liveStatus: "connected",
        lastPingAt: Option.some(timestamp),
      });
    },

    LiveReconnecting: ($, { paramsKey }) => {
      const effectiveKey = tasksParamsKey(resolveEffectiveTasksParams($.props, $.props.user));
      if (paramsKey !== effectiveKey) {
        return $.model;
      }
      return $.evolve({
        liveStatus: "reconnecting",
      });
    },

    LiveOffline: ($, { paramsKey }) => {
      const effectiveKey = tasksParamsKey(resolveEffectiveTasksParams($.props, $.props.user));
      if (paramsKey !== effectiveKey) {
        return $.model;
      }
      return $.evolve({
        liveStatus: "reconnecting",
        streamError: Option.some(
          "Offline — live updates will resume automatically when you reconnect.",
        ),
      });
    },

    LiveStreamWarning: ($, { paramsKey, message }) => {
      const effectiveKey = tasksParamsKey(resolveEffectiveTasksParams($.props, $.props.user));
      if (paramsKey !== effectiveKey) {
        return $.model;
      }
      return $.evolve({
        streamError: Option.some(message),
      });
    },

    LiveStreamFatal: ($, { paramsKey, error }) => {
      const effectiveKey = tasksParamsKey(resolveEffectiveTasksParams($.props, $.props.user));
      if (paramsKey !== effectiveKey) {
        return $.model;
      }
      if (isInvalidCursorError(error) && $.props.cursor !== undefined) {
        return $.evolve({
          cursorHistory: [],
          streamError: Option.none(),
          liveStatus: "connecting",
        }).run(
          Router.patchSearch(AppRoute, toTasksRoute($.props), { cursor: undefined }).pipe(
            Command.asNoop,
          ),
        );
      }
      return $.evolve({
        liveStatus: "error",
        streamError: Option.some(error.message || "Live updates stopped due to an error."),
      });
    },

    ClickedReconnect: ($) =>
      $.evolve({
        liveStatus: "connecting",
        streamError: Option.none(),
        reconnectNonce: $.model.reconnectNonce + 1,
      }),

    ToggledLiveTooltip: ($, { open }) => $.evolve({ liveTooltipOpen: open }),

    UpdatedTaskName: ($, { value }) =>
      $.evolve({
        form: CreateTaskValidation.change("name", value),
        formError: Option.none(),
      }),

    BlurredTaskName: ($) => $.evolve({ form: CreateTaskValidation.blur("name") }),

    SubmittedCreateTask: ($) => {
      const submittedForm = CreateTaskValidation.submit($.model.form);
      const validated = CreateTaskValidation.validate(submittedForm);
      return Option.match(validated.value, {
        onNone: () =>
          $.evolve({ form: submittedForm }).run(FormFocusInvalid.make({ ref: CreateTaskFormRef })),
        onSome: (values) => {
          const trimmedName = values.name.trim();
          const effectiveParams = resolveEffectiveTasksParams($.props, $.props.user);
          const nextSeq = $.model.mutationSeq + 1;
          const tempId = makeOptimisticTaskId(nextSeq);
          const sessionUserId = $.props.user?.id;
          const shouldPrepend = shouldPrependOptimisticCreate(effectiveParams, sessionUserId);
          const fallbackTimestamp =
            $.model.ledger.basePage?.data[0]?.createdAt ?? "2026-01-01T00:00:00.000Z";

          const optimisticTask = {
            id: tempId,
            name: trimmedName,
            done: false,
            userId: sessionUserId ?? "",
            createdAt: fallbackTimestamp,
            updatedAt: fallbackTimestamp,
          };

          const nextLedger = enqueueCreate($.model.ledger, {
            tempId,
            task: optimisticTask,
            shouldPrepend,
          });

          const createdOnOtherPage = effectiveParams.cursor !== undefined;
          const createCommand = CreateTaskCommand.make({
            tempId,
            name: trimmedName,
            done: false,
          }).pipe(
            Command.match({
              onSuccess: (task) =>
                TasksWorkspaceMessage.SucceededCreateTask({
                  tempId,
                  task,
                  createdOnOtherPage,
                }),
              onFailure: (error) =>
                TasksWorkspaceMessage.FailedCreateTask({
                  tempId,
                  submittedName: trimmedName,
                  error,
                }),
            }),
          );

          const step = $.evolve({
            mutationSeq: nextSeq,
            ledger: nextLedger,
            form: CreateTaskValidation.init({ name: "" }),
            formError: Option.none(),
          }).run(createCommand);

          // Creating while status === "completed" resets status filter to "all" (ADR-0010).
          return $.props.status === "completed"
            ? step.run(
                Router.patchSearch(AppRoute, toTasksRoute($.props), { status: undefined }).pipe(
                  Command.asNoop,
                ),
              )
            : step;
        },
      });
    },

    SucceededCreateTask: ($, { tempId, task, createdOnOtherPage }) => {
      const effectiveParams = resolveEffectiveTasksParams($.props, $.props.user);
      const settlement = settleCreateSuccess($.model.ledger, tempId, task);
      const cmds = settlementCommands(settlement, effectiveParams, $.model.liveStatus);
      return $.evolve({ ledger: settlement.ledger }).run(
        ...cmds,
        ...(createdOnOtherPage
          ? [
              NotifyTasksToastCommand.make({
                id: `task-created-page-1-${task.id}`,
                title: "Task created on page 1",
                tone: "success",
              }),
            ]
          : []),
      );
    },

    FailedCreateTask: ($, { tempId, submittedName, error }) => {
      const effectiveParams = resolveEffectiveTasksParams($.props, $.props.user);
      const settlement = settleCreateFailure($.model.ledger, tempId);

      // Restore failed input text only if the input field is still empty (ADR-0010).
      const inputStillEmpty = $.model.form.values.name.trim().length === 0;
      const baseForm = inputStillEmpty
        ? CreateTaskValidation.init({ name: submittedName })
        : $.model.form;

      const applied =
        error.status === 422
          ? applyApiFormError(CreateTaskValidation, baseForm, error)
          : {
              state: baseForm,
              formError: Option.none<string>(),
              hasFieldErrors: false,
            };

      const cmds = settlementCommands(settlement, effectiveParams, $.model.liveStatus);
      return $.evolve({
        ledger: settlement.ledger,
        form: applied.state,
        formError: applied.formError,
      }).run(
        ...cmds,
        ...(applied.hasFieldErrors ? [FormFocusInvalid.make({ ref: CreateTaskFormRef })] : []),
        NotifyTasksToastCommand.make({
          id: `task-create-error-${tempId}`,
          title: "Couldn't create task",
          description: error.message,
          tone: "error",
        }),
      );
    },

    ClickedToggleTask: ($, { taskId, nextDone }) => {
      if (isOptimisticTaskId(taskId) || hasPendingDelete($.model.ledger, taskId)) {
        return $.model;
      }
      const nextSeq = $.model.mutationSeq + 1;
      const mutationId = `toggle-${nextSeq}`;
      const nextLedger = enqueueToggle($.model.ledger, {
        mutationId,
        taskId,
        targetDone: nextDone,
      });
      return $.evolve({
        mutationSeq: nextSeq,
        ledger: nextLedger,
      }).run(
        ToggleTaskCommand.make({ mutationId, taskId, done: nextDone }).pipe(
          Command.match({
            onSuccess: (task) => TasksWorkspaceMessage.SucceededToggleTask({ mutationId, task }),
            onFailure: (error) => TasksWorkspaceMessage.FailedToggleTask({ mutationId, error }),
          }),
        ),
      );
    },

    SucceededToggleTask: ($, { mutationId, task }) => {
      const effectiveParams = resolveEffectiveTasksParams($.props, $.props.user);
      const settlement = settleToggleSuccess($.model.ledger, mutationId, task);
      return $.evolve({ ledger: settlement.ledger }).run(
        ...settlementCommands(settlement, effectiveParams, $.model.liveStatus),
      );
    },

    FailedToggleTask: ($, { mutationId, error }) => {
      const effectiveParams = resolveEffectiveTasksParams($.props, $.props.user);
      const settlement = settleToggleFailure($.model.ledger, mutationId);
      return $.evolve({ ledger: settlement.ledger }).run(
        ...settlementCommands(settlement, effectiveParams, $.model.liveStatus),
        NotifyTasksToastCommand.make({
          id: `task-toggle-error-${mutationId}`,
          title: "Couldn't update task",
          description: error.message,
          tone: "error",
        }),
      );
    },

    ClickedDeleteTask: ($, { taskId }) => {
      if (isOptimisticTaskId(taskId) || hasPendingDelete($.model.ledger, taskId)) {
        return $.model;
      }
      const nextSeq = $.model.mutationSeq + 1;
      const mutationId = `delete-${nextSeq}`;
      const nextLedger = enqueueDelete($.model.ledger, { mutationId, taskId });
      return $.evolve({
        mutationSeq: nextSeq,
        ledger: nextLedger,
      }).run(
        DeleteTaskCommand.make({ mutationId, taskId }).pipe(
          Command.match({
            onSuccess: () => TasksWorkspaceMessage.SucceededDeleteTask({ mutationId }),
            onFailure: (error) => TasksWorkspaceMessage.FailedDeleteTask({ mutationId, error }),
          }),
        ),
      );
    },

    SucceededDeleteTask: ($, { mutationId }) => {
      const effectiveParams = resolveEffectiveTasksParams($.props, $.props.user);
      const settlement = settleDeleteSuccess($.model.ledger, mutationId);
      return $.evolve({ ledger: settlement.ledger }).run(
        ...settlementCommands(settlement, effectiveParams, $.model.liveStatus),
      );
    },

    FailedDeleteTask: ($, { mutationId, error }) => {
      const effectiveParams = resolveEffectiveTasksParams($.props, $.props.user);
      const settlement = settleDeleteFailure($.model.ledger, mutationId);
      return $.evolve({ ledger: settlement.ledger }).run(
        ...settlementCommands(settlement, effectiveParams, $.model.liveStatus),
        NotifyTasksToastCommand.make({
          id: `task-delete-error-${mutationId}`,
          title: "Couldn't delete task",
          description: error.message,
          tone: "error",
        }),
      );
    },

    SelectedStatusFilter: ($, { status }) =>
      // Strictly client-side URL filter: NEVER resets cursor/cursorHistory or reconnects SSE!
      $.set($.model).run(
        Router.patchSearch(AppRoute, toTasksRoute($.props), {
          status: status === "all" ? undefined : status,
        }).pipe(Command.asNoop),
      ),

    SelectedScope: ($, { scope }) => {
      const effectiveParams = resolveEffectiveTasksParams($.props, $.props.user);
      if (effectiveParams.scope === scope) {
        return $.model;
      }
      return $.evolve({
        ledger: resetLedgerForParamsChange($.model.ledger),
        cursorHistory: [],
        liveStatus: "connecting",
        streamError: Option.none(),
        queryError: Option.none(),
      }).run(
        Router.patchSearch(AppRoute, toTasksRoute($.props), {
          scope: scope === "own" ? undefined : scope,
          cursor: undefined,
          userId: scope === "own" ? undefined : $.props.userId,
        }).pipe(Command.asNoop),
      );
    },

    FilteredByUser: ($, { userId }) => {
      if ($.props.userId === userId) {
        return $.model;
      }
      return $.evolve({
        ledger: resetLedgerForParamsChange($.model.ledger),
        cursorHistory: [],
        liveStatus: "connecting",
        streamError: Option.none(),
        queryError: Option.none(),
      }).run(
        Router.patchSearch(AppRoute, toTasksRoute($.props), {
          scope: "all",
          userId,
          cursor: undefined,
        }).pipe(Command.asNoop),
      );
    },

    ClearedUserFilter: ($) => {
      if ($.props.userId === undefined) {
        return $.model;
      }
      return $.evolve({
        ledger: resetLedgerForParamsChange($.model.ledger),
        cursorHistory: [],
        liveStatus: "connecting",
        streamError: Option.none(),
        queryError: Option.none(),
      }).run(
        Router.patchSearch(AppRoute, toTasksRoute($.props), {
          userId: undefined,
          cursor: undefined,
        }).pipe(Command.asNoop),
      );
    },

    ClickedNextPage: ($, { nextCursor }) => {
      const previousCursor = $.props.cursor ?? null;
      return $.evolve({
        ledger: resetLedgerForParamsChange($.model.ledger),
        cursorHistory: [...$.model.cursorHistory, previousCursor],
        liveStatus: "connecting",
        streamError: Option.none(),
        queryError: Option.none(),
      }).run(
        Router.patchSearch(AppRoute, toTasksRoute($.props), {
          cursor: nextCursor,
        }).pipe(Command.asNoop),
      );
    },

    ClickedPreviousPage: ($) => {
      if ($.model.cursorHistory.length === 0) {
        return $.model;
      }
      const nextHistory = $.model.cursorHistory.slice(0, -1);
      const targetCursor = $.model.cursorHistory[$.model.cursorHistory.length - 1] ?? null;
      return $.evolve({
        ledger: resetLedgerForParamsChange($.model.ledger),
        cursorHistory: nextHistory,
        liveStatus: "connecting",
        streamError: Option.none(),
        queryError: Option.none(),
      }).run(
        Router.patchSearch(AppRoute, toTasksRoute($.props), {
          cursor: targetCursor === null ? undefined : targetCursor,
        }).pipe(Command.asNoop),
      );
    },

    ClickedFirstPage: ($) =>
      $.evolve({
        ledger: resetLedgerForParamsChange($.model.ledger),
        cursorHistory: [],
        liveStatus: "connecting",
        streamError: Option.none(),
        queryError: Option.none(),
      }).run(
        Router.patchSearch(AppRoute, toTasksRoute($.props), {
          cursor: undefined,
        }).pipe(Command.asNoop),
      ),
  },
  subscriptions: ({ model, props }) => {
    const effectiveParams = resolveEffectiveTasksParams(props, props.user);
    const key = tasksParamsKey(effectiveParams);
    return [
      makeTasksLiveSubscription(effectiveParams, model.reconnectNonce, (event) =>
        mapLiveEventToMessage(key, event),
      ),
    ];
  },
  view: (h, model) => {
    const effectiveParams = resolveEffectiveTasksParams(h.props, h.props.user);
    const activeStatus = h.props.status ?? "all";
    const visiblePage = applyOptimisticView(model.ledger);
    const allTasks = visiblePage?.data ?? [];
    const filteredTasks = filterTasksByStatus(allTasks, activeStatus);
    const validatedForm = CreateTaskValidation.validate(model.form);

    const pendingCreates = model.ledger.pendingMutations.filter((m) => m._tag === "Create").length;
    const pendingDeleteIds = model.ledger.pendingMutations
      .filter((m): m is Extract<typeof m, { readonly _tag: "Delete" }> => m._tag === "Delete")
      .map((m) => m.taskId);

    const counts = {
      all: allTasks.length,
      active: allTasks.filter((t) => !t.done).length,
      completed: allTasks.filter((t) => t.done).length,
    };

    const isInitialLoading = visiblePage === null && Option.isNone(model.queryError);
    const viewWithSession = Object.assign(Object.create(h), {
      reads: {
        session: {
          user: h.props.user,
        },
      },
    }) as typeof h & {
      readonly reads: { readonly session: { readonly user: TasksWorkspaceProps["user"] } };
    };

    return h.div.class("space-y-6").children(
      h.header.class("flex flex-wrap items-start justify-between gap-4").children(
        h.div
          .class("min-w-0 space-y-1")
          .children(
            h.h1
              .class("text-headline-lg text-foreground font-display text-balance")
              .children("Tasks"),
            h.p
              .class("text-body-sm text-on-surface-variant text-pretty")
              .children(
                "Live SSE task list with instant optimistic updates and cursor pagination.",
              ),
          ),
        LiveIndicator(h, {
          status: model.liveStatus,
          lastPingAt: model.lastPingAt,
          tooltipOpen: model.liveTooltipOpen,
          onTooltipOpenChange: (open) => TasksWorkspaceMessage.ToggledLiveTooltip({ open }),
          onReconnect: TasksWorkspaceMessage.ClickedReconnect(),
        }),
      ),
      Option.isSome(model.queryError)
        ? Alert(h, {
            variant: "destructive",
            role: "alert",
            title: "Couldn't load tasks",
            children: h.div
              .class("flex flex-wrap items-center justify-between gap-3 pt-1")
              .children(
                h.span.class("min-w-0 flex-1").children(model.queryError.value),
                Button(h, {
                  props: {
                    type: "button",
                    disabled: model.retryingQuery,
                    focusableWhenDisabled: true,
                  },
                  onPress: TasksWorkspaceMessage.ClickedRetryQuery(),
                  variant: "outline",
                  size: "sm",
                  className: "shrink-0",
                }).children(
                  model.retryingQuery
                    ? Spinner(h, { className: "size-3.5" })
                    : Icon(h, RefreshCw, { className: "size-3.5" }),
                  model.retryingQuery ? "Retrying…" : "Retry",
                ),
              ),
          })
        : undefined,
      Option.isSome(model.streamError)
        ? Alert(h, {
            variant: model.liveStatus === "error" ? "destructive" : "warning",
            role: "alert",
            title: model.liveStatus === "error" ? "Live updates paused" : "Live stream notice",
            children: h.div
              .class("flex flex-wrap items-center justify-between gap-3 pt-1")
              .children(
                h.span.class("min-w-0 flex-1").children(model.streamError.value),
                model.liveStatus === "error"
                  ? Button(h, {
                      props: { type: "button" },
                      onPress: TasksWorkspaceMessage.ClickedReconnect(),
                      variant: "outline",
                      size: "sm",
                      className: "shrink-0",
                    }).children(Icon(h, RefreshCw, { className: "size-3.5" }), "Reconnect")
                  : undefined,
              ),
          })
        : undefined,
      h.section.class(cardClass("rounded-3xl")).children(
        h.div.class(cardHeaderClass("pb-4")).children(
          TaskForm(h, {
            formRef: CreateTaskFormRef,
            nameField: validatedForm.fields.name,
            formError: model.formError,
            pendingCreates,
            onUpdateName: (value) => TasksWorkspaceMessage.UpdatedTaskName({ value }),
            onBlurName: TasksWorkspaceMessage.BlurredTaskName(),
            onSubmit: TasksWorkspaceMessage.SubmittedCreateTask(),
          }),
        ),
        h.div.class(cardContentClass("space-y-5 pt-2 border-t border-outline-variant/40")).children(
          ScopeToolbar(viewWithSession, {
            status: activeStatus,
            scope: effectiveParams.scope,
            filteredUserId: effectiveParams.userId,
            counts,
            onSelectStatus: (status) => TasksWorkspaceMessage.SelectedStatusFilter({ status }),
            onSelectScope: (scope) => TasksWorkspaceMessage.SelectedScope({ scope }),
            onClearUserFilter: TasksWorkspaceMessage.ClearedUserFilter(),
          }),
          TaskList(viewWithSession, {
            tasks: filteredTasks,
            meta: visiblePage?.meta ?? null,
            loading: isInitialLoading,
            status: activeStatus,
            scope: effectiveParams.scope,
            currentUserId: h.props.user?.id,
            filteredUserId: effectiveParams.userId,
            currentCursor: effectiveParams.cursor,
            cursorHistoryLength: model.cursorHistory.length,
            pendingDeleteIds,
            onToggle: (taskId, nextDone) =>
              TasksWorkspaceMessage.ClickedToggleTask({ taskId, nextDone }),
            onDelete: (taskId) => TasksWorkspaceMessage.ClickedDeleteTask({ taskId }),
            onSelectOwner: (userId) => TasksWorkspaceMessage.FilteredByUser({ userId }),
            onShowAllStatus: TasksWorkspaceMessage.SelectedStatusFilter({ status: "all" }),
            onClearUserFilter: TasksWorkspaceMessage.ClearedUserFilter(),
            onNextPage: (nextCursor) => TasksWorkspaceMessage.ClickedNextPage({ nextCursor }),
            onPreviousPage: TasksWorkspaceMessage.ClickedPreviousPage(),
            onFirstPage: TasksWorkspaceMessage.ClickedFirstPage(),
          }),
        ),
      ),
    );
  },
});

export const TasksWorkspace = Component.provide(TasksWorkspaceNoDeps, TasksLayer);

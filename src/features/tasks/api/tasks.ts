import * as Command from "@effect/ui/Command";
import * as Component from "@effect/ui/Component";
import * as Query from "@effect/ui/Query";
import * as Subscription from "@effect/ui/Subscription";
import { Toaster } from "@effect/ui-kit/Toaster";
import * as Cause from "effect/Cause";
import * as Context from "effect/Context";
import type * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as ErrorReporter from "effect/ErrorReporter";
import type * as Sse from "effect/encoding/Sse";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import {
  normalizeTaskItem,
  normalizeTaskListPage,
  TaskItemSchema,
  type TaskListPage,
  TaskListPageSchema,
  TaskSseErrorPayloadSchema,
  TaskSsePingPayloadSchema,
  type TasksQueryParams,
  TasksQueryParamsSchema,
  tasksParamsKey,
} from "#features/tasks/model/schema";
import { ApiClient } from "#shared/api/client";
import {
  type AnyApiError,
  ApiErrorDetailIssueSchema,
  SchemaDecodeError,
  UnauthorizedError,
} from "#shared/api/errors";
import type { ApiHttpClient } from "#shared/api/http-client";
import { UserScopedTag } from "#shared/api/query-tags";
import {
  createResilientSseStream,
  DEFAULT_SSE_HEARTBEAT_TIMEOUT,
  type SseConnectivitySignal,
  type SseStreamItem,
} from "#shared/api/sse";
import {
  UnauthorizedHandler,
  type UnauthorizedHandlerShape,
} from "#shared/api/unauthorized-handler";

export const TasksTag = Query.Tag("tasks");

export interface TasksLiveConfigValue {
  readonly heartbeatTimeout?: Duration.Input | undefined;
  readonly jitter?: boolean | undefined;
  readonly connectivity?: SseConnectivitySignal | undefined;
}

/**
 * Optional runtime configuration for the `/api/v1/tasks/live` SSE stream.
 * Defaults to a 45-second heartbeat watchdog with jittered backoff (`ADR-0004`).
 */
export const TasksLiveConfig = Context.Reference<TasksLiveConfigValue>("@app/TasksLiveConfig", {
  defaultValue: () => ({
    heartbeatTimeout: DEFAULT_SSE_HEARTBEAT_TIMEOUT,
    jitter: true,
  }),
});

export class TasksApiError extends Schema.TaggedError<TasksApiError>()("TasksApiError", {
  code: Schema.String,
  message: Schema.String,
  status: Schema.optional(Schema.Number),
  requestId: Schema.optional(Schema.String),
  issues: Schema.optional(Schema.Array(ApiErrorDetailIssueSchema)),
}) {}

export function toTasksApiError(error: AnyApiError): TasksApiError {
  switch (error._tag) {
    case "ValidationError":
      return new TasksApiError({
        code: error.code,
        message: error.message,
        status: error.status,
        requestId: error.requestId,
        issues: error.issues,
      });
    case "SchemaDecodeError":
      return new TasksApiError({
        code: "SCHEMA_DECODE_ERROR",
        message: `Failed to decode tasks response (${error.path})`,
        ...(error.requestId !== undefined ? { requestId: error.requestId } : {}),
      });
    case "UnknownError":
      return new TasksApiError({
        code: error.code ?? "NETWORK_ERROR",
        message: error.message || "Unable to communicate with the tasks service.",
        ...(error.status !== undefined ? { status: error.status } : {}),
        ...(error.requestId !== undefined ? { requestId: error.requestId } : {}),
      });
    default:
      return new TasksApiError({
        code: error.code,
        message: error.message,
        status: error.status,
        requestId: error.requestId,
      });
  }
}

export type TasksLiveEvent =
  | { readonly _tag: "Connecting"; readonly attempt: number }
  | { readonly _tag: "Init"; readonly page: TaskListPage }
  | { readonly _tag: "Update"; readonly page: TaskListPage }
  | { readonly _tag: "Ping"; readonly timestamp: number }
  | { readonly _tag: "Reconnecting"; readonly message: string; readonly attempt: number }
  | { readonly _tag: "Offline" }
  | {
      readonly _tag: "StreamWarning";
      readonly code: string;
      readonly message: string;
      readonly isDecodeError: boolean;
    }
  | { readonly _tag: "StreamFatal"; readonly error: TasksApiError };

const decodeTaskListPageJson = Schema.decodeUnknownEffect(
  Schema.fromJsonString(TaskListPageSchema),
);
const decodePingJson = Schema.decodeUnknownEffect(Schema.fromJsonString(TaskSsePingPayloadSchema));
const decodeSseErrorJson = Schema.decodeUnknownEffect(
  Schema.fromJsonString(TaskSseErrorPayloadSchema),
);

function classifyInStreamErrorStatus(code: string, explicitStatus?: number): number {
  if (explicitStatus !== undefined) {
    return explicitStatus;
  }
  switch (code) {
    case "INVALID_CURSOR":
    case "BAD_REQUEST":
      return 400;
    case "UNAUTHORIZED":
      return 401;
    case "FORBIDDEN":
      return 403;
    case "NOT_FOUND":
      return 404;
    case "VALIDATION_ERROR":
      return 422;
    case "RATE_LIMIT_EXCEEDED":
      return 429;
    case "SERVICE_UNAVAILABLE":
      return 503;
    default:
      return 500;
  }
}

function decodeTasksSseEvent(
  event: Sse.Event,
  unauthorizedHandler: UnauthorizedHandlerShape,
): Effect.Effect<Option.Option<TasksLiveEvent>> {
  const name = event.event ?? "message";

  if (name === "init" || name === "update") {
    return decodeTaskListPageJson(event.data).pipe(
      Effect.map((page) =>
        Option.some<TasksLiveEvent>(
          name === "init" ? { _tag: "Init", page } : { _tag: "Update", page },
        ),
      ),
      Effect.catch((cause) => {
        const decodeError = new SchemaDecodeError({
          path: `SSE /api/v1/tasks/live (${name})`,
          cause,
        });
        return Effect.as(
          Effect.all([
            ErrorReporter.report(Cause.fail(decodeError)),
            Effect.logError(
              `SSE frame schema decode failed (${decodeError.path})`,
              Cause.fail(decodeError),
            ),
          ]),
          Option.some<TasksLiveEvent>({
            _tag: "StreamWarning",
            code: "SCHEMA_DECODE_ERROR",
            message: "Received a malformed live task snapshot. Showing last valid tasks.",
            isDecodeError: true,
          }),
        );
      }),
    );
  }

  if (name === "ping") {
    return decodePingJson(event.data).pipe(
      Effect.map((ping) =>
        Option.some<TasksLiveEvent>({ _tag: "Ping", timestamp: ping.timestamp }),
      ),
      Effect.catch(() => Effect.succeed(Option.none())),
    );
  }

  if (name === "error") {
    return decodeSseErrorJson(event.data).pipe(
      Effect.flatMap(({ error }) => {
        const status = classifyInStreamErrorStatus(error.code, error.status);
        const requestId = error.requestId ?? "unknown";

        if (status === 401) {
          const unauthorized = new UnauthorizedError({
            status: 401,
            code: error.code,
            message: error.message,
            requestId,
          });
          return Effect.as(
            unauthorizedHandler.onUnauthorized(unauthorized),
            Option.some<TasksLiveEvent>({
              _tag: "StreamFatal",
              error: toTasksApiError(unauthorized),
            }),
          );
        }

        if (status >= 400 && status < 500 && status !== 429) {
          return Effect.succeed(
            Option.some<TasksLiveEvent>({
              _tag: "StreamFatal",
              error: new TasksApiError({
                code: error.code,
                message: error.message,
                status,
                requestId,
              }),
            }),
          );
        }

        return Effect.succeed(
          Option.some<TasksLiveEvent>({
            _tag: "StreamWarning",
            code: error.code,
            message: error.message || "Live stream encountered a temporary server error.",
            isDecodeError: false,
          }),
        );
      }),
      Effect.catch(() =>
        Effect.succeed(
          Option.some<TasksLiveEvent>({
            _tag: "StreamWarning",
            code: "SSE_ERROR",
            message: "Live stream encountered a temporary error.",
            isDecodeError: false,
          }),
        ),
      ),
    );
  }

  return Effect.succeed(Option.none());
}

function mapStreamItem(
  item: SseStreamItem,
  unauthorizedHandler: UnauthorizedHandlerShape,
): Effect.Effect<Option.Option<TasksLiveEvent>> {
  switch (item._tag) {
    case "Connecting":
      return Effect.succeed(
        Option.some<TasksLiveEvent>({ _tag: "Connecting", attempt: item.attempt }),
      );
    case "Offline":
      return Effect.succeed(Option.some<TasksLiveEvent>({ _tag: "Offline" }));
    case "Reconnecting":
      return Effect.succeed(
        Option.some<TasksLiveEvent>({
          _tag: "Reconnecting",
          message: item.reason.message || "Connection interrupted. Reconnecting…",
          attempt: item.attempt,
        }),
      );
    case "FatalError":
      return Effect.succeed(
        Option.some<TasksLiveEvent>({
          _tag: "StreamFatal",
          error: toTasksApiError(item.error),
        }),
      );
    case "Event":
      return decodeTasksSseEvent(item.event, unauthorizedHandler);
  }
}

/**
 * Decoded, resilient SSE event stream for `/api/v1/tasks/live` (`ADR-0004`).
 * Uses `ApiHttpClient` (cookie or Bearer, never `?token=`), honors `TasksLiveConfig`,
 * keeps cached tasks untouched on malformed frames or in-stream `5xx`, and halts on fatal `4xx`.
 */
export function createTasksLiveEventStream(
  params: TasksQueryParams,
  overrides?: TasksLiveConfigValue,
): Stream.Stream<TasksLiveEvent, never, ApiHttpClient | UnauthorizedHandler> {
  return Stream.unwrap(
    Effect.gen(function* () {
      const config = yield* TasksLiveConfig;
      const unauthorizedHandler = yield* UnauthorizedHandler;

      return createResilientSseStream({
        path: "/api/v1/tasks/live",
        params: {
          scope: params.scope,
          cursor: params.cursor,
          limit: params.limit,
          userId: params.userId,
        },
        heartbeatTimeout: overrides?.heartbeatTimeout ?? config.heartbeatTimeout,
        jitter: overrides?.jitter ?? config.jitter,
        connectivity: overrides?.connectivity ?? config.connectivity,
      }).pipe(
        Stream.mapEffect((item) => mapStreamItem(item, unauthorizedHandler)),
        Stream.flatMap((opt) => (Option.isSome(opt) ? Stream.succeed(opt.value) : Stream.empty)),
        Stream.takeUntil((event) => event._tag === "StreamFatal"),
      );
    }),
  );
}

/**
 * Creates the browser-only TEA `Subscription` for `/api/v1/tasks/live` (`ADR-0004`).
 * Keyed by `(cursor, limit, scope, userId, reconnectNonce)` so switching route params or
 * clicking **Reconnect** closes the previous SSE fiber's `Scope` cleanly before opening the next.
 */
export function makeTasksLiveSubscription<Msg>(
  params: TasksQueryParams,
  reconnectNonce: number,
  mapEvent: (event: TasksLiveEvent) => Msg,
): Subscription.Subscription<Msg, ApiHttpClient | UnauthorizedHandler> {
  return Subscription.make(
    `tasks/live:${tasksParamsKey(params)}:${reconnectNonce}`,
    Stream.map(createTasksLiveEventStream(params), mapEvent),
  );
}

/**
 * REST `TasksListQuery` (`ADR-0004`):
 * - `staleTime: "Infinity"` (kept fresh by the paired browser-only SSE `Subscription`)
 * - Tagged `[UserScopedTag, TasksTag]` so sign-out / 401 purges cached tasks immediately
 */
export class TasksListQuery extends Query.Service<TasksListQuery>()("tasks/ListTasks", {
  args: TasksQueryParamsSchema,
  success: TaskListPageSchema,
  error: TasksApiError,
  staleTime: "Infinity",
  tags: [UserScopedTag, TasksTag],
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const apiClient = yield* ApiClient;
      return (params) =>
        apiClient
          .listTasks({
            params: {
              scope: params.scope,
              ...(params.cursor !== undefined ? { cursor: params.cursor } : {}),
              ...(params.limit !== undefined ? { limit: params.limit } : {}),
              ...(params.userId !== undefined ? { userId: params.userId } : {}),
            },
          })
          .pipe(Effect.map(normalizeTaskListPage), Effect.mapError(toTasksApiError));
    }),
  );
}

/**
 * Writes validated SSE `init`/`update` or reconciled optimistic snapshots into `TasksListQuery`
 * silently without triggering an HTTP refetch (`ADR-0004`).
 */
export class SyncTasksCacheCommand extends Command.Service<SyncTasksCacheCommand>()(
  "tasks/SyncCache",
  {
    args: {
      params: TasksQueryParamsSchema,
      page: TaskListPageSchema,
    },
    invalidates: ({ params }) => [TasksListQuery.entry(params)],
    writes: (_out, { params, page }) => [TasksListQuery.set(params, page)],
  },
) {
  static readonly layer = this.toLayer(() => Effect.succeed(Component.noop));
}

/**
 * Explicitly invalidates `TasksListQuery` on demand:
 * - Used by the non-destructive **Retry** banner on query failure
 * - Used as fallback after optimistic mutations settle ONLY when `liveStatus !== "connected"`
 */
export const InvalidateTasksQueryCommand = Command.make(
  "tasks/InvalidateQuery",
  {
    args: {
      params: TasksQueryParamsSchema,
    },
  },
  ({ params }) => TasksListQuery.invalidate(params).pipe(Effect.as(Component.noop)),
);

/**
 * Dispatches toast notifications through the root `Toaster` service when present.
 */
export const NotifyTasksToastCommand = Command.make(
  "tasks/NotifyToast",
  {
    args: {
      id: Schema.String,
      title: Schema.String,
      description: Schema.optional(Schema.String),
      tone: Schema.Literals(["success", "error", "warning", "info"]),
    },
  },
  ({ id, title, description, tone }) =>
    Effect.serviceOption(Toaster).pipe(
      Effect.flatMap((maybeToaster) =>
        Option.isSome(maybeToaster)
          ? maybeToaster.value.add({
              id,
              title,
              type: tone,
              ...(description !== undefined ? { description } : {}),
            })
          : Effect.void,
      ),
      Effect.as(Component.noop),
    ),
);

/**
 * Creates a task (`POST /api/v1/tasks`) concurrently (`ADR-0004`).
 * Intentionally omits declarative `optimistic`/`invalidates` so the pure TEA optimistic ledger
 * owns rollback and SSE-aware reconciliation.
 */
export class CreateTaskCommand extends Command.Service<CreateTaskCommand>()("tasks/CreateTask", {
  args: {
    tempId: Schema.String,
    name: Schema.String,
    done: Schema.optional(Schema.Boolean),
  },
  success: TaskItemSchema,
  error: TasksApiError,
  mode: "concurrent",
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const apiClient = yield* ApiClient;
      return ({ name, done }) =>
        apiClient
          .createTask({
            payload: {
              name,
              ...(done !== undefined ? { done } : {}),
            },
          })
          .pipe(Effect.map(normalizeTaskItem), Effect.mapError(toTasksApiError));
    }),
  );
}

/**
 * Toggles a task (`PATCH /api/v1/tasks/:id`) queued per `taskId` to preserve rapid click order (`ADR-0004`).
 */
export class ToggleTaskCommand extends Command.Service<ToggleTaskCommand>()("tasks/ToggleTask", {
  args: {
    mutationId: Schema.String,
    taskId: Schema.String,
    done: Schema.Boolean,
  },
  success: TaskItemSchema,
  error: TasksApiError,
  mode: "queue",
  group: ["taskId"],
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const apiClient = yield* ApiClient;
      return ({ taskId, done }) =>
        apiClient
          .updateTask(taskId, { payload: { done } })
          .pipe(Effect.map(normalizeTaskItem), Effect.mapError(toTasksApiError));
    }),
  );
}

/**
 * Deletes a task (`DELETE /api/v1/tasks/:id`) with in-flight deduplication enforced per `taskId` in TEA `update` (`ADR-0004`).
 */
export class DeleteTaskCommand extends Command.Service<DeleteTaskCommand>()("tasks/DeleteTask", {
  args: {
    mutationId: Schema.String,
    taskId: Schema.String,
  },
  success: Schema.Void,
  error: TasksApiError,
  mode: "concurrent",
  group: ["taskId"],
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const apiClient = yield* ApiClient;
      return ({ taskId }) => apiClient.deleteTask(taskId).pipe(Effect.mapError(toTasksApiError));
    }),
  );
}

export const TasksLayer = Layer.mergeAll(
  TasksListQuery.layer,
  SyncTasksCacheCommand.layer,
  CreateTaskCommand.layer,
  ToggleTaskCommand.layer,
  DeleteTaskCommand.layer,
);

import * as Schema from "effect/Schema";
import { canReadAny, clampResourceScope, type RbacUser } from "#shared/auth/rbac";
import {
  type ResourceScope,
  ResourceScopeSchema,
  type TaskStatusFilter,
} from "#shared/routing/routes";

export const TaskItemSchema = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  done: Schema.Boolean,
  userId: Schema.String,
  createdAt: Schema.String,
  updatedAt: Schema.String,
});
export type TaskItem = typeof TaskItemSchema.Type;

export const TaskListMetaSchema = Schema.Struct({
  nextCursor: Schema.NullOr(Schema.String),
  hasMore: Schema.Boolean,
});
export type TaskListMeta = typeof TaskListMetaSchema.Type;

export const TaskListPageSchema = Schema.Struct({
  data: Schema.Array(TaskItemSchema),
  meta: TaskListMetaSchema,
});
export type TaskListPage = typeof TaskListPageSchema.Type;

export const TasksQueryParamsSchema = Schema.Struct({
  cursor: Schema.optional(Schema.String),
  limit: Schema.optional(Schema.Number),
  scope: ResourceScopeSchema,
  userId: Schema.optional(Schema.String),
});
export type TasksQueryParams = typeof TasksQueryParamsSchema.Type;

export const LiveConnectionStatusSchema = Schema.Literals([
  "connecting",
  "connected",
  "reconnecting",
  "error",
]);
export type LiveConnectionStatus = typeof LiveConnectionStatusSchema.Type;

export const TaskSsePingPayloadSchema = Schema.Struct({
  timestamp: Schema.Finite,
});
export type TaskSsePingPayload = typeof TaskSsePingPayloadSchema.Type;

export const TaskSseErrorPayloadSchema = Schema.Struct({
  error: Schema.Struct({
    code: Schema.String,
    message: Schema.String,
    requestId: Schema.optional(Schema.String),
    status: Schema.optional(Schema.Number),
  }),
});
export type TaskSseErrorPayload = typeof TaskSseErrorPayloadSchema.Type;

export interface TasksRouteSearchInput {
  readonly cursor?: string | undefined;
  readonly limit?: number | undefined;
  readonly scope?: ResourceScope | undefined;
  readonly userId?: string | undefined;
  readonly status?: TaskStatusFilter | undefined;
}

export function normalizeTaskItem(raw: {
  readonly id: string;
  readonly name: string;
  readonly done: boolean;
  readonly userId: string;
  readonly createdAt: string;
  readonly updatedAt: string;
}): TaskItem {
  return {
    id: raw.id,
    name: raw.name,
    done: raw.done,
    userId: raw.userId,
    createdAt: raw.createdAt,
    updatedAt: raw.updatedAt,
  };
}

export function normalizeTaskListPage(raw: {
  readonly data: ReadonlyArray<{
    readonly id: string;
    readonly name: string;
    readonly done: boolean;
    readonly userId: string;
    readonly createdAt: string;
    readonly updatedAt: string;
  }>;
  readonly meta: {
    readonly nextCursor: string | null;
    readonly hasMore: boolean;
  };
}): TaskListPage {
  return {
    data: raw.data.map(normalizeTaskItem),
    meta: {
      nextCursor: raw.meta.nextCursor,
      hasMore: raw.meta.hasMore,
    },
  };
}

/**
 * Resolves URL search params into RBAC-clamped `TasksQueryParams` (`ADR-0010`):
 * - Non-admin `scope=all` and foreign `userId` are clamped safely to `scope: "own"` and `userId: undefined`.
 * - `status` is intentionally excluded because it is strictly a client-side view filter.
 */
export function resolveEffectiveTasksParams(
  search: TasksRouteSearchInput,
  user: RbacUser | null | undefined,
): TasksQueryParams {
  const scope = clampResourceScope(user, "task", search.scope);
  const trimmedCursor = typeof search.cursor === "string" ? search.cursor.trim() : "";
  const cursor = trimmedCursor.length > 0 ? trimmedCursor : undefined;

  const limit =
    typeof search.limit === "number" &&
    Number.isInteger(search.limit) &&
    search.limit >= 1 &&
    search.limit <= 100
      ? search.limit
      : undefined;

  const rawUserId = typeof search.userId === "string" ? search.userId.trim() : "";
  const userId = canReadAny(user, "task") && rawUserId.length > 0 ? rawUserId : undefined;

  return {
    scope,
    ...(cursor !== undefined ? { cursor } : {}),
    ...(limit !== undefined ? { limit } : {}),
    ...(userId !== undefined ? { userId } : {}),
  };
}

/**
 * Stable string key for comparing or keying server-affecting query/SSE params
 * (`cursor`, `limit`, `scope`, `userId`) — excludes client-only `status`.
 */
export function tasksParamsKey(params: TasksQueryParams): string {
  return JSON.stringify([
    params.scope,
    params.userId ?? "",
    params.cursor ?? "",
    params.limit ?? "",
  ]);
}

export function filterTasksByStatus(
  tasks: ReadonlyArray<TaskItem>,
  status: TaskStatusFilter,
): ReadonlyArray<TaskItem> {
  switch (status) {
    case "active":
      return tasks.filter((task) => !task.done);
    case "completed":
      return tasks.filter((task) => task.done);
    default:
      return tasks;
  }
}

export const OPTIMISTIC_TASK_ID_PREFIX = "optimistic-";

export function isOptimisticTaskId(id: string): boolean {
  return id.startsWith(OPTIMISTIC_TASK_ID_PREFIX);
}

export function formatShortUserId(userId: string): string {
  if (userId.length <= 10) {
    return userId;
  }
  return `${userId.slice(0, 8)}…`;
}

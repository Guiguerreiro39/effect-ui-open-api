import * as Head from "@effect/ui/Head";
import * as Html from "@effect/ui/html/Html";
import * as Schema from "effect/Schema";
import { TasksWorkspace } from "#features/tasks/ui/tasks-workspace";
import { SessionProvider } from "#shared/auth/session-provider";
import { ResourceScopeSchema, TaskStatusFilterSchema } from "#shared/routing/routes";

export const TasksRoutePageProps = Schema.Struct({
  cursor: Schema.optional(Schema.String),
  limit: Schema.optional(Schema.Number),
  scope: Schema.optional(ResourceScopeSchema),
  userId: Schema.optional(Schema.String),
  status: Schema.optional(TaskStatusFilterSchema),
});
export type TasksRoutePageProps = typeof TasksRoutePageProps.Type;

/**
 * Thin `/tasks` route adapter (`ADR-0010`):
 * Feeds URL search params (`cursor`, `limit`, `scope`, `userId`, `status`) and the active
 * `SessionProvider` user into `TasksWorkspace` under a stable key so search param transitions
 * preserve `cursorHistory` without remounting the workspace.
 */
export const TasksRoutePage = Html.component({
  name: "TasksRoutePage",
  props: TasksRoutePageProps,
  model: Schema.Null,
  message: Schema.Never,
  reads: { session: SessionProvider },
}).make({
  init: () => null,
  update: ($) => $.model,
  head: () => [Head.title("Tasks")],
  view: (h) =>
    TasksWorkspace(h, {
      key: "tasks-workspace",
      props: {
        ...(h.props.cursor !== undefined ? { cursor: h.props.cursor } : {}),
        ...(h.props.limit !== undefined ? { limit: h.props.limit } : {}),
        ...(h.props.scope !== undefined ? { scope: h.props.scope } : {}),
        ...(h.props.userId !== undefined ? { userId: h.props.userId } : {}),
        ...(h.props.status !== undefined ? { status: h.props.status } : {}),
        user: h.reads.session.user,
      },
    }),
});

import * as Head from "@effect/ui/Head";
import * as Html from "@effect/ui/html/Html";
import * as Schema from "effect/Schema";
import { FilesRoute, FilesWorkspace } from "#features/files/ui/files-workspace";
import { canReadAny } from "#shared/auth/rbac";
import { SessionProvider } from "#shared/auth/session-provider";

export const FilesRoutePageProps = Schema.Struct({
  route: FilesRoute,
});
export type FilesRoutePageProps = typeof FilesRoutePageProps.Type;

/**
 * Thin `/files` route adapter (`ADR-0010`) passing URL search params and clamped RBAC
 * capability into `FilesWorkspace`.
 */
export const FilesRoutePage = Html.component({
  name: "FilesRoutePage",
  props: FilesRoutePageProps,
  model: Schema.Null,
  message: Schema.Never,
  reads: { session: SessionProvider },
}).make({
  init: () => null,
  update: ($) => $.model,
  head: () => [Head.title("Files")],
  view: (h) =>
    FilesWorkspace(h, {
      props: {
        route: h.props.route,
        canReadAll: canReadAny(h.reads.session.user, "file"),
      },
    }),
});

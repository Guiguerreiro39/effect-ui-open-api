import * as Route from "@effect/ui/Route";
import * as Schema from "effect/Schema";

export const ResourceScopeSchema = Schema.Literals(["own", "all"]);
export type ResourceScope = typeof ResourceScopeSchema.Type;

export const TaskStatusFilterSchema = Schema.Literals(["all", "active", "completed"]);
export type TaskStatusFilter = typeof TaskStatusFilterSchema.Type;

export const AppRoute = Route.union({
  Home: Route.make("/"),
  Tasks: Route.make("/tasks", {
    search: {
      cursor: Schema.optional(Schema.String),
      limit: Schema.optional(Schema.Number),
      scope: Schema.optional(ResourceScopeSchema),
      userId: Schema.optional(Schema.String),
      status: Schema.optional(TaskStatusFilterSchema),
    },
  }),
  Files: Route.make("/files", {
    search: {
      cursor: Schema.optional(Schema.String),
      limit: Schema.optional(Schema.Number),
      scope: Schema.optional(ResourceScopeSchema),
      userId: Schema.optional(Schema.String),
    },
  }),
  Login: Route.make("/login", {
    search: {
      redirect: Schema.optional(Schema.String),
    },
  }),
  Showcase: Route.make("/showcase"),
  NotFound: Route.make("/*"),
});

export type AppRoute = typeof AppRoute.Type;

export const ProtectedRoute = AppRoute.subset(["Home", "Tasks", "Files"]);
export type ProtectedRoute = typeof ProtectedRoute.Type;

export const PublicRoute = AppRoute.subset(["Login", "Showcase", "NotFound"]);
export type PublicRoute = typeof PublicRoute.Type;

export interface AppNavLink {
  readonly id: "Home" | "Tasks" | "Files" | "Showcase";
  readonly label: string;
  readonly href: string;
}

export const AUTHENTICATED_NAV_LINKS: ReadonlyArray<AppNavLink> = [
  { id: "Home", label: "Home", href: AppRoute.Home.href() },
  { id: "Tasks", label: "Tasks", href: AppRoute.Tasks.href() },
  { id: "Files", label: "Files", href: AppRoute.Files.href() },
  { id: "Showcase", label: "Showcase", href: AppRoute.Showcase.href() },
];

export const PUBLIC_NAV_LINKS: ReadonlyArray<AppNavLink> = [
  { id: "Showcase", label: "Showcase", href: AppRoute.Showcase.href() },
];

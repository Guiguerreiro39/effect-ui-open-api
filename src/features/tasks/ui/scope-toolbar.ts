import type * as Html from "@effect/ui/html/Html";
import { Users, X } from "lucide";
import { formatShortUserId } from "#features/tasks/model/schema";
import { cn } from "#shared/lib/cn";
import type { ResourceScope, TaskStatusFilter } from "#shared/routing/routes";
import { badgeClass } from "#shared/ui/badge";
import { Can, type CanSessionSource } from "#shared/ui/can";
import { Icon } from "#shared/ui/icon";

export interface ScopeToolbarOptions<Msg> {
  readonly status: TaskStatusFilter;
  readonly scope: ResourceScope;
  readonly filteredUserId: string | undefined;
  readonly counts: {
    readonly all: number;
    readonly active: number;
    readonly completed: number;
  };
  readonly onSelectStatus: (status: TaskStatusFilter) => Msg;
  readonly onSelectScope: (scope: ResourceScope) => Msg;
  readonly onClearUserFilter: Msg;
}

const STATUS_OPTIONS: ReadonlyArray<{
  readonly value: TaskStatusFilter;
  readonly label: string;
}> = [
  { value: "all", label: "All" },
  { value: "active", label: "Active" },
  { value: "completed", label: "Completed" },
];

const SCOPE_OPTIONS: ReadonlyArray<{
  readonly value: ResourceScope;
  readonly label: string;
}> = [
  { value: "own", label: "My Tasks" },
  { value: "all", label: "All Tasks" },
];

function segmentedButtonClass(active: boolean): string {
  return cn(
    "inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-sm font-semibold cursor-pointer select-none",
    "transition-[background-color,color,box-shadow] duration-150 motion-reduce:transition-none",
    "focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/35",
    active
      ? "bg-surface-container-lowest text-foreground shadow-xs"
      : "text-on-surface-variant hover:text-foreground",
  );
}

/**
 * Pure stateless toolbar hosting:
 * 1. URL-persisted client-side `status` filter (`all` | `active` | `completed`)
 * 2. `Can`-gated `Resource Scope` switcher (`own` | `all`, requires `task:read:any`)
 * 3. Dismissible admin `userId` drill-down chip (`"Filtered by user: <shortId> ×"`)
 */
export function ScopeToolbar<Msg>(
  h: Html.H<Msg> & CanSessionSource,
  options: ScopeToolbarOptions<Msg>,
) {
  return h.div.class("flex flex-wrap items-center justify-between gap-3").children(
    h.div
      .attr("role", "group")
      .attr("aria-label", "Filter tasks by status")
      .class("inline-flex items-center gap-1 rounded-2xl bg-surface-container p-1")
      .children(
        ...STATUS_OPTIONS.map((item) => {
          const active = options.status === item.value;
          const count = options.counts[item.value];
          return h.button
            .key(`status-${item.value}`)
            .attr("type", "button")
            .attr("aria-pressed", active ? "true" : "false")
            .attr("data-active", active ? "" : undefined)
            .class(segmentedButtonClass(active))
            .on("click", options.onSelectStatus(item.value))
            .children(
              h.span.children(item.label),
              h.span
                .class(
                  cn(
                    "rounded-full px-1.5 py-0.5 text-xs font-mono tabular-nums",
                    active
                      ? "bg-primary-fixed text-primary"
                      : "bg-surface-container-high text-on-surface-variant",
                  ),
                )
                .children(String(count)),
            );
        }),
      ),
    h.div.class("flex flex-wrap items-center gap-2.5").children(
      options.filteredUserId !== undefined
        ? h.span
            .attr("data-testid", "user-filter-chip")
            .class(badgeClass("tertiary", "gap-1.5 py-1 pl-3 pr-1.5 normal-case tracking-normal"))
            .children(
              h.span
                .class("text-xs font-semibold")
                .children(`Filtered by user: ${formatShortUserId(options.filteredUserId)}`),
              h.button
                .attr("type", "button")
                .attr("aria-label", "Clear user filter")
                .class(
                  "inline-flex size-5 items-center justify-center rounded-full hover:bg-tertiary-container/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer",
                )
                .on("click", options.onClearUserFilter)
                .children(Icon(h, X, { className: "size-3" })),
            )
        : undefined,
      Can(h, {
        permission: { task: ["read:any"] },
        children: () =>
          h.div
            .attr("role", "group")
            .attr("aria-label", "Task resource scope")
            .attr("data-testid", "resource-scope-switcher")
            .class("inline-flex items-center gap-1 rounded-2xl bg-surface-container p-1")
            .children(
              ...SCOPE_OPTIONS.map((item) => {
                const active = options.scope === item.value;
                return h.button
                  .key(`scope-${item.value}`)
                  .attr("type", "button")
                  .attr("aria-pressed", active ? "true" : "false")
                  .attr("data-active", active ? "" : undefined)
                  .class(segmentedButtonClass(active))
                  .on("click", options.onSelectScope(item.value))
                  .children(
                    item.value === "all" ? Icon(h, Users, { className: "size-3.5" }) : undefined,
                    item.label,
                  );
              }),
            ),
      }),
    ),
  );
}

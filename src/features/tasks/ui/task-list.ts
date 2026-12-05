import type * as Html from "@effect/ui/html/Html";
import { ChevronLeft, ChevronRight, ChevronsLeft, ClipboardList } from "lucide";
import type { TaskItem, TaskListMeta } from "#features/tasks/model/schema";
import { TaskItemView } from "#features/tasks/ui/task-item";
import type { ResourceScope, TaskStatusFilter } from "#shared/routing/routes";
import { Button } from "#shared/ui/button";
import type { CanSessionSource } from "#shared/ui/can";
import { Icon } from "#shared/ui/icon";
import { Spinner } from "#shared/ui/spinner";

export interface TaskListOptions<Msg> {
  readonly tasks: ReadonlyArray<TaskItem>;
  readonly meta: TaskListMeta | null;
  readonly loading: boolean;
  readonly status: TaskStatusFilter;
  readonly scope: ResourceScope;
  readonly currentUserId: string | undefined;
  readonly filteredUserId: string | undefined;
  readonly currentCursor: string | undefined;
  readonly cursorHistoryLength: number;
  readonly pendingDeleteIds: ReadonlyArray<string>;
  readonly onToggle: (taskId: string, nextDone: boolean) => Msg;
  readonly onDelete: (taskId: string) => Msg;
  readonly onSelectOwner: (userId: string) => Msg;
  readonly onShowAllStatus: Msg;
  readonly onClearUserFilter: Msg;
  readonly onNextPage: (nextCursor: string) => Msg;
  readonly onPreviousPage: Msg;
  readonly onFirstPage: Msg;
}

/**
 * Pure stateless task list with loading/empty states and cursor pagination controls (`ADR-0010`).
 * Supports **Next** (`meta.nextCursor`/`hasMore`), **Previous** (in-memory `cursorHistory` stack),
 * and **First Page** fallback when arriving on a deep-linked `?cursor=...`.
 */
export function TaskList<Msg>(h: Html.H<Msg> & CanSessionSource, options: TaskListOptions<Msg>) {
  if (options.loading) {
    return h.div
      .attr("role", "status")
      .attr("aria-live", "polite")
      .class(
        "flex items-center justify-center gap-2.5 rounded-2xl border border-outline-variant/40 bg-surface-container-low py-12 text-body-sm text-on-surface-variant",
      )
      .children(Spinner(h, { className: "size-5 text-primary" }), "Loading tasks…");
  }

  const nextCursor =
    options.meta?.hasMore === true &&
    typeof options.meta.nextCursor === "string" &&
    options.meta.nextCursor.length > 0
      ? options.meta.nextCursor
      : undefined;

  const hasPrevious = options.cursorHistoryLength > 0;
  const hasFirstPageFallback = !hasPrevious && options.currentCursor !== undefined;
  const showPagination = hasPrevious || hasFirstPageFallback || nextCursor !== undefined;

  const listContent =
    options.tasks.length === 0
      ? h.div
          .attr("data-testid", "tasks-empty-state")
          .class(
            "flex flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-outline-variant/60 bg-surface-container-low px-6 py-12 text-center",
          )
          .children(
            h.span
              .class(
                "inline-flex size-12 items-center justify-center rounded-2xl bg-surface-container-high text-on-surface-variant",
              )
              .children(Icon(h, ClipboardList, { className: "size-6" })),
            h.div
              .class("space-y-1 max-w-sm")
              .children(
                h.p
                  .class("text-title-md text-foreground font-display")
                  .children(
                    options.status === "active"
                      ? "No active tasks on this page"
                      : options.status === "completed"
                        ? "No completed tasks on this page"
                        : options.filteredUserId !== undefined
                          ? "No tasks for this user"
                          : "No tasks yet",
                  ),
                h.p
                  .class("text-body-sm text-on-surface-variant text-pretty")
                  .children(
                    options.status !== "all"
                      ? "Switch back to All to see every task on this page."
                      : options.filteredUserId !== undefined
                        ? "Clear the user filter to view all workspace tasks."
                        : "Create your first task above to start syncing changes in real time.",
                  ),
              ),
            options.status !== "all"
              ? Button(h, {
                  props: { type: "button" },
                  onPress: options.onShowAllStatus,
                  variant: "outline",
                  size: "sm",
                }).children("Show All Tasks")
              : options.filteredUserId !== undefined
                ? Button(h, {
                    props: { type: "button" },
                    onPress: options.onClearUserFilter,
                    variant: "outline",
                    size: "sm",
                  }).children("Clear User Filter")
                : undefined,
          )
      : h.ul
          .attr("aria-label", "Tasks")
          .class("space-y-2.5")
          .children(
            ...options.tasks.map((task) =>
              TaskItemView(h, {
                task,
                scope: options.scope,
                currentUserId: options.currentUserId,
                deleting: options.pendingDeleteIds.includes(task.id),
                onToggle: options.onToggle,
                onDelete: options.onDelete,
                onSelectOwner: options.onSelectOwner,
              }),
            ),
          );

  return h.div.class("space-y-4").children(
    listContent,
    showPagination
      ? h.nav
          .attr("aria-label", "Tasks pagination")
          .class(
            "flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-outline-variant/40",
          )
          .children(
            h.div.class("flex items-center gap-2").children(
              hasPrevious
                ? Button(h, {
                    props: { type: "button" },
                    onPress: options.onPreviousPage,
                    variant: "outline",
                    size: "sm",
                  }).children(Icon(h, ChevronLeft, { className: "size-4" }), "Previous")
                : hasFirstPageFallback
                  ? Button(h, {
                      props: { type: "button" },
                      onPress: options.onFirstPage,
                      variant: "outline",
                      size: "sm",
                    }).children(Icon(h, ChevronsLeft, { className: "size-4" }), "First Page")
                  : undefined,
            ),
            nextCursor !== undefined
              ? Button(h, {
                  props: { type: "button" },
                  onPress: options.onNextPage(nextCursor),
                  variant: "outline",
                  size: "sm",
                }).children("Next", Icon(h, ChevronRight, { className: "size-4" }))
              : undefined,
          )
      : undefined,
  );
}

import type * as Html from "@effect/ui/html/Html";
import { Calendar, Check, Trash2, User } from "lucide";
import { formatShortUserId, isOptimisticTaskId, type TaskItem } from "#features/tasks/model/schema";
import { cn } from "#shared/lib/cn";
import { formatUtcDate } from "#shared/lib/date";
import type { ResourceScope } from "#shared/routing/routes";
import { badgeClass } from "#shared/ui/badge";
import { Button } from "#shared/ui/button";
import { Can, type CanSessionSource } from "#shared/ui/can";
import { Checkbox, checkboxIndicatorClass, checkboxRootClass } from "#shared/ui/checkbox";
import { Icon } from "#shared/ui/icon";

export interface TaskItemViewOptions<Msg> {
  readonly task: TaskItem;
  readonly scope: ResourceScope;
  readonly currentUserId: string | undefined;
  readonly deleting: boolean;
  readonly onToggle: (taskId: string, nextDone: boolean) => Msg;
  readonly onDelete: (taskId: string) => Msg;
  readonly onSelectOwner: (userId: string) => Msg;
}

/**
 * Pure stateless task row (`ADR-0004`, `ADR-0010`, `DESIGN.md`).
 * - Optimistic (`optimistic-*`) tasks disable toggle and delete until `201` assigns the real ID.
 * - Completed rows use `bg-surface-container-low border-secondary-container` with `line-through decoration-primary`.
 * - Mutating controls are strictly `Can`-gated (`canAccessResource`).
 * - `createdAt` formats deterministically in UTC via `formatUtcDate`.
 */
export function TaskItemView<Msg>(
  h: Html.H<Msg> & CanSessionSource,
  options: TaskItemViewOptions<Msg>,
) {
  const { task, scope, currentUserId, deleting } = options;
  const isOptimistic = isOptimisticTaskId(task.id);
  const isOwnTask = currentUserId !== undefined && task.userId === currentUserId;
  const ownerLabel = isOwnTask ? "You" : formatShortUserId(task.userId);

  return h.li
    .key(task.id)
    .attr("data-testid", `task-row-${task.id}`)
    .attr("data-optimistic", isOptimistic ? "true" : undefined)
    .class(
      cn(
        "flex items-start justify-between gap-4 rounded-2xl border p-4",
        "transition-[background-color,border-color] duration-150 motion-reduce:transition-none",
        task.done
          ? "border-secondary-container bg-surface-container-low"
          : "border-outline-variant/40 bg-surface-container-lowest hover:bg-surface-container-low/60",
      ),
    )
    .children(
      h.div.class("flex items-start gap-3.5 min-w-0 flex-1").children(
        Can(h, {
          resource: "task",
          action: "update",
          ownerId: task.userId,
          children: () =>
            Checkbox(h, {
              key: `task-check-${task.id}`,
              props: {
                checked: task.done,
                disabled: isOptimistic || deleting,
              },
              onEmit: {
                Toggled: ({ checked }) => options.onToggle(task.id, checked),
              },
              view: (checkbox) =>
                checkbox
                  .root(
                    h.button
                      .attr(
                        "aria-label",
                        task.done
                          ? `Mark "${task.name}" as active`
                          : `Mark "${task.name}" as completed`,
                      )
                      .class(checkboxRootClass("mt-0.5")),
                  )
                  .children(
                    checkbox
                      .indicator(h.span.class(checkboxIndicatorClass()))
                      .children(Icon(h, Check, { className: "size-3.5" })),
                  ),
            }),
          fallback: () =>
            h.span
              .attr("aria-label", task.done ? "Completed" : "Active")
              .class(
                cn(
                  "mt-0.5 inline-flex size-5 shrink-0 items-center justify-center rounded-lg border-2",
                  task.done
                    ? "border-secondary bg-secondary text-secondary-foreground"
                    : "border-outline/50 bg-surface-container",
                ),
              )
              .children(task.done ? Icon(h, Check, { className: "size-3.5" }) : undefined),
        }),
        h.div.class("min-w-0 flex-1 space-y-1.5").children(
          h.div
            .class("flex flex-wrap items-center gap-2")
            .children(
              h.p
                .class(
                  cn(
                    "min-w-0 break-words text-body-md font-semibold leading-snug",
                    task.done
                      ? "line-through decoration-primary text-on-surface-variant"
                      : "text-foreground",
                  ),
                )
                .children(task.name),
              isOptimistic ? h.span.class(badgeClass("info")).children("Saving…") : undefined,
            ),
          h.div
            .class("flex flex-wrap items-center gap-2.5 text-body-sm text-on-surface-variant")
            .children(
              !isOptimistic
                ? h.span
                    .class("inline-flex items-center gap-1 tabular-nums")
                    .children(
                      Icon(h, Calendar, { className: "size-3.5 shrink-0" }),
                      h.time
                        .attr("datetime", task.createdAt)
                        .children(formatUtcDate(task.createdAt)),
                    )
                : undefined,
              scope === "all" && !isOptimistic
                ? h.button
                    .attr("type", "button")
                    .attr("data-testid", `task-owner-badge-${task.id}`)
                    .attr("aria-label", `Filter tasks by owner ${ownerLabel}`)
                    .class(
                      cn(
                        badgeClass(isOwnTask ? "secondary" : "outline"),
                        "cursor-pointer hover:bg-surface-container-high focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring normal-case tracking-normal",
                      ),
                    )
                    .on("click", options.onSelectOwner(task.userId))
                    .children(Icon(h, User, { className: "size-3" }), ownerLabel)
                : undefined,
            ),
        ),
      ),
      Can(h, {
        resource: "task",
        action: "delete",
        ownerId: task.userId,
        children: () =>
          Button(h, {
            element: h.button.attr("aria-label", `Delete task ${task.name}`),
            props: {
              type: "button",
              disabled: isOptimistic || deleting,
            },
            onPress: options.onDelete(task.id),
            variant: "ghost",
            size: "icon",
            className:
              "shrink-0 text-on-surface-variant hover:text-destructive hover:bg-destructive-container/60",
          }).children(Icon(h, Trash2, { className: "size-4" })),
      }),
    );
}

import type * as Html from "@effect/ui/html/Html";
import * as Option from "effect/Option";
import { CheckCircle2, CircleAlert, Clock, FileText, RotateCcw, Slash, Upload, X } from "lucide";
import { stageLabel, type UploadQueueItem } from "#features/files/model/queue";
import { formatFileSize } from "#features/files/model/upload-rules";
import { type BadgeVariant, badgeClass } from "#shared/ui/badge";
import { Button } from "#shared/ui/button";
import { Icon } from "#shared/ui/icon";
import { ProgressBar, type ProgressTone } from "#shared/ui/progress";

export interface UploadProgressListOptions<Msg> {
  readonly items: ReadonlyArray<UploadQueueItem>;
  readonly onCancel: (uploadId: string) => Msg;
  readonly onRetry: (uploadId: string) => Msg;
  readonly onDismiss: (uploadId: string) => Msg;
  readonly onClearFinished: Msg;
}

function statusBadgeVariant(status: UploadQueueItem["status"]): BadgeVariant {
  switch (status) {
    case "queued":
      return "outline";
    case "uploading":
      return "info";
    case "completed":
      return "success";
    case "canceled":
      return "warning";
    case "failed":
      return "destructive";
  }
}

function progressToneForStatus(status: UploadQueueItem["status"]): ProgressTone {
  switch (status) {
    case "completed":
      return "success";
    case "failed":
      return "destructive";
    case "canceled":
      return "warning";
    case "queued":
    case "uploading":
      return "info";
  }
}

function statusIcon(status: UploadQueueItem["status"]) {
  switch (status) {
    case "queued":
      return Clock;
    case "uploading":
      return Upload;
    case "completed":
      return CheckCircle2;
    case "canceled":
      return Slash;
    case "failed":
      return CircleAlert;
  }
}

/**
 * Stateless upload transfer queue panel (`ADR-0009`, `ADR-0010`).
 * Uses semantic OKLCH status tokens (`--info`, `--success`, `--warning`, `--destructive`)
 * paired with `lucide` icons, `@effect/ui-kit` `Progress`, and Cancel/Retry/Dismiss actions.
 */
export function UploadProgressList<Msg>(h: Html.H<Msg>, options: UploadProgressListOptions<Msg>) {
  if (options.items.length === 0) {
    return undefined;
  }

  const finishedCount = options.items.filter(
    (item) => item.status === "completed" || item.status === "failed" || item.status === "canceled",
  ).length;
  const activeCount = options.items.length - finishedCount;

  return h.section
    .attr("aria-label", "Upload queue")
    .attr("data-testid", "upload-queue")
    .class(
      "rounded-2xl border border-outline-variant/40 bg-surface-container-low p-4 sm:p-5 space-y-4",
    )
    .children(
      h.div.class("flex flex-wrap items-center justify-between gap-2").children(
        h.div
          .class("flex items-center gap-2.5")
          .children(
            h.h2.class("text-title-md text-foreground font-display").children("Upload Queue"),
            h.span
              .class(badgeClass(activeCount > 0 ? "info" : "secondary", "tabular-nums"))
              .children(
                activeCount > 0 ? `${activeCount} active` : `${options.items.length} total`,
              ),
          ),
        finishedCount > 0
          ? Button(h, {
              props: { type: "button" },
              onPress: options.onClearFinished,
              variant: "ghost",
              size: "sm",
            }).children("Clear Finished")
          : undefined,
      ),
      h.ul.class("space-y-3").children(
        ...options.items.map((item) => {
          const isInFlight = item.status === "queued" || item.status === "uploading";
          const canShowRetry =
            (item.status === "failed" || item.status === "canceled") && item.canRetry;
          const caption = stageLabel(item.status, item.stage);

          return h.li
            .key(item.uploadId)
            .attr("data-testid", `upload-item-${item.uploadId}`)
            .attr("data-upload-status", item.status)
            .class("rounded-2xl border border-outline-variant/40 bg-card p-4 space-y-3")
            .children(
              h.div.class("flex flex-wrap items-start justify-between gap-3").children(
                h.div
                  .class("flex items-start gap-3 min-w-0 flex-1")
                  .children(
                    h.span
                      .class(
                        "inline-flex size-9 shrink-0 items-center justify-center rounded-xl bg-surface-container text-on-surface-variant",
                      )
                      .children(Icon(h, FileText, { className: "size-4" })),
                    h.div
                      .class("min-w-0 flex-1 space-y-1")
                      .children(
                        h.div
                          .class("flex flex-wrap items-center gap-2")
                          .children(
                            h.p
                              .class("min-w-0 truncate text-sm font-semibold text-foreground")
                              .children(item.name),
                            h.span
                              .class(badgeClass(statusBadgeVariant(item.status)))
                              .children(
                                Icon(h, statusIcon(item.status), { className: "size-3" }),
                                caption,
                              ),
                            h.span.class(badgeClass("outline")).children(item.resolvedStrategy),
                          ),
                        h.p
                          .class("text-xs text-on-surface-variant font-mono tabular-nums")
                          .children(
                            `${formatFileSize(item.sizeBytes)}${item.mimeType ? ` · ${item.mimeType}` : ""}`,
                          ),
                      ),
                  ),
                h.div.class("flex items-center gap-1.5 shrink-0").children(
                  isInFlight
                    ? Button(h, {
                        props: { type: "button" },
                        onPress: options.onCancel(item.uploadId),
                        variant: "outline",
                        size: "sm",
                      }).children("Cancel")
                    : undefined,
                  canShowRetry
                    ? Button(h, {
                        props: { type: "button" },
                        onPress: options.onRetry(item.uploadId),
                        variant: "outline",
                        size: "sm",
                      }).children(Icon(h, RotateCcw, { className: "size-3.5" }), "Retry")
                    : undefined,
                  !isInFlight
                    ? Button(h, {
                        props: { type: "button" },
                        onPress: options.onDismiss(item.uploadId),
                        variant: "ghost",
                        size: "icon",
                        className: "size-8",
                      })
                        .attr("aria-label", `Dismiss ${item.name}`)
                        .children(Icon(h, X, { className: "size-4" }))
                    : undefined,
                ),
              ),
              ProgressBar(h, {
                key: `progress-${item.uploadId}`,
                value: item.status === "queued" ? 0 : item.progress,
                label: caption,
                valueText:
                  item.status === "failed" || item.status === "canceled"
                    ? `${item.progress}%`
                    : `${item.progress}%`,
                tone: progressToneForStatus(item.status),
              }),
              Option.isSome(item.error)
                ? h.p
                    .attr("role", "alert")
                    .class("text-xs font-medium text-destructive leading-relaxed")
                    .children(item.error.value)
                : undefined,
            );
        }),
      ),
    );
}

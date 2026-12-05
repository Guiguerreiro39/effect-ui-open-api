import type * as Html from "@effect/ui/html/Html";
import * as Option from "effect/Option";
import { Radio, RefreshCw, WifiOff } from "lucide";
import type { LiveConnectionStatus } from "#features/tasks/model/schema";
import { cn } from "#shared/lib/cn";
import { formatUtcDateTime } from "#shared/lib/date";
import { Button } from "#shared/ui/button";
import { Icon } from "#shared/ui/icon";
import { Tooltip, tooltipPopupClass, tooltipPositionerClass } from "#shared/ui/tooltip";

export interface LiveIndicatorOptions<Msg> {
  readonly status: LiveConnectionStatus;
  readonly lastPingAt: Option.Option<number>;
  readonly tooltipOpen: boolean;
  readonly onTooltipOpenChange: (open: boolean) => Msg;
  readonly onReconnect: Msg;
}

const STATUS_META: Record<
  LiveConnectionStatus,
  {
    readonly label: string;
    readonly pillClass: string;
    readonly dotClass: string;
  }
> = {
  connected: {
    label: "Live",
    pillClass: "bg-success-container text-on-success-container border-success/30",
    dotClass: "bg-success",
  },
  connecting: {
    label: "Connecting…",
    pillClass: "bg-warning-container text-on-warning-container border-warning/30",
    dotClass: "bg-warning",
  },
  reconnecting: {
    label: "Reconnecting…",
    pillClass: "bg-warning-container text-on-warning-container border-warning/30",
    dotClass: "bg-warning",
  },
  error: {
    label: "Disconnected",
    pillClass: "bg-destructive-container text-on-destructive-container border-destructive/30",
    dotClass: "bg-destructive",
  },
};

/**
 * Pure stateless SSE connection indicator (`ADR-0004`, `ADR-0010`, `DESIGN.md`).
 * - Styled exclusively with semantic OKLCH status tokens (never raw green/amber/rose literals).
 * - Formats `lastPingAt` post-mount only (starts `Option.none()` during SSR for hydration parity).
 * - Renders a **Reconnect** action button when `status === "error"`.
 */
export function LiveIndicator<Msg>(h: Html.H<Msg>, options: LiveIndicatorOptions<Msg>) {
  const meta = STATUS_META[options.status];
  const tooltipText = Option.match(options.lastPingAt, {
    onNone: () =>
      options.status === "connected"
        ? "Connected to live updates. Waiting for heartbeat…"
        : options.status === "error"
          ? "Live updates disconnected. Select Reconnect to resume."
          : "Establishing live task stream…",
    onSome: (timestamp) => `Last heartbeat: ${formatUtcDateTime(timestamp)}`,
  });

  const statusIcon =
    options.status === "connected"
      ? Icon(h, Radio, { className: "size-3.5" })
      : options.status === "error"
        ? Icon(h, WifiOff, { className: "size-3.5" })
        : Icon(h, RefreshCw, { className: "size-3.5 animate-spin motion-reduce:animate-none" });

  return h.div
    .attr("data-testid", "live-indicator")
    .attr("data-live-status", options.status)
    .class("inline-flex flex-wrap items-center gap-2")
    .children(
      Tooltip(h, {
        key: "tasks-live-tooltip",
        props: {
          open: options.tooltipOpen,
        },
        onEmit: {
          RequestedOpen: () => options.onTooltipOpenChange(true),
          RequestedClose: () => options.onTooltipOpenChange(false),
        },
        view: (tooltip) =>
          h.span.class("inline-flex").children(
            tooltip
              .trigger(
                h.button
                  .attr("type", "button")
                  .attr("role", "status")
                  .attr("aria-live", "polite")
                  .class(
                    cn(
                      "inline-flex items-center gap-2 rounded-full border px-3 py-1 text-label-md select-none",
                      "focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/35",
                      meta.pillClass,
                    ),
                  ),
              )
              .children(
                h.span
                  .attr("aria-hidden", "true")
                  .class(cn("size-2 rounded-full shrink-0", meta.dotClass)),
                statusIcon,
                h.span.children(meta.label),
              ),
            tooltip
              .positioner(h.div.class(tooltipPositionerClass()))
              .children(
                tooltip
                  .popup(h.div.class(tooltipPopupClass("font-mono text-xs")))
                  .children(tooltipText),
              ),
          ),
      }),
      options.status === "error"
        ? Button(h, {
            props: { type: "button" },
            onPress: options.onReconnect,
            variant: "outline",
            size: "sm",
          }).children(Icon(h, RefreshCw, { className: "size-3.5" }), "Reconnect")
        : undefined,
    );
}

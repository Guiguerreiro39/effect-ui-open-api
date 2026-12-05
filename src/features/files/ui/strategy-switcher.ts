import type * as Html from "@effect/ui/html/Html";
import type { UploadStrategy } from "#features/files/model/upload-rules";
import { cn } from "#shared/lib/cn";

export interface StrategySwitcherOptions<Msg> {
  readonly strategy: UploadStrategy;
  readonly onSelect: (strategy: UploadStrategy) => Msg;
}

const STRATEGIES: ReadonlyArray<{
  readonly value: UploadStrategy;
  readonly label: string;
  readonly hint: string;
}> = [
  {
    value: "auto",
    label: "Auto",
    hint: "≤ 10 MB direct · > 10 MB presigned",
  },
  {
    value: "direct",
    label: "Direct",
    hint: "Multipart API · up to 10 MB",
  },
  {
    value: "presigned",
    label: "Presigned",
    hint: "3-step object storage · up to 100 MB",
  },
];

/**
 * Stateless upload strategy selector (`ADR-0009`, `ADR-0010`).
 */
export function StrategySwitcher<Msg>(h: Html.H<Msg>, options: StrategySwitcherOptions<Msg>) {
  const activeHint =
    STRATEGIES.find((entry) => entry.value === options.strategy)?.hint ?? STRATEGIES[0]?.hint ?? "";

  return h.div.class("flex flex-col sm:flex-row sm:items-center justify-between gap-3").children(
    h.div
      .attr("role", "radiogroup")
      .attr("aria-label", "Upload transfer strategy")
      .class(
        "inline-flex flex-wrap items-center gap-1 rounded-2xl bg-surface-container p-1 border border-outline-variant/40",
      )
      .children(
        ...STRATEGIES.map((entry) => {
          const active = options.strategy === entry.value;
          return h.button
            .attr("type", "button")
            .attr("role", "radio")
            .attr("aria-checked", active ? "true" : "false")
            .attr("data-testid", `strategy-${entry.value}`)
            .on("click", options.onSelect(entry.value))
            .class(
              cn(
                "inline-flex items-center justify-center rounded-xl px-3.5 py-1.5 text-sm font-semibold cursor-pointer select-none",
                "transition-[background-color,color,box-shadow] duration-150 motion-reduce:transition-none",
                "focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/35",
                active
                  ? "bg-surface-container-lowest text-foreground shadow-xs"
                  : "text-on-surface-variant hover:text-foreground",
              ),
            )
            .children(entry.label);
        }),
      ),
    h.p
      .attr("data-testid", "strategy-hint")
      .class("text-body-sm text-on-surface-variant tabular-nums")
      .children(activeHint),
  );
}

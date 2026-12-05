import type * as Html from "@effect/ui/html/Html";
import * as KitProgress from "@effect/ui-kit/Progress";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "#shared/lib/cn";

export const Progress = KitProgress.Progress;
export const ProgressProps = KitProgress.ProgressProps;
export type ProgressStatus = KitProgress.ProgressStatus;

export const progressIndicatorVariants = cva(
  "h-full rounded-full transition-[width] duration-150 ease-out motion-reduce:transition-none",
  {
    variants: {
      tone: {
        default: "bg-primary",
        info: "bg-info",
        success: "bg-success",
        warning: "bg-warning",
        destructive: "bg-destructive",
      },
    },
    defaultVariants: {
      tone: "default",
    },
  },
);

export type ProgressTone = NonNullable<VariantProps<typeof progressIndicatorVariants>["tone"]>;

export interface StyledProgressBarOptions {
  readonly key?: string | undefined;
  readonly value: number | null;
  readonly min?: number | undefined;
  readonly max?: number | undefined;
  readonly label: string;
  readonly valueText?: string | undefined;
  readonly tone?: ProgressTone | undefined;
  readonly className?: string | undefined;
}

export function progressTrackClass(className?: string): string {
  return cn(
    "relative h-2.5 w-full overflow-hidden rounded-full bg-surface-container-highest",
    className,
  );
}

export function progressIndicatorClass(tone?: ProgressTone, className?: string): string {
  return cn(progressIndicatorVariants({ tone }), className);
}

/**
 * Accessible `@effect/ui-kit` `Progress` bar styled with `DESIGN.md` semantic OKLCH tones.
 */
export function ProgressBar<Msg>(h: Html.H<Msg>, options: StyledProgressBarOptions) {
  return Progress(h, {
    ...(options.key !== undefined ? { key: options.key } : {}),
    props: {
      value: options.value,
      ...(options.min !== undefined ? { min: options.min } : {}),
      ...(options.max !== undefined ? { max: options.max } : {}),
      ...(options.valueText !== undefined ? { valueText: options.valueText } : {}),
    },
    view: (progress) =>
      progress
        .root(h.div.class(cn("space-y-1.5", options.className)))
        .children(
          h.div
            .class("flex items-center justify-between gap-2 text-label-md text-on-surface-variant")
            .children(
              progress.label(h.span.class("truncate")).children(options.label),
              progress
                .value(h.span.class("font-mono tabular-nums shrink-0"))
                .children(progress.valueText ?? ""),
            ),
          progress
            .track(h.div.class(progressTrackClass()))
            .children(progress.indicator(h.div.class(progressIndicatorClass(options.tone)))),
        ),
  });
}

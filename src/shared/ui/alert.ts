import type * as Html from "@effect/ui/html/Html";
import type * as View from "@effect/ui/View";
import { cva, type VariantProps } from "class-variance-authority";
import { CircleAlert, CircleCheck, Info, TriangleAlert } from "lucide";
import { cn } from "#shared/lib/cn";
import { Icon } from "#shared/ui/icon";

export const alertVariants = cva(
  "relative flex w-full items-start gap-3 rounded-2xl border px-4 py-3 text-body-sm",
  {
    variants: {
      variant: {
        default: "border-outline-variant/60 bg-surface-container-low text-foreground",
        destructive: "border-destructive/40 bg-destructive-container text-on-destructive-container",
        success: "border-success/40 bg-success-container text-on-success-container",
        warning: "border-warning/40 bg-warning-container text-on-warning-container",
        info: "border-info/40 bg-info-container text-on-info-container",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  },
);

export type AlertVariant = NonNullable<VariantProps<typeof alertVariants>["variant"]>;

export interface StyledAlertOptions<Msg, R = never> {
  readonly variant?: AlertVariant | undefined;
  readonly title?: string | undefined;
  readonly role?: "alert" | "status" | undefined;
  readonly className?: string | undefined;
  readonly children: View.Input<Msg, R>;
}

function iconForVariant(variant: AlertVariant) {
  switch (variant) {
    case "destructive":
      return CircleAlert;
    case "success":
      return CircleCheck;
    case "warning":
      return TriangleAlert;
    case "info":
    case "default":
      return Info;
  }
}

export function Alert<Msg, R = never>(h: Html.H<Msg>, options: StyledAlertOptions<Msg, R>) {
  const variant = options.variant ?? "default";
  const role = options.role ?? (variant === "destructive" ? "alert" : "status");

  return h.div
    .attr("role", role)
    .class(cn(alertVariants({ variant }), options.className))
    .children(
      Icon(h, iconForVariant(variant), { className: "size-4 shrink-0 mt-0.5" }),
      h.div
        .class("min-w-0 flex-1 space-y-1")
        .children(
          options.title !== undefined
            ? h.p.class("font-semibold leading-snug").children(options.title)
            : undefined,
          h.div.class("leading-relaxed").children(options.children),
        ),
    );
}

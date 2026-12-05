import type * as Html from "@effect/ui/html/Html";
import type * as View from "@effect/ui/View";
import * as KitToast from "@effect/ui-kit/Toast";
import * as KitToaster from "@effect/ui-kit/Toaster";
import { X } from "lucide";
import { cn, POPOVER_RESET } from "#shared/lib/cn";
import { Icon } from "#shared/ui/icon";

export const ToastProvider = KitToast.ToastProvider;
export const Toaster = KitToaster.Toaster;
export const ToasterRelay = KitToaster.ToasterRelay;
export type ToastData = KitToast.ToastData;
export type ToastItem = KitToast.ToastItem;

const toastToneClass = (type: string | undefined): string => {
  switch (type) {
    case "success":
      return "border-success/40 bg-success-container text-on-success-container";
    case "error":
      return "border-destructive/40 bg-destructive-container text-on-destructive-container";
    case "warning":
      return "border-warning/40 bg-warning-container text-on-warning-container";
    case "info":
      return "border-info/40 bg-info-container text-on-info-container";
    default:
      return "border-outline-variant/60 bg-card text-card-foreground";
  }
};

export interface AppToastViewportOptions<Msg, R = never> {
  readonly key?: string | undefined;
  readonly timeout?: number | undefined;
  readonly limit?: number | undefined;
  readonly children: View.Content<Msg, R>;
}

/**
 * Root-mounted `ToastProvider` paired with `ToasterRelay` and a top-layer viewport
 * styled with `DESIGN.md` semantic status tokens and `POPOVER_RESET`.
 */
export function AppToastProvider<Msg, R = never>(
  h: Html.H<Msg>,
  options: AppToastViewportOptions<Msg, R>,
) {
  return ToastProvider(h, {
    ...(options.key !== undefined ? { key: options.key } : {}),
    props: {
      timeout: options.timeout ?? 5000,
      limit: options.limit ?? 3,
      swipeDirections: ["right", "down"],
    },
    view: (toastProvider) =>
      h.div.class("contents").children(
        ToasterRelay(h, {}),
        options.children,
        toastProvider
          .viewport(
            h.div
              .class(
                cn(
                  POPOVER_RESET,
                  "fixed right-4 bottom-4 flex w-full max-w-sm flex-col gap-2.5 p-2 pointer-events-none",
                ),
              )
              .attr("aria-label", "Notifications"),
          )
          .children(
            ...toastProvider.toasts.map((toast) =>
              toastProvider
                .root({
                  element: h.div
                    .key(toast.id)
                    .class(
                      cn(
                        "pointer-events-auto relative flex w-full items-start justify-between gap-3 rounded-2xl border p-4 shadow-tactile",
                        "transition-[opacity,transform] duration-150 motion-reduce:transition-none",
                        "data-starting-style:opacity-0 data-starting-style:translate-y-2 data-ending-style:opacity-0 data-ending-style:translate-x-4",
                        toastToneClass(toast.type),
                      ),
                    ),
                  toast,
                })
                .children(
                  toastProvider
                    .content({
                      element: h.div.class("min-w-0 flex-1 space-y-1"),
                      toast,
                    })
                    .children(
                      toast.title !== undefined &&
                        toastProvider
                          .title({
                            element: h.p.class("text-sm font-semibold leading-tight"),
                            toast,
                          })
                          .children(toast.title),
                      toast.description !== undefined &&
                        toastProvider
                          .description({
                            element: h.p.class("text-xs opacity-90 leading-relaxed"),
                            toast,
                          })
                          .children(toast.description),
                    ),
                  toastProvider
                    .close({
                      element: h.button
                        .class(
                          "inline-flex size-7 shrink-0 items-center justify-center rounded-lg opacity-75 transition-opacity hover:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer",
                        )
                        .attr("aria-label", "Dismiss notification"),
                      toast,
                    })
                    .children(Icon(h, X, { className: "size-3.5" })),
                ),
            ),
          ),
      ),
  });
}

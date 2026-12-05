import type * as Html from "@effect/ui/html/Html";
import { cn } from "#shared/lib/cn";

export function skeletonClass(className?: string): string {
  return cn(
    "animate-pulse motion-reduce:animate-none rounded-xl bg-surface-container-high",
    className,
  );
}

export function Skeleton<Msg>(h: Html.H<Msg>, className?: string) {
  return h.div.attr("aria-hidden", "true").class(skeletonClass(className));
}

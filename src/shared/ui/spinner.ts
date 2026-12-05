import type * as Html from "@effect/ui/html/Html";
import { LoaderCircle } from "lucide";
import { cn } from "#shared/lib/cn";
import { Icon } from "#shared/ui/icon";

export interface SpinnerOptions {
  readonly className?: string | undefined;
  readonly label?: string | undefined;
}

export function Spinner<Msg>(h: Html.H<Msg>, options: SpinnerOptions = {}) {
  return Icon(h, LoaderCircle, {
    className: cn("size-4 animate-spin motion-reduce:animate-none", options.className),
    label: options.label,
  });
}

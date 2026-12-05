import * as KitSlider from "@effect/ui-kit/Slider";
import { cn } from "#shared/lib/cn";

export const Slider = KitSlider.Slider;
export const SliderProps = KitSlider.SliderProps;
export const SliderEvents = KitSlider.SliderEvents;

export function sliderRootClass(className?: string): string {
  return cn("relative flex w-full flex-col gap-2 select-none data-disabled:opacity-50", className);
}

export function sliderValueClass(className?: string): string {
  return cn("font-mono text-label-md tabular-nums text-on-surface-variant", className);
}

export function sliderControlClass(className?: string): string {
  return cn(
    "relative flex h-6 w-full cursor-pointer touch-none items-center data-disabled:cursor-not-allowed",
    className,
  );
}

export function sliderTrackClass(className?: string): string {
  return cn(
    "relative h-2 w-full rounded-full bg-surface-container-high shadow-(--inset-shadow-input)",
    className,
  );
}

export function sliderIndicatorClass(className?: string): string {
  return cn(
    "absolute top-0 bottom-0 left-(--slider-indicator-start) w-(--slider-indicator-size) rounded-full bg-primary",
    className,
  );
}

export function sliderThumbClass(className?: string): string {
  return cn(
    "absolute top-1/2 left-(--slider-thumb-position) size-5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-primary bg-surface-container-lowest shadow-xs",
    "transition-[transform,box-shadow] duration-150 motion-reduce:transition-none",
    "hover:scale-110 data-dragging:scale-115 has-[:focus-visible]:ring-3 has-[:focus-visible]:ring-ring/35",
    className,
  );
}

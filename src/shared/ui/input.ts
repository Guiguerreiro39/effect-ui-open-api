import type * as Html from "@effect/ui/html/Html";
import * as KitInput from "@effect/ui-kit/Input";
import { cn } from "#shared/lib/cn";

export function inputClass(className?: string): string {
  return cn(
    "flex h-10 w-full rounded-xl border border-input bg-surface-container-lowest px-3.5 py-2 text-sm text-foreground shadow-(--inset-shadow-input)",
    "placeholder:text-on-surface-variant/75",
    "transition-[border-color,box-shadow,background-color] duration-150 motion-reduce:transition-none",
    "focus-visible:outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/25",
    "data-invalid:border-destructive data-invalid:focus-visible:border-destructive data-invalid:focus-visible:ring-destructive/25",
    "disabled:cursor-not-allowed disabled:opacity-50 data-disabled:cursor-not-allowed data-disabled:opacity-50",
    className,
  );
}

export interface StyledInputOptions<Msg, R = never> {
  readonly element?: KitInput.InputElement<Msg, R> | undefined;
  readonly props: KitInput.InputProps;
  readonly onUpdate?: ((event: { readonly value: string }) => NoInfer<Msg> | undefined) | undefined;
  readonly className?: string | undefined;
}

export function Input<Msg, R = never>(
  h: Html.H<Msg>,
  options: StyledInputOptions<Msg, R>,
): KitInput.InputElement<Msg, R> {
  const { element, props, onUpdate, className } = options;
  return KitInput.Input<Msg, R>(h, {
    ...(element !== undefined ? { element } : {}),
    props,
    ...(onUpdate !== undefined ? { onUpdate } : {}),
  }).class(inputClass(className));
}

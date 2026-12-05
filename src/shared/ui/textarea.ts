import type * as Html from "@effect/ui/html/Html";
import { cn } from "#shared/lib/cn";

export function textareaClass(className?: string): string {
  return cn(
    "flex min-h-24 w-full rounded-xl border border-input bg-surface-container-lowest px-3.5 py-2.5 text-sm text-foreground shadow-(--inset-shadow-input)",
    "placeholder:text-on-surface-variant/75",
    "transition-[border-color,box-shadow,background-color] duration-150 motion-reduce:transition-none",
    "focus-visible:outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/25",
    "data-invalid:border-destructive data-invalid:focus-visible:border-destructive data-invalid:focus-visible:ring-destructive/25",
    "disabled:cursor-not-allowed disabled:opacity-50 data-disabled:cursor-not-allowed data-disabled:opacity-50",
    className,
  );
}

export type TextareaElement<Msg, R = never> = Html.VoidElement<
  Msg,
  R,
  Html.EventsOf<"textarea">,
  HTMLTextAreaElement,
  "textarea"
>;

export interface StyledTextareaOptions<Msg, R = never> {
  readonly element?: TextareaElement<Msg, R> | undefined;
  readonly value: string;
  readonly disabled?: boolean | undefined;
  readonly rows?: number | undefined;
  readonly onUpdate?: ((value: string) => NoInfer<Msg> | undefined) | undefined;
  readonly className?: string | undefined;
}

export function Textarea<Msg, R = never>(
  h: Html.H<Msg>,
  options: StyledTextareaOptions<Msg, R>,
): TextareaElement<Msg, R> {
  const base = (options.element ?? h.textarea) as TextareaElement<Msg, R>;
  let builder = base
    .prop("value", options.value)
    .attr("disabled", options.disabled ? "" : undefined)
    .attr("data-disabled", options.disabled ? "" : undefined)
    .attr("rows", options.rows !== undefined ? String(options.rows) : undefined)
    .class(textareaClass(options.className));

  if (options.onUpdate !== undefined && !options.disabled) {
    const onUpdate = options.onUpdate;
    builder = builder.on("input", ({ value }) => onUpdate(value));
  }

  return builder;
}

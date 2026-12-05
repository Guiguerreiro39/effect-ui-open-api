import type * as Html from "@effect/ui/html/Html";
import type * as Validation from "@effect/ui/Validation";
import type * as View from "@effect/ui/View";
import * as KitField from "@effect/ui-kit/Field";
import * as KitFieldset from "@effect/ui-kit/Fieldset";
import * as KitForm from "@effect/ui-kit/Form";
import * as Option from "effect/Option";
import * as Redacted from "effect/Redacted";
import { Check, ChevronDown } from "lucide";
import type { AnyApiError, ApiErrorDetailIssue } from "#shared/api/errors";
import { cn } from "#shared/lib/cn";
import { Alert } from "#shared/ui/alert";
import { Button, type ButtonVariantProps } from "#shared/ui/button";
import { Checkbox, checkboxIndicatorClass, checkboxRootClass } from "#shared/ui/checkbox";
import { Icon } from "#shared/ui/icon";
import { Input } from "#shared/ui/input";
import { labelClass } from "#shared/ui/label";
import {
  Select,
  type SelectItem,
  selectItemClass,
  selectPopupClass,
  selectPositionerClass,
  selectTriggerClass,
} from "#shared/ui/select";
import { Spinner } from "#shared/ui/spinner";
import { Switch, switchRootClass, switchThumbClass } from "#shared/ui/switch";
import { Textarea } from "#shared/ui/textarea";

export const Form = KitForm.Form;
export const FormEvents = KitForm.FormEvents;
export const FormFocusInvalid = KitForm.FormFocusInvalid;
export const Field = KitField.Field;
export const Fieldset = KitFieldset.Fieldset;
export const fieldValidationProps = KitField.fieldValidationProps;

export interface ApplyValidationIssuesResult<Values> {
  readonly state: Validation.State<Values>;
  readonly formError: Option.Option<string>;
  readonly hasFieldErrors: boolean;
}

/**
 * Pure helper routing `422 ValidationError.issues` into `Validation.reject` for
 * known form field keys and `formError: Option<string>` (`FormErrorBanner`) for
 * root/unmapped issues (`ADR-0005`).
 */
export function applyValidationIssues<Fields extends Validation.Validation.Fields>(
  validation: Validation.Validation<Fields>,
  state: Validation.State<Validation.Validation.Values<Fields>>,
  issues: ReadonlyArray<ApiErrorDetailIssue>,
  fallbackMessage?: string,
): ApplyValidationIssuesResult<Validation.Validation.Values<Fields>> {
  const knownValues = state.values as Record<string, unknown>;
  const fieldErrors: Record<string, Array<string>> = {};
  const rootMessages: Array<string> = [];

  for (const issue of issues) {
    const message = issue.message?.trim() || "Invalid value";
    const firstSegment = issue.path?.[0];
    if (typeof firstSegment === "string" && Object.hasOwn(knownValues, firstSegment)) {
      const existing = fieldErrors[firstSegment] ?? [];
      existing.push(message);
      fieldErrors[firstSegment] = existing;
    } else {
      rootMessages.push(message);
    }
  }

  const hasFieldErrors = Object.keys(fieldErrors).length > 0;
  const nextState = hasFieldErrors
    ? validation.reject(
        state,
        fieldErrors as {
          readonly [K in Validation.Validation.Name<Fields>]?: ReadonlyArray<string>;
        },
      )
    : state;

  let formError: Option.Option<string> = Option.none();
  if (rootMessages.length > 0) {
    formError = Option.some(rootMessages.join(". "));
  } else if (
    !hasFieldErrors &&
    fallbackMessage !== undefined &&
    fallbackMessage.trim().length > 0
  ) {
    formError = Option.some(fallbackMessage.trim());
  }

  return {
    state: nextState,
    formError,
    hasFieldErrors,
  };
}

/**
 * Maps any normalized `AnyApiError` (or `AuthCommandError`-like error) onto
 * `Validation.State` + `FormErrorBanner` state.
 */
export function applyApiFormError<Fields extends Validation.Validation.Fields>(
  validation: Validation.Validation<Fields>,
  state: Validation.State<Validation.Validation.Values<Fields>>,
  error:
    | AnyApiError
    | {
        readonly _tag: string;
        readonly status?: number | undefined;
        readonly message: string;
        readonly issues?: ReadonlyArray<ApiErrorDetailIssue> | undefined;
      },
): ApplyValidationIssuesResult<Validation.Validation.Values<Fields>> {
  if (
    error._tag === "ValidationError" ||
    ("status" in error && error.status === 422 && "issues" in error && Array.isArray(error.issues))
  ) {
    const issues = "issues" in error && Array.isArray(error.issues) ? error.issues : [];
    return applyValidationIssues(validation, state, issues, error.message);
  }

  const message =
    "message" in error && typeof error.message === "string" && error.message.trim().length > 0
      ? error.message.trim()
      : "Something went wrong. Please try again.";

  return {
    state,
    formError: Option.some(message),
    hasFieldErrors: false,
  };
}

function renderFieldLabel<Msg, R>(
  h: Html.H<Msg>,
  labelNode: View.Input<Msg, R>,
  required: boolean,
) {
  return h.div
    .class("flex items-center gap-1")
    .children(
      labelNode,
      required
        ? h.span
            .attr("aria-hidden", "true")
            .class("text-sm font-semibold text-destructive")
            .children("*")
        : undefined,
    );
}

function renderFieldError<Msg>(
  errorEl: Html.Element<Msg, never, Html.EventsOf<"p">, HTMLParagraphElement, "p"> | undefined,
  validatedField: Validation.Field<unknown>,
) {
  if (validatedField._tag !== "Invalid") {
    return undefined;
  }
  return errorEl?.children(validatedField.errors[0]);
}

export interface TextFieldOptions<Msg> {
  readonly key: string;
  readonly label: string;
  readonly name?: string | undefined;
  readonly type?: "text" | "email" | "url" | "search" | "tel" | undefined;
  readonly placeholder?: string | undefined;
  readonly description?: string | undefined;
  readonly autoComplete?: string | undefined;
  readonly spellCheck?: boolean | undefined;
  readonly field: Validation.Field<string>;
  readonly disabled?: boolean | undefined;
  readonly className?: string | undefined;
  readonly onUpdate: (value: string) => Msg;
  readonly onBlur?: Msg | undefined;
}

export function TextField<Msg>(h: Html.H<Msg>, options: TextFieldOptions<Msg>) {
  const { field: validatedField } = options;
  return Field(h, {
    key: options.key,
    props: {
      ...fieldValidationProps(validatedField),
      described: options.description !== undefined,
      disabled: options.disabled,
    },
    view: (field) => {
      let inputBuilder = Input(h, {
        element: field.control(h.input),
        props: {
          value: validatedField.value,
          disabled: field.disabled,
        },
        onUpdate: ({ value }) => options.onUpdate(value),
      })
        .attr("type", options.type ?? "text")
        .attr("name", options.name)
        .attr("placeholder", options.placeholder)
        .attr("autocomplete", options.autoComplete)
        .attr(
          "spellcheck",
          options.spellCheck !== undefined
            ? options.spellCheck
              ? "true"
              : "false"
            : options.type === "email"
              ? "false"
              : undefined,
        );

      if (options.onBlur !== undefined) {
        inputBuilder = inputBuilder.on("blur", options.onBlur);
      }

      return field
        .root(h.div.class(cn("grid gap-1.5", options.className)))
        .children(
          renderFieldLabel(
            h,
            field.label(h.label.class(labelClass())).children(options.label),
            validatedField.required,
          ),
          inputBuilder,
          options.description !== undefined
            ? field
                .description(h.p.class("text-body-sm text-on-surface-variant"))
                .children(options.description)
            : undefined,
          renderFieldError(
            field.error(h.p.class("text-body-sm text-destructive font-medium")),
            validatedField,
          ),
        );
    },
  });
}

export interface TextareaFieldOptions<Msg> {
  readonly key: string;
  readonly label: string;
  readonly name?: string | undefined;
  readonly placeholder?: string | undefined;
  readonly description?: string | undefined;
  readonly rows?: number | undefined;
  readonly field: Validation.Field<string>;
  readonly disabled?: boolean | undefined;
  readonly className?: string | undefined;
  readonly onUpdate: (value: string) => Msg;
  readonly onBlur?: Msg | undefined;
}

export function TextareaField<Msg>(h: Html.H<Msg>, options: TextareaFieldOptions<Msg>) {
  const { field: validatedField } = options;
  return Field(h, {
    key: options.key,
    props: {
      ...fieldValidationProps(validatedField),
      described: options.description !== undefined,
      disabled: options.disabled,
    },
    view: (field) => {
      let textareaBuilder = Textarea(h, {
        element: field.control(h.textarea),
        value: validatedField.value,
        disabled: field.disabled,
        rows: options.rows,
        onUpdate: options.onUpdate,
      })
        .attr("name", options.name)
        .attr("placeholder", options.placeholder);

      if (options.onBlur !== undefined) {
        textareaBuilder = textareaBuilder.on("blur", options.onBlur);
      }

      return field
        .root(h.div.class(cn("grid gap-1.5", options.className)))
        .children(
          renderFieldLabel(
            h,
            field.label(h.label.class(labelClass())).children(options.label),
            validatedField.required,
          ),
          textareaBuilder,
          options.description !== undefined
            ? field
                .description(h.p.class("text-body-sm text-on-surface-variant"))
                .children(options.description)
            : undefined,
          renderFieldError(
            field.error(h.p.class("text-body-sm text-destructive font-medium")),
            validatedField,
          ),
        );
    },
  });
}

export interface PasswordFieldOptions<Msg> {
  readonly key: string;
  readonly label: string;
  readonly placeholder?: string | undefined;
  readonly description?: string | undefined;
  readonly autoComplete?: "current-password" | "new-password" | undefined;
  readonly field: Validation.Field<Redacted.Redacted<string>>;
  readonly disabled?: boolean | undefined;
  readonly className?: string | undefined;
  readonly onUpdate: (value: Redacted.Redacted<string>) => Msg;
  readonly onBlur?: Msg | undefined;
}

/**
 * Password `Field Primitive` (`ADR-0005`):
 * - Uses `Schema.Redacted(Schema.String)` values so passwords stay redacted in TEA Models and logs
 * - Strictly omits `name` on `<input>` so `@effect/ui-kit` `Form` `Submitted` never logs plaintext secrets
 */
export function PasswordField<Msg>(h: Html.H<Msg>, options: PasswordFieldOptions<Msg>) {
  const { field: validatedField } = options;
  return Field(h, {
    key: options.key,
    props: {
      ...fieldValidationProps(validatedField),
      described: options.description !== undefined,
      disabled: options.disabled,
    },
    view: (field) => {
      let inputBuilder = Input(h, {
        element: field.control(h.input),
        props: {
          value: Redacted.value(validatedField.value),
          disabled: field.disabled,
        },
        onUpdate: ({ value }) => options.onUpdate(Redacted.make(value)),
      })
        .attr("type", "password")
        .attr("placeholder", options.placeholder)
        .attr("autocomplete", options.autoComplete ?? "current-password");

      if (options.onBlur !== undefined) {
        inputBuilder = inputBuilder.on("blur", options.onBlur);
      }

      return field
        .root(h.div.class(cn("grid gap-1.5", options.className)))
        .children(
          renderFieldLabel(
            h,
            field.label(h.label.class(labelClass())).children(options.label),
            validatedField.required,
          ),
          inputBuilder,
          options.description !== undefined
            ? field
                .description(h.p.class("text-body-sm text-on-surface-variant"))
                .children(options.description)
            : undefined,
          renderFieldError(
            field.error(h.p.class("text-body-sm text-destructive font-medium")),
            validatedField,
          ),
        );
    },
  });
}

export interface SelectFieldOptions<Msg> {
  readonly key: string;
  readonly label: string;
  readonly name?: string | undefined;
  readonly placeholder?: string | undefined;
  readonly description?: string | undefined;
  readonly open: boolean;
  readonly items: ReadonlyArray<SelectItem>;
  readonly field: Validation.Field<string>;
  readonly disabled?: boolean | undefined;
  readonly className?: string | undefined;
  readonly onOpenChange: (open: boolean) => Msg;
  readonly onPick: (value: string) => Msg;
}

/**
 * Popup `SelectField` using `@effect/ui-kit`'s exact `field.focusWithin` + `field.member`
 * + `select.label` + `POPOVER_RESET` contract (`ADR-0005`).
 */
export function SelectField<Msg>(h: Html.H<Msg>, options: SelectFieldOptions<Msg>) {
  const { field: validatedField } = options;
  return Field(h, {
    key: options.key,
    props: {
      ...fieldValidationProps(validatedField),
      described: options.description !== undefined,
      disabled: options.disabled,
    },
    view: (field) =>
      Select(h, {
        key: `${options.key}-select`,
        props: {
          open: options.open,
          value: validatedField.value.length > 0 ? validatedField.value : null,
          items: options.items,
          name: options.name,
          disabled: field.disabled,
          alignItemWithTrigger: false,
        },
        onEmit: {
          RequestedOpen: () => options.onOpenChange(true),
          RequestedClose: () => options.onOpenChange(false),
          Picked: ({ value }) => (typeof value === "string" ? options.onPick(value) : undefined),
          Settled: () => undefined,
        },
        view: (select) =>
          field
            .root(h.div.class(cn("grid gap-1.5", options.className)))
            .children(
              renderFieldLabel(
                h,
                select.label(h.div.class(labelClass())).children(options.label),
                validatedField.required,
              ),
              field
                .focusWithin(h.div.class("relative"))
                .children(
                  select
                    .trigger(field.member(h.button.class(selectTriggerClass())))
                    .children(
                      select
                        .value(h.span.class("truncate"))
                        .children(options.placeholder ?? "Select…"),
                      select
                        .icon(h.span.class("text-on-surface-variant shrink-0"))
                        .children(Icon(h, ChevronDown, { className: "size-4" })),
                    ),
                  select
                    .positioner(h.div.class(selectPositionerClass()))
                    .children(
                      select
                        .popup(h.div.class(selectPopupClass()))
                        .children(
                          ...options.items.map((item) =>
                            select
                              .item({ element: h.div.class(selectItemClass()), value: item.value })
                              .children(
                                select.itemText(h.div.class("truncate")).children(item.label),
                                select
                                  .itemIndicator({ element: h.span, value: item.value })
                                  ?.children(
                                    Icon(h, Check, { className: "size-4 text-secondary" }),
                                  ),
                              ),
                          ),
                        ),
                    ),
                ),
              options.description !== undefined
                ? field
                    .description(h.p.class("text-body-sm text-on-surface-variant"))
                    .children(options.description)
                : undefined,
              renderFieldError(
                field.error(h.p.class("text-body-sm text-destructive font-medium")),
                validatedField,
              ),
            ),
      }),
  });
}

export interface CheckboxFieldOptions<Msg> {
  readonly key: string;
  readonly label: string;
  readonly name?: string | undefined;
  readonly description?: string | undefined;
  readonly field: Validation.Field<boolean>;
  readonly disabled?: boolean | undefined;
  readonly className?: string | undefined;
  readonly onToggle: (checked: boolean) => Msg;
}

export function CheckboxField<Msg>(h: Html.H<Msg>, options: CheckboxFieldOptions<Msg>) {
  const { field: validatedField } = options;
  return Field(h, {
    key: options.key,
    props: {
      ...fieldValidationProps(validatedField),
      described: options.description !== undefined,
      disabled: options.disabled,
    },
    view: (field) =>
      field.root(h.div.class(cn("grid gap-1.5", options.className))).children(
        Checkbox(h, {
          key: `${options.key}-checkbox`,
          props: {
            checked: validatedField.value,
            disabled: field.disabled,
            name: options.name,
            required: validatedField.required,
          },
          onEmit: {
            Toggled: ({ checked }) => options.onToggle(checked),
          },
          view: (checkbox) =>
            h.div
              .class("flex items-start gap-3")
              .children(
                checkbox
                  .root(field.control(h.button.class(checkboxRootClass("mt-0.5"))))
                  .children(
                    checkbox
                      .indicator(h.span.class(checkboxIndicatorClass()))
                      .children(Icon(h, Check, { className: "size-3.5" })),
                  ),
                h.div
                  .class("grid gap-1")
                  .children(
                    renderFieldLabel(
                      h,
                      field
                        .label(h.label.class(labelClass("cursor-pointer leading-snug")))
                        .children(options.label),
                      validatedField.required,
                    ),
                    options.description !== undefined
                      ? field
                          .description(h.p.class("text-body-sm text-on-surface-variant"))
                          .children(options.description)
                      : undefined,
                  ),
              ),
        }),
        renderFieldError(
          field.error(h.p.class("text-body-sm text-destructive font-medium")),
          validatedField,
        ),
      ),
  });
}

export interface SwitchFieldOptions<Msg> {
  readonly key: string;
  readonly label: string;
  readonly name?: string | undefined;
  readonly description?: string | undefined;
  readonly field: Validation.Field<boolean>;
  readonly disabled?: boolean | undefined;
  readonly className?: string | undefined;
  readonly onToggle: (checked: boolean) => Msg;
}

export function SwitchField<Msg>(h: Html.H<Msg>, options: SwitchFieldOptions<Msg>) {
  const { field: validatedField } = options;
  return Field(h, {
    key: options.key,
    props: {
      ...fieldValidationProps(validatedField),
      described: options.description !== undefined,
      disabled: options.disabled,
    },
    view: (field) =>
      field.root(h.div.class(cn("grid gap-1.5", options.className))).children(
        Switch(h, {
          props: {
            checked: validatedField.value,
            disabled: field.disabled,
            name: options.name,
            required: validatedField.required,
          },
          onToggle: ({ checked }) => options.onToggle(checked),
          view: (parts) =>
            h.div
              .class("flex items-center justify-between gap-4")
              .children(
                h.div
                  .class("grid gap-1")
                  .children(
                    field
                      .label(h.label.class(labelClass("cursor-pointer leading-snug")))
                      .children(options.label),
                    options.description !== undefined
                      ? field
                          .description(h.p.class("text-body-sm text-on-surface-variant"))
                          .children(options.description)
                      : undefined,
                  ),
                parts
                  .root(field.control(h.button.class(switchRootClass())))
                  .children(parts.thumb(h.span.class(switchThumbClass()))),
              ),
        }),
        renderFieldError(
          field.error(h.p.class("text-body-sm text-destructive font-medium")),
          validatedField,
        ),
      ),
  });
}

export interface FormErrorBannerOptions {
  readonly error: Option.Option<string>;
  readonly className?: string | undefined;
}

export function FormErrorBanner<Msg>(h: Html.H<Msg>, options: FormErrorBannerOptions) {
  if (Option.isNone(options.error)) {
    return undefined;
  }
  return Alert(h, {
    variant: "destructive",
    role: "alert",
    className: options.className,
    children: options.error.value,
  });
}

export interface SubmitButtonOptions {
  readonly label: string;
  readonly submittingLabel: string;
  readonly submitting: boolean;
  readonly disabled?: boolean | undefined;
  readonly variant?: ButtonVariantProps["variant"] | undefined;
  readonly size?: ButtonVariantProps["size"] | undefined;
  readonly className?: string | undefined;
}

/**
 * Accessible form submit CTA (`ADR-0005`):
 * - Sets `focusableWhenDisabled: true` so keyboard focus is preserved while submitting
 * - Renders an inline `Spinner` + pre-rendered `sr-only` `role="status"` live region
 */
export function SubmitButton<Msg>(h: Html.H<Msg>, options: SubmitButtonOptions) {
  const isDisabled = options.submitting || options.disabled === true;
  return h.div.class("contents").children(
    Button(h, {
      props: {
        type: "submit",
        disabled: isDisabled,
        focusableWhenDisabled: true,
      },
      variant: options.variant ?? "default",
      size: options.size ?? "default",
      className: options.className,
    }).children(
      options.submitting ? Spinner(h, { className: "size-4" }) : undefined,
      options.submitting ? options.submittingLabel : options.label,
    ),
    h.span
      .attr("role", "status")
      .attr("aria-live", "polite")
      .class("sr-only")
      .children(options.submitting ? options.submittingLabel : ""),
  );
}

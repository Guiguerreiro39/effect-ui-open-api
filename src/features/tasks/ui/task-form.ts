import type * as Html from "@effect/ui/html/Html";
import type * as Renderer from "@effect/ui/Renderer";
import type * as Validation from "@effect/ui/Validation";
import type * as Option from "effect/Option";
import { Plus } from "lucide";
import { Button } from "#shared/ui/button";
import { Form, FormErrorBanner, TextField } from "#shared/ui/form";
import { Icon } from "#shared/ui/icon";

export interface TaskFormOptions<Msg> {
  readonly formRef: Renderer.Ref<HTMLFormElement>;
  readonly nameField: Validation.Field<string>;
  readonly formError: Option.Option<string>;
  readonly pendingCreates: number;
  readonly onUpdateName: (value: string) => Msg;
  readonly onBlurName: Msg;
  readonly onSubmit: Msg;
}

/**
 * Pure stateless quick-add task form (`ADR-0005`, `ADR-0010`).
 * Keeps input interactive during concurrent optimistic creates so rapid multi-task entry
 * never blocks on previous HTTP responses.
 */
export function TaskForm<Msg>(h: Html.H<Msg>, options: TaskFormOptions<Msg>) {
  return Form(h, {
    key: "create-task-form",
    onEmit: () => options.onSubmit,
    view: (form) =>
      form
        .root(
          h.form.ref(options.formRef).attr("aria-label", "Create a new task").class("space-y-3"),
        )
        .children(
          FormErrorBanner(h, { error: options.formError }),
          h.div.class("flex flex-col sm:flex-row sm:items-end gap-3").children(
            TextField(h, {
              key: "task-name-field",
              label: "New Task",
              name: "name",
              autoComplete: "off",
              placeholder: "Draft architecture notes…",
              field: options.nameField,
              className: "flex-1 min-w-0",
              onUpdate: options.onUpdateName,
              onBlur: options.onBlurName,
            }),
            Button(h, {
              props: { type: "submit" },
              variant: "default",
              size: "default",
              className: "shrink-0 sm:self-end",
            }).children(Icon(h, Plus, { className: "size-4" }), "Add Task"),
          ),
          options.pendingCreates > 0
            ? h.p
                .attr("role", "status")
                .attr("aria-live", "polite")
                .class("text-body-sm text-on-surface-variant tabular-nums")
                .children(
                  options.pendingCreates === 1
                    ? "Saving 1 new task…"
                    : `Saving ${options.pendingCreates} new tasks…`,
                )
            : undefined,
        ),
  });
}

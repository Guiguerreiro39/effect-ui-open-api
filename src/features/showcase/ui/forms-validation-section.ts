import * as Html from "@effect/ui/html/Html";
import * as UiSchema from "@effect/ui/UiSchema";
import * as Option from "effect/Option";
import * as Redacted from "effect/Redacted";
import * as Schema from "effect/Schema";
import { RotateCcw, ShieldAlert } from "lucide";
import {
  SHOWCASE_ROLE_ITEMS,
  ShowcaseFeedbackValidation,
} from "#features/showcase/model/showcase-data";
import { Alert } from "#shared/ui/alert";
import { Badge } from "#shared/ui/badge";
import { Button } from "#shared/ui/button";
import { cardClass } from "#shared/ui/card";
import {
  applyValidationIssues,
  CheckboxField,
  Fieldset,
  Form,
  FormErrorBanner,
  FormFocusInvalid,
  PasswordField,
  SelectField,
  SubmitButton,
  SwitchField,
  TextareaField,
  TextField,
} from "#shared/ui/form";
import { Icon } from "#shared/ui/icon";

const ShowcaseFormRef = Html.ref("ShowcaseValidationForm", "form");

const FormsValidationMessage = UiSchema.TaggedEnum({
  UpdatedFullName: { value: Schema.String },
  BlurredFullName: {},
  UpdatedEmail: { value: Schema.String },
  BlurredEmail: {},
  ChangedRoleOpen: { open: Schema.Boolean },
  PickedRole: { value: Schema.String },
  UpdatedAccessKey: { value: Schema.Redacted(Schema.String) },
  BlurredAccessKey: {},
  UpdatedNotes: { value: Schema.String },
  BlurredNotes: {},
  ToggledAcceptPolicy: { checked: Schema.Boolean },
  ToggledLiveTelemetry: { checked: Schema.Boolean },
  SubmittedForm: {},
  SimulatedServer422: {},
  ResetForm: {},
});

const INITIAL_VALUES = {
  fullName: "",
  email: "",
  role: "",
  accessKey: Redacted.make(""),
  notes: "",
  acceptPolicy: false,
  liveTelemetry: true,
} as const;

/**
 * Section 4: `Validation`-backed Forms (`ADR-0005`).
 * Leaf component keeping `Schema.Redacted` (`accessKey`) isolated from parent SSR state.
 * Exercises `Form`, `Fieldset`, `TextField`, `TextareaField`, `PasswordField`,
 * `SelectField`, `CheckboxField`, `SwitchField`, `FormErrorBanner`, `SubmitButton`,
 * `applyValidationIssues`, and `FormFocusInvalid`.
 */
export const FormsValidationSection = Html.component({
  name: "FormsValidationSection",
  model: Schema.Struct({
    form: ShowcaseFeedbackValidation.State,
    roleSelectOpen: Schema.Boolean,
    formError: Schema.Option(Schema.String),
    submittedSummary: Schema.Option(Schema.String),
    submitting: Schema.Boolean,
  }),
  message: FormsValidationMessage,
}).make({
  init: () => ({
    form: ShowcaseFeedbackValidation.init(INITIAL_VALUES),
    roleSelectOpen: false,
    formError: Option.none(),
    submittedSummary: Option.none(),
    submitting: false,
  }),
  update: {
    UpdatedFullName: ($, { value }) =>
      $.evolve({
        form: ShowcaseFeedbackValidation.change("fullName", value),
        formError: Option.none(),
        submittedSummary: Option.none(),
      }),
    BlurredFullName: ($) => $.evolve({ form: ShowcaseFeedbackValidation.blur("fullName") }),
    UpdatedEmail: ($, { value }) =>
      $.evolve({
        form: ShowcaseFeedbackValidation.change("email", value),
        formError: Option.none(),
        submittedSummary: Option.none(),
      }),
    BlurredEmail: ($) => $.evolve({ form: ShowcaseFeedbackValidation.blur("email") }),
    ChangedRoleOpen: ($, { open }) =>
      $.evolve({
        roleSelectOpen: open,
        form: open ? $.model.form : ShowcaseFeedbackValidation.blur($.model.form, "role"),
      }),
    PickedRole: ($, { value }) =>
      $.evolve({
        roleSelectOpen: false,
        form: ShowcaseFeedbackValidation.change("role", value),
        formError: Option.none(),
        submittedSummary: Option.none(),
      }),
    UpdatedAccessKey: ($, { value }) =>
      $.evolve({
        form: ShowcaseFeedbackValidation.change("accessKey", value),
        formError: Option.none(),
        submittedSummary: Option.none(),
      }),
    BlurredAccessKey: ($) => $.evolve({ form: ShowcaseFeedbackValidation.blur("accessKey") }),
    UpdatedNotes: ($, { value }) =>
      $.evolve({
        form: ShowcaseFeedbackValidation.change("notes", value),
        formError: Option.none(),
        submittedSummary: Option.none(),
      }),
    BlurredNotes: ($) => $.evolve({ form: ShowcaseFeedbackValidation.blur("notes") }),
    ToggledAcceptPolicy: ($, { checked }) =>
      $.evolve({
        form: ShowcaseFeedbackValidation.change("acceptPolicy", checked),
        formError: Option.none(),
        submittedSummary: Option.none(),
      }),
    ToggledLiveTelemetry: ($, { checked }) =>
      $.evolve({
        form: ShowcaseFeedbackValidation.change("liveTelemetry", checked),
        submittedSummary: Option.none(),
      }),
    SubmittedForm: ($) => {
      if ($.model.submitting) {
        return $.model;
      }
      const nextForm = ShowcaseFeedbackValidation.submit($.model.form);
      const validated = ShowcaseFeedbackValidation.validate(nextForm);
      return Option.match(validated.value, {
        onNone: () =>
          $.evolve({
            form: nextForm,
            submittedSummary: Option.none(),
          }).run(FormFocusInvalid.make({ ref: ShowcaseFormRef })),
        onSome: (values) =>
          $.evolve({
            form: nextForm,
            formError: Option.none(),
            submittedSummary: Option.some(
              `Validated ${values.fullName} (${values.role}) · ${values.email} · Telemetry ${values.liveTelemetry ? "enabled" : "paused"} (access key redacted).`,
            ),
          }),
      });
    },
    SimulatedServer422: ($) => {
      const applied = applyValidationIssues(ShowcaseFeedbackValidation, $.model.form, [
        { path: ["email"], message: "This work email is already provisioned in the studio" },
        { path: [], message: "Simulated 422 ValidationError routed to field + banner" },
      ]);
      return $.evolve({
        form: applied.state,
        formError: applied.formError,
        submittedSummary: Option.none(),
      }).run(FormFocusInvalid.make({ ref: ShowcaseFormRef }));
    },
    ResetForm: ($) =>
      $.set({
        form: ShowcaseFeedbackValidation.init(INITIAL_VALUES),
        roleSelectOpen: false,
        formError: Option.none(),
        submittedSummary: Option.none(),
        submitting: false,
      }),
  },
  view: (h, model) => {
    const validated = ShowcaseFeedbackValidation.validate(model.form);

    return h.section
      .attr("aria-labelledby", "showcase-forms-heading")
      .attr("data-testid", "showcase-forms-section")
      .class(cardClass("rounded-3xl p-6 space-y-6"))
      .children(
        h.div
          .class("flex flex-wrap items-start justify-between gap-4")
          .children(
            h.div
              .class("space-y-1 max-w-2xl")
              .children(
                h.h2
                  .attr("id", "showcase-forms-heading")
                  .class("text-headline-md font-display text-foreground text-balance")
                  .children("Validation-Backed Field Primitives"),
                h.p
                  .class("text-body-sm text-on-surface-variant text-pretty")
                  .children(
                    "Pure Effect Validation (mode: onBlur), Fieldset cascading disabled state, FormFocusInvalid, Schema.Redacted secrets, and 422 issue routing.",
                  ),
              ),
            Badge(h, { variant: "info" }).children("mode: onBlur · Schema.Redacted"),
          ),
        FormErrorBanner(h, { error: model.formError }),
        Option.isSome(model.submittedSummary)
          ? Alert(h, {
              variant: "success",
              title: "Validation Passed",
              children: model.submittedSummary.value,
            }).attr("data-testid", "showcase-form-success")
          : undefined,
        Form(h, {
          onEmit: {
            Submitted: () => FormsValidationMessage.SubmittedForm(),
          },
          view: (form) =>
            form.root(h.form.ref(ShowcaseFormRef).class("space-y-5")).children(
              Fieldset(h, {
                props: { disabled: model.submitting },
                view: (fieldset) =>
                  fieldset.root(h.fieldset.class("space-y-4")).children(
                    fieldset
                      .legend(h.legend.class("text-label-sm uppercase text-on-surface-variant"))
                      .children("Studio Access Request"),
                    h.div.class("grid gap-4 md:grid-cols-2").children(
                      TextField(h, {
                        key: "showcase-full-name",
                        name: "fullName",
                        label: "Full Name",
                        placeholder: "Ada Lovelace…",
                        autoComplete: "name",
                        field: validated.fields.fullName,
                        onUpdate: (value) => FormsValidationMessage.UpdatedFullName({ value }),
                        onBlur: FormsValidationMessage.BlurredFullName(),
                      }),
                      TextField(h, {
                        key: "showcase-email",
                        name: "email",
                        type: "email",
                        label: "Work Email",
                        placeholder: "ada@studio.dev…",
                        autoComplete: "email",
                        spellCheck: false,
                        field: validated.fields.email,
                        onUpdate: (value) => FormsValidationMessage.UpdatedEmail({ value }),
                        onBlur: FormsValidationMessage.BlurredEmail(),
                      }),
                      SelectField(h, {
                        key: "showcase-role",
                        name: "role",
                        label: "Primary Role",
                        placeholder: "Choose a studio role…",
                        field: validated.fields.role,
                        open: model.roleSelectOpen,
                        items: SHOWCASE_ROLE_ITEMS,
                        onOpenChange: (open) => FormsValidationMessage.ChangedRoleOpen({ open }),
                        onPick: (value) => FormsValidationMessage.PickedRole({ value }),
                      }),
                      PasswordField(h, {
                        key: "showcase-access-key",
                        label: "Access Key (Redacted)",
                        placeholder: "Minimum 8 characters…",
                        description: "Stored as Schema.Redacted; omitted from Form Submitted logs.",
                        autoComplete: "new-password",
                        field: validated.fields.accessKey,
                        onUpdate: (value) => FormsValidationMessage.UpdatedAccessKey({ value }),
                        onBlur: FormsValidationMessage.BlurredAccessKey(),
                      }),
                    ),
                    TextareaField(h, {
                      key: "showcase-notes",
                      name: "notes",
                      label: "Architecture Notes",
                      placeholder: "Describe how your team plans to use Effect UI…",
                      rows: 3,
                      field: validated.fields.notes,
                      onUpdate: (value) => FormsValidationMessage.UpdatedNotes({ value }),
                      onBlur: FormsValidationMessage.BlurredNotes(),
                    }),
                    h.div
                      .class(
                        "grid gap-4 rounded-2xl border border-outline-variant/40 bg-surface-container-low p-4 md:grid-cols-2",
                      )
                      .children(
                        CheckboxField(h, {
                          key: "showcase-accept-policy",
                          name: "acceptPolicy",
                          label: "Enforce single-source OKLCH tokens",
                          description: "Blocks hardcoded hex values in CI via theme-hygiene.",
                          field: validated.fields.acceptPolicy,
                          onToggle: (checked) =>
                            FormsValidationMessage.ToggledAcceptPolicy({ checked }),
                        }),
                        SwitchField(h, {
                          key: "showcase-live-telemetry",
                          name: "liveTelemetry",
                          label: "Enable W3C trace propagation",
                          description: "Attach traceparent headers to outbound API calls.",
                          field: validated.fields.liveTelemetry,
                          onToggle: (checked) =>
                            FormsValidationMessage.ToggledLiveTelemetry({ checked }),
                        }),
                      ),
                  ),
              }),
              h.div.class("flex flex-wrap items-center gap-3 pt-1").children(
                SubmitButton(h, {
                  label: "Validate & Submit",
                  submittingLabel: "Validating…",
                  submitting: model.submitting,
                }),
                Button(h, {
                  variant: "outline",
                  onPress: FormsValidationMessage.SimulatedServer422(),
                }).children(
                  Icon(h, ShieldAlert, { className: "size-4 text-destructive" }),
                  "Simulate 422 Error",
                ),
                Button(h, {
                  variant: "ghost",
                  onPress: FormsValidationMessage.ResetForm(),
                }).children(Icon(h, RotateCcw, { className: "size-4" }), "Reset"),
              ),
            ),
        }),
      );
  },
});

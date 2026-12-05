import * as Command from "@effect/ui/Command";
import * as Component from "@effect/ui/Component";
import * as Html from "@effect/ui/html/Html";
import * as UiSchema from "@effect/ui/UiSchema";
import * as Option from "effect/Option";
import * as Redacted from "effect/Redacted";
import * as Schema from "effect/Schema";
import { AuthCommandError, SignUpCommand } from "#features/auth/api/commands";
import { SignUpValidation } from "#features/auth/model/validation";
import {
  applyApiFormError,
  Form,
  FormErrorBanner,
  FormFocusInvalid,
  PasswordField,
  SubmitButton,
  TextField,
} from "#shared/ui/form";

const SignUpFormRef = Html.ref("SignUpForm", "form");

export const SignUpFormModel = Schema.Struct({
  form: SignUpValidation.State,
  submitting: Schema.Boolean,
  formError: Schema.Option(Schema.String),
});
export type SignUpFormModel = typeof SignUpFormModel.Type;

export const SignUpFormMessage = UiSchema.TaggedEnum({
  UpdatedName: { value: Schema.String },
  BlurredName: {},
  UpdatedEmail: { value: Schema.String },
  BlurredEmail: {},
  UpdatedPassword: { value: Schema.Redacted(Schema.String) },
  BlurredPassword: {},
  SubmittedForm: {},
  SucceededSignUp: {},
  FailedSignUp: { error: AuthCommandError },
});
export type SignUpFormMessage = typeof SignUpFormMessage.Type;

/**
 * Unprovided `SignUpForm` leaf component (`ADR-0005`, `ADR-0010`):
 * - Enforces Better Auth's `minLength: 8` password rule on Sign Up
 * - Uses `Schema.Redacted(Schema.String)` password (omitting `name` on `<input>`)
 * - Synchronous TEA double-submit guard + `applyApiFormError` + `FormFocusInvalid`
 * - Relies solely on `App`'s reactive `guardRoute` for post-signup redirects
 */
export const SignUpFormNoDeps = Html.component({
  name: "SignUpForm",
  model: SignUpFormModel,
  message: SignUpFormMessage,
}).make({
  init: () => ({
    form: SignUpValidation.init({
      name: "",
      email: "",
      password: Redacted.make(""),
    }),
    submitting: false,
    formError: Option.none(),
  }),
  update: {
    UpdatedName: ($, { value }) =>
      $.model.submitting
        ? $.model
        : $.evolve({
            form: SignUpValidation.change("name", value),
            formError: Option.none(),
          }),
    BlurredName: ($) =>
      $.model.submitting ? $.model : $.evolve({ form: SignUpValidation.blur("name") }),
    UpdatedEmail: ($, { value }) =>
      $.model.submitting
        ? $.model
        : $.evolve({
            form: SignUpValidation.change("email", value),
            formError: Option.none(),
          }),
    BlurredEmail: ($) =>
      $.model.submitting ? $.model : $.evolve({ form: SignUpValidation.blur("email") }),
    UpdatedPassword: ($, { value }) =>
      $.model.submitting
        ? $.model
        : $.evolve({
            form: SignUpValidation.change("password", value),
            formError: Option.none(),
          }),
    BlurredPassword: ($) =>
      $.model.submitting ? $.model : $.evolve({ form: SignUpValidation.blur("password") }),
    SubmittedForm: ($) => {
      if ($.model.submitting) {
        return $.model;
      }
      const form = SignUpValidation.submit($.model.form);
      return Option.match(SignUpValidation.validate(form).value, {
        onNone: () => $.evolve({ form }),
        onSome: ({ name, email, password }) =>
          $.evolve({
            form,
            submitting: true,
            formError: Option.none(),
          }).run(
            SignUpCommand.make({
              name: name.trim(),
              email: email.trim(),
              password,
            }).pipe(
              Command.match({
                onSuccess: () => SignUpFormMessage.SucceededSignUp(),
                onFailure: (error) => SignUpFormMessage.FailedSignUp({ error }),
              }),
            ),
          ),
      });
    },
    SucceededSignUp: ($) => $.evolve({ submitting: false }),
    FailedSignUp: ($, { error }) => {
      const applied = applyApiFormError(SignUpValidation, $.model.form, error);
      const next = $.evolve({
        submitting: false,
        form: applied.state,
        formError: applied.formError,
      });
      return applied.hasFieldErrors
        ? next.run(FormFocusInvalid.make({ ref: SignUpFormRef }))
        : next;
    },
  },
  view: (h, model) => {
    const validated = SignUpValidation.validate(model.form);

    return Form(h, {
      onEmit: () => SignUpFormMessage.SubmittedForm(),
      view: (form) =>
        form.root(h.form.ref(SignUpFormRef).class("space-y-4")).children(
          FormErrorBanner(h, { error: model.formError }),
          TextField(h, {
            key: "sign-up-name",
            label: "Full Name",
            name: "name",
            autoComplete: "name",
            placeholder: "Ada Lovelace",
            field: validated.fields.name,
            disabled: model.submitting,
            onUpdate: (value) => SignUpFormMessage.UpdatedName({ value }),
            onBlur: SignUpFormMessage.BlurredName(),
          }),
          TextField(h, {
            key: "sign-up-email",
            label: "Email",
            name: "email",
            type: "email",
            autoComplete: "email",
            placeholder: "ada@example.com",
            field: validated.fields.email,
            disabled: model.submitting,
            onUpdate: (value) => SignUpFormMessage.UpdatedEmail({ value }),
            onBlur: SignUpFormMessage.BlurredEmail(),
          }),
          PasswordField(h, {
            key: "sign-up-password",
            label: "Password",
            autoComplete: "new-password",
            placeholder: "Choose a strong password…",
            description: "At least 8 characters.",
            field: validated.fields.password,
            disabled: model.submitting,
            onUpdate: (value) => SignUpFormMessage.UpdatedPassword({ value }),
            onBlur: SignUpFormMessage.BlurredPassword(),
          }),
          SubmitButton(h, {
            label: "Create Account",
            submittingLabel: "Creating account…",
            submitting: model.submitting,
            className: "w-full",
          }),
        ),
    });
  },
});

export const SignUpForm = Component.provide(SignUpFormNoDeps, SignUpCommand.layer);

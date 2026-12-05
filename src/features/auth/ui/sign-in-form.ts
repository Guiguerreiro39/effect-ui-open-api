import * as Command from "@effect/ui/Command";
import * as Component from "@effect/ui/Component";
import * as Html from "@effect/ui/html/Html";
import * as UiSchema from "@effect/ui/UiSchema";
import * as Option from "effect/Option";
import * as Redacted from "effect/Redacted";
import * as Schema from "effect/Schema";
import { AuthCommandError, SignInCommand } from "#features/auth/api/commands";
import { SignInValidation } from "#features/auth/model/validation";
import {
  applyApiFormError,
  Form,
  FormErrorBanner,
  FormFocusInvalid,
  PasswordField,
  SubmitButton,
  TextField,
} from "#shared/ui/form";

const SignInFormRef = Html.ref("SignInForm", "form");

export const SignInFormModel = Schema.Struct({
  form: SignInValidation.State,
  submitting: Schema.Boolean,
  formError: Schema.Option(Schema.String),
});
export type SignInFormModel = typeof SignInFormModel.Type;

export const SignInFormMessage = UiSchema.TaggedEnum({
  UpdatedEmail: { value: Schema.String },
  BlurredEmail: {},
  UpdatedPassword: { value: Schema.Redacted(Schema.String) },
  BlurredPassword: {},
  SubmittedForm: {},
  SucceededSignIn: {},
  FailedSignIn: { error: AuthCommandError },
});
export type SignInFormMessage = typeof SignInFormMessage.Type;

/**
 * Unprovided `SignInForm` leaf component (`ADR-0005`, `ADR-0010`):
 * - Uses `Validation` (`mode: "onBlur"`) + `Schema.Redacted(Schema.String)` password
 * - Synchronous TEA double-submit guard (`if ($.model.submitting) return $.model`)
 * - Maps `422` field issues via `applyApiFormError` + `FormFocusInvalid`
 * - Never calls `Router.replace`; relies solely on `App`'s reactive `guardRoute`
 */
export const SignInFormNoDeps = Html.component({
  name: "SignInForm",
  model: SignInFormModel,
  message: SignInFormMessage,
}).make({
  init: () => ({
    form: SignInValidation.init({
      email: "",
      password: Redacted.make(""),
    }),
    submitting: false,
    formError: Option.none(),
  }),
  update: {
    UpdatedEmail: ($, { value }) =>
      $.model.submitting
        ? $.model
        : $.evolve({
            form: SignInValidation.change("email", value),
            formError: Option.none(),
          }),
    BlurredEmail: ($) =>
      $.model.submitting ? $.model : $.evolve({ form: SignInValidation.blur("email") }),
    UpdatedPassword: ($, { value }) =>
      $.model.submitting
        ? $.model
        : $.evolve({
            form: SignInValidation.change("password", value),
            formError: Option.none(),
          }),
    BlurredPassword: ($) =>
      $.model.submitting ? $.model : $.evolve({ form: SignInValidation.blur("password") }),
    SubmittedForm: ($) => {
      if ($.model.submitting) {
        return $.model;
      }
      const form = SignInValidation.submit($.model.form);
      return Option.match(SignInValidation.validate(form).value, {
        onNone: () => $.evolve({ form }),
        onSome: ({ email, password }) =>
          $.evolve({
            form,
            submitting: true,
            formError: Option.none(),
          }).run(
            SignInCommand.make({
              email: email.trim(),
              password,
            }).pipe(
              Command.match({
                onSuccess: () => SignInFormMessage.SucceededSignIn(),
                onFailure: (error) => SignInFormMessage.FailedSignIn({ error }),
              }),
            ),
          ),
      });
    },
    SucceededSignIn: ($) => $.evolve({ submitting: false }),
    FailedSignIn: ($, { error }) => {
      const applied = applyApiFormError(SignInValidation, $.model.form, error);
      const next = $.evolve({
        submitting: false,
        form: applied.state,
        formError: applied.formError,
      });
      return applied.hasFieldErrors
        ? next.run(FormFocusInvalid.make({ ref: SignInFormRef }))
        : next;
    },
  },
  view: (h, model) => {
    const validated = SignInValidation.validate(model.form);

    return Form(h, {
      onEmit: () => SignInFormMessage.SubmittedForm(),
      view: (form) =>
        form.root(h.form.ref(SignInFormRef).class("space-y-4")).children(
          FormErrorBanner(h, { error: model.formError }),
          TextField(h, {
            key: "sign-in-email",
            label: "Email",
            name: "email",
            type: "email",
            autoComplete: "email",
            placeholder: "ada@example.com",
            field: validated.fields.email,
            disabled: model.submitting,
            onUpdate: (value) => SignInFormMessage.UpdatedEmail({ value }),
            onBlur: SignInFormMessage.BlurredEmail(),
          }),
          PasswordField(h, {
            key: "sign-in-password",
            label: "Password",
            autoComplete: "current-password",
            placeholder: "Enter your password…",
            field: validated.fields.password,
            disabled: model.submitting,
            onUpdate: (value) => SignInFormMessage.UpdatedPassword({ value }),
            onBlur: SignInFormMessage.BlurredPassword(),
          }),
          SubmitButton(h, {
            label: "Sign In",
            submittingLabel: "Signing in…",
            submitting: model.submitting,
            className: "w-full",
          }),
        ),
    });
  },
});

export const SignInForm = Component.provide(SignInFormNoDeps, SignInCommand.layer);

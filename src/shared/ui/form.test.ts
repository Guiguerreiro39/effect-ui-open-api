import * as Html from "@effect/ui/html/Html";
import * as HtmlLocator from "@effect/ui/html/testing/HtmlLocator";
import * as HtmlPlay from "@effect/ui/html/testing/HtmlPlay";
import * as Locator from "@effect/ui/testing/Locator";
import * as UiSchema from "@effect/ui/UiSchema";
import * as Validation from "@effect/ui/Validation";
import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Redacted from "effect/Redacted";
import * as Schema from "effect/Schema";
import { UnauthorizedError, ValidationError } from "#shared/api/errors";
import {
  applyApiFormError,
  applyValidationIssues,
  CheckboxField,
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
import { makeAppTestLayer } from "#test/fakes/app-layer";

const SampleValidation = Validation.make(
  {
    email: {
      required: "Email is required",
      rules: [Validation.Rule.email("Enter a valid email address")],
    },
    bio: {
      required: "Bio is required",
    },
    password: {
      value: Schema.Redacted(Schema.String),
      required: "Password is required",
    },
    role: {
      required: "Role is required",
    },
    acceptTerms: {
      value: Schema.Boolean,
      isEmpty: (checked) => !checked,
      required: "You must accept the terms",
    },
    newsletter: {
      value: Schema.Boolean,
    },
  },
  { mode: "onBlur" },
);

describe("applyValidationIssues & applyApiFormError", () => {
  it("routes known 422 field paths to Validation.reject and root/unknown paths to formError", () => {
    const initial = SampleValidation.init({
      email: "ada@example.com",
      bio: "Mathematician",
      password: Redacted.make("secret123"),
      role: "user",
      acceptTerms: true,
      newsletter: false,
    });

    const result = applyValidationIssues(SampleValidation, initial, [
      { path: ["email"], message: "Email is already registered" },
      { path: ["unknownField"], message: "Account creation temporarily paused" },
      { path: [], message: "Try again in a moment" },
    ]);

    expect(result.hasFieldErrors).toBe(true);
    expect(result.formError).toEqual(
      Option.some("Account creation temporarily paused. Try again in a moment"),
    );

    const validated = SampleValidation.validate(result.state);
    expect(validated.fields.email._tag).toBe("Invalid");
    if (validated.fields.email._tag === "Invalid") {
      expect(validated.fields.email.errors).toEqual(["Email is already registered"]);
    }
  });

  it("maps ValidationError vs non-422 API errors via applyApiFormError", () => {
    const initial = SampleValidation.init({
      email: "ada@example.com",
      bio: "Mathematician",
      password: Redacted.make("secret123"),
      role: "user",
      acceptTerms: true,
      newsletter: false,
    });

    const vErr = new ValidationError({
      status: 422,
      code: "VALIDATION_ERROR",
      message: "Validation failed",
      requestId: "req-1",
      issues: [{ path: ["bio"], message: "Bio is too short" }],
    });
    const vApplied = applyApiFormError(SampleValidation, initial, vErr);
    expect(vApplied.hasFieldErrors).toBe(true);
    expect(Option.isNone(vApplied.formError)).toBe(true);

    const unauthErr = new UnauthorizedError({
      status: 401,
      code: "INVALID_EMAIL_OR_PASSWORD",
      message: "Invalid email or password",
      requestId: "req-2",
    });
    const uApplied = applyApiFormError(SampleValidation, initial, unauthErr);
    expect(uApplied.hasFieldErrors).toBe(false);
    expect(uApplied.formError).toEqual(Option.some("Invalid email or password"));
  });
});

describe("Field Primitives (TextField, TextareaField, PasswordField, SelectField, CheckboxField, SwitchField, FormErrorBanner, SubmitButton)", () => {
  const HarnessFormRef = Html.ref("SampleFieldPrimitivesForm", "form");
  const HarnessMsg = UiSchema.TaggedEnum({
    UpdatedEmail: { value: Schema.String },
    BlurredEmail: {},
    UpdatedBio: { value: Schema.String },
    BlurredBio: {},
    UpdatedPassword: { value: Schema.Redacted(Schema.String) },
    BlurredPassword: {},
    RequestedOpenRole: {},
    RequestedCloseRole: {},
    PickedRole: { value: Schema.String },
    ToggledTerms: { checked: Schema.Boolean },
    ToggledNewsletter: { checked: Schema.Boolean },
    Submitted: {},
    TriggeredServerReject: {},
  });

  const SampleForm = Html.component({
    name: "SampleFieldPrimitivesForm",
    model: Schema.Struct({
      form: SampleValidation.State,
      roleOpen: Schema.Boolean,
      submitting: Schema.Boolean,
      formError: Schema.Option(Schema.String),
      submitCount: Schema.Number,
    }),
    message: HarnessMsg,
  }).make({
    init: () => ({
      form: SampleValidation.init({
        email: "",
        bio: "",
        password: Redacted.make(""),
        role: "",
        acceptTerms: false,
        newsletter: false,
      }),
      roleOpen: false,
      submitting: false,
      formError: Option.none(),
      submitCount: 0,
    }),
    update: {
      UpdatedEmail: ($, { value }) =>
        $.evolve({ form: SampleValidation.change("email", value), formError: Option.none() }),
      BlurredEmail: ($) => $.evolve({ form: SampleValidation.blur("email") }),
      UpdatedBio: ($, { value }) => $.evolve({ form: SampleValidation.change("bio", value) }),
      BlurredBio: ($) => $.evolve({ form: SampleValidation.blur("bio") }),
      UpdatedPassword: ($, { value }) =>
        $.evolve({ form: SampleValidation.change("password", value) }),
      BlurredPassword: ($) => $.evolve({ form: SampleValidation.blur("password") }),
      RequestedOpenRole: ($) => $.evolve({ roleOpen: true }),
      RequestedCloseRole: ($) => $.evolve({ roleOpen: false }),
      PickedRole: ($, { value }) =>
        $.evolve({
          roleOpen: false,
          form: SampleValidation.change("role", value),
        }),
      ToggledTerms: ($, { checked }) =>
        $.evolve({ form: SampleValidation.change("acceptTerms", checked) }),
      ToggledNewsletter: ($, { checked }) =>
        $.evolve({ form: SampleValidation.change("newsletter", checked) }),
      Submitted: ($) => {
        if ($.model.submitting) return $.model;
        const form = SampleValidation.submit($.model.form);
        return Option.match(SampleValidation.validate(form).value, {
          onNone: () => $.evolve({ form }),
          onSome: () =>
            $.evolve({
              form,
              submitting: true,
              submitCount: $.model.submitCount + 1,
            }),
        });
      },
      TriggeredServerReject: ($) => {
        const applied = applyValidationIssues(SampleValidation, $.model.form, [
          { path: ["email"], message: "Server rejected email" },
          { path: [], message: "General server error" },
        ]);
        return $.evolve({
          submitting: false,
          form: applied.state,
          formError: applied.formError,
        }).run(FormFocusInvalid.make({ ref: HarnessFormRef }));
      },
    },
    view: (h, model) => {
      const validated = SampleValidation.validate(model.form);
      return Form(h, {
        onEmit: () => HarnessMsg.Submitted(),
        view: (form) =>
          form.root(h.form.ref(HarnessFormRef).class("space-y-4")).children(
            FormErrorBanner(h, { error: model.formError }),
            TextField(h, {
              key: "email",
              label: "Email",
              name: "email",
              type: "email",
              field: validated.fields.email,
              disabled: model.submitting,
              onUpdate: (value) => HarnessMsg.UpdatedEmail({ value }),
              onBlur: HarnessMsg.BlurredEmail(),
            }),
            TextareaField(h, {
              key: "bio",
              label: "Bio",
              name: "bio",
              field: validated.fields.bio,
              disabled: model.submitting,
              onUpdate: (value) => HarnessMsg.UpdatedBio({ value }),
              onBlur: HarnessMsg.BlurredBio(),
            }),
            PasswordField(h, {
              key: "password",
              label: "Password",
              field: validated.fields.password,
              disabled: model.submitting,
              onUpdate: (value) => HarnessMsg.UpdatedPassword({ value }),
              onBlur: HarnessMsg.BlurredPassword(),
            }),
            SelectField(h, {
              key: "role",
              label: "Role",
              open: model.roleOpen,
              field: validated.fields.role,
              items: [
                { value: "user", label: "Standard User" },
                { value: "admin", label: "Administrator" },
              ],
              placeholder: "Choose a role…",
              disabled: model.submitting,
              onOpenChange: (open) =>
                open ? HarnessMsg.RequestedOpenRole() : HarnessMsg.RequestedCloseRole(),
              onPick: (value) => HarnessMsg.PickedRole({ value }),
            }),
            CheckboxField(h, {
              key: "acceptTerms",
              label: "Accept terms",
              field: validated.fields.acceptTerms,
              disabled: model.submitting,
              onToggle: (checked) => HarnessMsg.ToggledTerms({ checked }),
            }),
            SwitchField(h, {
              key: "newsletter",
              label: "Email updates",
              field: validated.fields.newsletter,
              disabled: model.submitting,
              onToggle: (checked) => HarnessMsg.ToggledNewsletter({ checked }),
            }),
            SubmitButton(h, {
              label: "Save Profile",
              submittingLabel: "Saving…",
              submitting: model.submitting,
            }),
            h.button
              .attr("type", "button")
              .on("click", HarnessMsg.TriggeredServerReject())
              .children("Simulate 422"),
          ),
      });
    },
  });

  it.effect(
    "renders accessible Field Primitives, omits name on password input, validates on submit, and keeps SubmitButton focusable when disabled",
    () =>
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(SampleForm, {});

        // Password input must NEVER have a `name` attribute so Form Submitted never logs secrets
        const passwordInput = HtmlLocator.label("Password");
        yield* play.expect(passwordInput).toExist();
        yield* play.expect(passwordInput).toHaveAttribute("type", "password");
        yield* play.expect(Locator.and(passwordInput, Locator.attr("name"))).toBeAbsent();

        // Submit empty -> validation errors appear inline with aria-invalid="true"
        yield* play.click(HtmlLocator.role("button", { name: "Save Profile" }));
        yield* play.expect(Locator.text("Email is required")).toExist();
        yield* play.expect(Locator.text("Password is required")).toExist();
        yield* play.expect(HtmlLocator.label("Email")).toHaveAttribute("aria-invalid", "true");

        // Fill all fields + toggle checkbox & switch + pick select option
        yield* play.type(HtmlLocator.label("Email"), "ada@example.com");
        yield* play.type(HtmlLocator.label("Bio"), "Analytical engine architect");
        yield* play.type(passwordInput, "super-secret-8");
        yield* play.click(HtmlLocator.role("combobox"));
        yield* play.click(HtmlLocator.role("option", { name: "Administrator" }));
        yield* play.click(HtmlLocator.role("checkbox"));
        yield* play.click(HtmlLocator.role("switch"));

        // Submit valid form -> submitting=true -> SubmitButton keeps focusableWhenDisabled (`aria-disabled="true"`)
        yield* play.click(HtmlLocator.role("button", { name: "Save Profile" }));
        const submittingBtn = HtmlLocator.role("button", { name: /Saving…/ });
        yield* play.expect(submittingBtn).toExist();
        yield* play.expect(submittingBtn).toHaveAttribute("aria-disabled", "true");

        // Trigger 422 rejection -> field error + FormErrorBanner alert
        yield* play.click(HtmlLocator.role("button", { name: "Simulate 422" }));
        yield* play.expect(Locator.text("Server rejected email")).toExist();
        yield* play.expect(Locator.text("General server error")).toExist();
      }).pipe(Effect.scoped, Effect.provide(makeAppTestLayer())),
  );
});

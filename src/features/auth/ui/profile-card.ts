import * as Command from "@effect/ui/Command";
import * as Component from "@effect/ui/Component";
import * as Html from "@effect/ui/html/Html";
import * as UiSchema from "@effect/ui/UiSchema";
import * as Option from "effect/Option";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Schema from "effect/Schema";
import { Calendar, CheckCircle2, Mail, Pencil, RefreshCw, Shield, UserCheck } from "lucide";
import { AuthCommandError } from "#features/auth/api/commands";
import {
  MeLayer,
  MeProfileSchema,
  MeQuery,
  RetryMeCommand,
  UpdateProfileCommand,
} from "#features/auth/api/me";
import {
  normalizeDisplayRole,
  normalizeProfilePayload,
  ProfileValidation,
} from "#features/auth/model/validation";
import { SessionProvider } from "#shared/auth/session-provider";
import { formatUtcDate } from "#shared/lib/date";
import { Alert } from "#shared/ui/alert";
import {
  Avatar,
  avatarFallbackClass,
  avatarImageClass,
  avatarRootClass,
  getInitials,
} from "#shared/ui/avatar";
import { badgeClass } from "#shared/ui/badge";
import { Button } from "#shared/ui/button";
import { Can } from "#shared/ui/can";
import {
  cardClass,
  cardContentClass,
  cardDescriptionClass,
  cardHeaderClass,
  cardTitleClass,
} from "#shared/ui/card";
import {
  applyApiFormError,
  Form,
  FormErrorBanner,
  FormFocusInvalid,
  SubmitButton,
  TextField,
} from "#shared/ui/form";
import { Icon } from "#shared/ui/icon";
import { Spinner } from "#shared/ui/spinner";

const ProfileFormRef = Html.ref("ProfileCard", "form");

export const ProfileCardModel = Schema.Struct({
  profile: Schema.NullOr(MeProfileSchema),
  queryError: Schema.Option(Schema.String),
  retrying: Schema.Boolean,
  editing: Schema.Boolean,
  form: ProfileValidation.State,
  submitting: Schema.Boolean,
  formError: Schema.Option(Schema.String),
});
export type ProfileCardModel = typeof ProfileCardModel.Type;

export const ProfileCardMessage = UiSchema.TaggedEnum({
  SyncedMe: { profile: MeProfileSchema },
  FailedMeQuery: { message: Schema.String },
  ClickedRetry: {},
  StartedEdit: {},
  CancelledEdit: {},
  UpdatedName: { value: Schema.String },
  BlurredName: {},
  UpdatedImage: { value: Schema.String },
  BlurredImage: {},
  SubmittedForm: {},
  SucceededUpdateProfile: { profile: MeProfileSchema },
  FailedUpdateProfile: { error: AuthCommandError },
});
export type ProfileCardMessage = typeof ProfileCardMessage.Type;

function extractFailureMessage(cause: unknown): string {
  if (typeof cause === "object" && cause !== null) {
    if (
      "message" in cause &&
      typeof cause.message === "string" &&
      cause.message.trim().length > 0
    ) {
      return cause.message.trim();
    }
    if ("error" in cause) {
      return extractFailureMessage(cause.error);
    }
  }
  return "Unable to refresh your profile details right now.";
}

/**
 * Unprovided `ProfileCard` (`ADR-0010`):
 * - Backed by `MeQuery` (`GET /api/v1/me`, tagged `[UserScopedTag, MeTag]`)
 * - Falls back seamlessly to `h.reads.session.user` for zero initial flicker and preserves
 *   prior profile data beneath a non-destructive `Alert` + **Retry** banner on query errors
 * - Inline `Validation`-backed edit form normalizing blank/whitespace-only `image` to `null`
 * - Invalidates `[MeTag, AuthSessionTag]` via `UpdateProfileCommand` so `UserMenu` syncs immediately
 */
export const ProfileCardNoDeps = Html.component({
  name: "ProfileCard",
  model: ProfileCardModel,
  message: ProfileCardMessage,
  reads: { session: SessionProvider },
  queries: {
    me: {
      query: MeQuery,
      args: () => ({}),
      onChange: (result) =>
        AsyncResult.matchWithError(result, {
          onInitial: () => undefined,
          onError: (error) =>
            ProfileCardMessage.FailedMeQuery({
              message: extractFailureMessage(error),
            }),
          onDefect: (defect) =>
            ProfileCardMessage.FailedMeQuery({
              message: extractFailureMessage(defect),
            }),
          onSuccess: ({ value }) => ProfileCardMessage.SyncedMe({ profile: value }),
        }),
    },
  },
}).make({
  init: () => ({
    profile: null,
    queryError: Option.none(),
    retrying: false,
    editing: false,
    form: ProfileValidation.init({ name: "", image: "" }),
    submitting: false,
    formError: Option.none(),
  }),
  update: {
    SyncedMe: ($, { profile }) =>
      $.evolve({
        profile,
        queryError: Option.none(),
        retrying: false,
      }),
    FailedMeQuery: ($, { message }) =>
      $.evolve({
        queryError: Option.some(message),
        retrying: false,
      }),
    ClickedRetry: ($) => {
      if ($.model.retrying) {
        return $.model;
      }
      return $.evolve({ retrying: true }).run(RetryMeCommand.make());
    },
    StartedEdit: ($) => {
      const fallbackUser = $.reads.session.user;
      const currentName = $.model.profile?.name ?? fallbackUser?.name ?? "";
      const currentImage =
        $.model.profile !== null ? ($.model.profile.image ?? "") : (fallbackUser?.image ?? "");
      return $.evolve({
        editing: true,
        form: ProfileValidation.init({
          name: currentName,
          image: currentImage,
        }),
        formError: Option.none(),
      });
    },
    CancelledEdit: ($) =>
      $.model.submitting
        ? $.model
        : $.evolve({
            editing: false,
            formError: Option.none(),
          }),
    UpdatedName: ($, { value }) =>
      $.model.submitting
        ? $.model
        : $.evolve({
            form: ProfileValidation.change("name", value),
            formError: Option.none(),
          }),
    BlurredName: ($) =>
      $.model.submitting ? $.model : $.evolve({ form: ProfileValidation.blur("name") }),
    UpdatedImage: ($, { value }) =>
      $.model.submitting
        ? $.model
        : $.evolve({
            form: ProfileValidation.change("image", value),
            formError: Option.none(),
          }),
    BlurredImage: ($) =>
      $.model.submitting ? $.model : $.evolve({ form: ProfileValidation.blur("image") }),
    SubmittedForm: ($) => {
      if ($.model.submitting) {
        return $.model;
      }
      const form = ProfileValidation.submit($.model.form);
      return Option.match(ProfileValidation.validate(form).value, {
        onNone: () => $.evolve({ form }).run(FormFocusInvalid.make({ ref: ProfileFormRef })),
        onSome: (values) => {
          const payload = normalizeProfilePayload(values);
          return $.evolve({
            form,
            submitting: true,
            formError: Option.none(),
          }).run(
            UpdateProfileCommand.make(payload).pipe(
              Command.match({
                onSuccess: (profile) => ProfileCardMessage.SucceededUpdateProfile({ profile }),
                onFailure: (error) => ProfileCardMessage.FailedUpdateProfile({ error }),
              }),
            ),
          );
        },
      });
    },
    SucceededUpdateProfile: ($, { profile }) =>
      $.evolve({
        profile,
        editing: false,
        submitting: false,
        formError: Option.none(),
        queryError: Option.none(),
      }),
    FailedUpdateProfile: ($, { error }) => {
      const applied = applyApiFormError(ProfileValidation, $.model.form, error);
      const next = $.evolve({
        submitting: false,
        form: applied.state,
        formError: applied.formError,
      });
      return applied.hasFieldErrors
        ? next.run(FormFocusInvalid.make({ ref: ProfileFormRef }))
        : next;
    },
  },
  view: (h, model) => {
    const sessionUser = h.reads.session.user;
    const displayName = model.profile?.name ?? sessionUser?.name ?? "Workspace Member";
    const displayEmail = model.profile?.email ?? sessionUser?.email ?? "";
    const displayImage =
      model.profile !== null ? model.profile.image : (sessionUser?.image ?? null);
    const displayRole = normalizeDisplayRole(model.profile?.role ?? sessionUser?.role);
    const emailVerified = model.profile?.emailVerified ?? sessionUser?.emailVerified ?? false;
    const createdAt = model.profile?.createdAt ?? sessionUser?.createdAt;
    const initials = getInitials(displayName);
    const validated = ProfileValidation.validate(model.form);

    return h.section
      .attr("aria-label", "Account profile")
      .class(cardClass("rounded-3xl"))
      .children(
        h.div.class(cardHeaderClass("flex-row items-start justify-between gap-4")).children(
          h.div
            .class("min-w-0 space-y-1")
            .children(
              h.h2.class(cardTitleClass("text-headline-sm")).children("Your Profile"),
              h.p
                .class(cardDescriptionClass())
                .children("Manage your workspace display name, avatar, and active permissions."),
            ),
          !model.editing
            ? Button(h, {
                props: { type: "button" },
                onPress: ProfileCardMessage.StartedEdit(),
                variant: "outline",
                size: "sm",
                className: "shrink-0",
              }).children(Icon(h, Pencil, { className: "size-3.5" }), "Edit Profile")
            : undefined,
        ),
        h.div.class(cardContentClass("space-y-5")).children(
          Option.isSome(model.queryError)
            ? Alert(h, {
                variant: "destructive",
                role: "alert",
                title: "Couldn't refresh profile",
                children: h.div
                  .class("flex flex-wrap items-center justify-between gap-3 pt-1")
                  .children(
                    h.span.class("min-w-0 flex-1").children(model.queryError.value),
                    Button(h, {
                      props: {
                        type: "button",
                        disabled: model.retrying,
                        focusableWhenDisabled: true,
                      },
                      onPress: ProfileCardMessage.ClickedRetry(),
                      variant: "outline",
                      size: "sm",
                      className: "shrink-0",
                    }).children(
                      model.retrying
                        ? Spinner(h, { className: "size-3.5" })
                        : Icon(h, RefreshCw, { className: "size-3.5" }),
                      model.retrying ? "Retrying…" : "Retry",
                    ),
                  ),
              })
            : undefined,
          h.div
            .class(
              "flex items-center gap-4 rounded-2xl border border-outline-variant/40 bg-surface-container-low p-4",
            )
            .children(
              Avatar(h, {
                props: {
                  ...(typeof displayImage === "string" && displayImage.length > 0
                    ? { src: displayImage }
                    : {}),
                },
                view: (avatar) =>
                  avatar
                    .root(h.span.class(avatarRootClass("size-14 text-base")))
                    .children(
                      avatar.image(
                        h.img
                          .attr("alt", displayName)
                          .attr("width", "56")
                          .attr("height", "56")
                          .class(avatarImageClass()),
                      ),
                      avatar.fallback(h.span.class(avatarFallbackClass()))?.children(initials),
                    ),
              }),
              h.div.class("min-w-0 flex-1 space-y-1.5").children(
                h.div.class("flex flex-wrap items-center gap-2").children(
                  h.p
                    .attr("data-testid", "profile-display-name")
                    .class("min-w-0 truncate text-title-md text-foreground font-display")
                    .children(displayName),
                  h.span
                    .attr("data-testid", "profile-role-badge")
                    .class(badgeClass(displayRole === "admin" ? "tertiary" : "secondary"))
                    .children(
                      displayRole === "admin"
                        ? Icon(h, Shield, { className: "size-3" })
                        : undefined,
                      displayRole,
                    ),
                ),
                displayEmail.length > 0
                  ? h.p
                      .class(
                        "flex items-center gap-1.5 min-w-0 text-body-sm text-on-surface-variant",
                      )
                      .children(
                        Icon(h, Mail, { className: "size-3.5 shrink-0" }),
                        h.span.class("truncate").children(displayEmail),
                      )
                  : undefined,
              ),
            ),
          model.editing
            ? Form(h, {
                onEmit: () => ProfileCardMessage.SubmittedForm(),
                view: (form) =>
                  form
                    .root(
                      h.form
                        .ref(ProfileFormRef)
                        .class(
                          "space-y-4 rounded-2xl border border-outline-variant/40 bg-surface-container-lowest p-4",
                        ),
                    )
                    .children(
                      FormErrorBanner(h, { error: model.formError }),
                      TextField(h, {
                        key: "profile-name",
                        label: "Display Name",
                        name: "name",
                        autoComplete: "name",
                        placeholder: "Ada Lovelace",
                        field: validated.fields.name,
                        disabled: model.submitting,
                        onUpdate: (value) => ProfileCardMessage.UpdatedName({ value }),
                        onBlur: ProfileCardMessage.BlurredName(),
                      }),
                      TextField(h, {
                        key: "profile-image",
                        label: "Avatar URL",
                        name: "image",
                        type: "url",
                        autoComplete: "off",
                        spellCheck: false,
                        placeholder: "https://example.com/avatar.png…",
                        description: "Leave blank to remove your avatar image.",
                        field: validated.fields.image,
                        disabled: model.submitting,
                        onUpdate: (value) => ProfileCardMessage.UpdatedImage({ value }),
                        onBlur: ProfileCardMessage.BlurredImage(),
                      }),
                      h.div.class("flex flex-wrap items-center justify-end gap-2.5 pt-1").children(
                        Button(h, {
                          props: {
                            type: "button",
                            disabled: model.submitting,
                          },
                          onPress: ProfileCardMessage.CancelledEdit(),
                          variant: "outline",
                          size: "sm",
                        }).children("Cancel"),
                        SubmitButton(h, {
                          label: "Save Changes",
                          submittingLabel: "Saving…",
                          submitting: model.submitting,
                          size: "sm",
                        }),
                      ),
                    ),
              })
            : h.dl.class("grid gap-3 sm:grid-cols-2 text-body-sm").children(
                h.div
                  .class(
                    "rounded-2xl border border-outline-variant/40 bg-surface-container-lowest p-3.5 space-y-1",
                  )
                  .children(
                    h.dt
                      .class("text-label-md text-on-surface-variant flex items-center gap-1.5")
                      .children(Icon(h, UserCheck, { className: "size-3.5" }), "Resource Scope"),
                    h.dd.class("pt-0.5").children(
                      Can(h, {
                        permission: { task: ["read:any"], file: ["read:any"] },
                        children: () =>
                          h.span
                            .attr("data-testid", "profile-scope-badge")
                            .class(badgeClass("tertiary"))
                            .children("All workspaces"),
                        fallback: () =>
                          h.span
                            .attr("data-testid", "profile-scope-badge")
                            .class(badgeClass("secondary"))
                            .children("Personal scope"),
                      }),
                    ),
                  ),
                h.div
                  .class(
                    "rounded-2xl border border-outline-variant/40 bg-surface-container-lowest p-3.5 space-y-1",
                  )
                  .children(
                    h.dt
                      .class("text-label-md text-on-surface-variant flex items-center gap-1.5")
                      .children(
                        Icon(h, createdAt !== undefined ? Calendar : CheckCircle2, {
                          className: "size-3.5",
                        }),
                        createdAt !== undefined ? "Member Since" : "Email Status",
                      ),
                    h.dd
                      .class("font-semibold text-foreground pt-0.5")
                      .children(
                        createdAt !== undefined
                          ? formatUtcDate(createdAt)
                          : emailVerified
                            ? "Verified"
                            : "Unverified",
                      ),
                  ),
              ),
        ),
      );
  },
});

export const ProfileCard = Component.provide(ProfileCardNoDeps, MeLayer);

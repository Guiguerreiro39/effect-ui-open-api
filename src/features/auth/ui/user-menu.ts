import * as Command from "@effect/ui/Command";
import * as Component from "@effect/ui/Component";
import * as Html from "@effect/ui/html/Html";
import * as UiSchema from "@effect/ui/UiSchema";
import * as Schema from "effect/Schema";
import { ChevronDown, LogOut, Shield } from "lucide";
import { SignOutCommand } from "#features/auth/api/commands";
import { normalizeDisplayRole } from "#features/auth/model/validation";
import { SessionProvider, SessionProviderMessage } from "#shared/auth/session-provider";
import {
  Avatar,
  avatarFallbackClass,
  avatarImageClass,
  avatarRootClass,
  getInitials,
} from "#shared/ui/avatar";
import { badgeClass } from "#shared/ui/badge";
import { Button } from "#shared/ui/button";
import { Icon } from "#shared/ui/icon";
import {
  Menu,
  MenuEvents,
  menuItemClass,
  menuPopupClass,
  menuPositionerClass,
  menuSeparatorClass,
} from "#shared/ui/menu";

export const UserMenuMessage = UiSchema.TaggedEnum({
  RequestedOpen: {},
  RequestedClose: {},
  RequestedSignOut: {},
  CompletedSignOut: {},
});
export type UserMenuMessage = typeof UserMenuMessage.Type;

export const UserMenuModel = Schema.Struct({
  open: Schema.Boolean,
  signingOut: Schema.Boolean,
});
export type UserMenuModel = typeof UserMenuModel.Type;

/**
 * Authenticated user menu reading the root `SessionProvider` `Shared Owner`.
 * Displays avatar/initials, name, email, and canonical `admin` | `user` role badge,
 * and dispatches best-effort `SignOutCommand` clearing `Session` + `[UserScopedTag, AuthSessionTag]`.
 */
export const UserMenuNoDeps = Html.component({
  name: "UserMenu",
  model: UserMenuModel,
  message: UserMenuMessage,
  reads: { session: SessionProvider },
}).make({
  init: () => ({
    open: false,
    signingOut: false,
  }),
  update: {
    RequestedOpen: ($) => $.evolve({ open: true }),
    RequestedClose: ($) => $.evolve({ open: false }),
    RequestedSignOut: ($) => {
      if ($.model.signingOut) {
        return $.model;
      }
      return $.evolve({ open: false, signingOut: true })
        .send(SessionProvider, SessionProviderMessage.StartedSignOut())
        .run(SignOutCommand.make().pipe(Command.map(() => UserMenuMessage.CompletedSignOut())));
    },
    CompletedSignOut: ($) =>
      $.evolve({ signingOut: false }).send(
        SessionProvider,
        SessionProviderMessage.CompletedSignOut(),
      ),
  },
  view: (h, model) => {
    const activeSession = h.reads.session.session;
    if (activeSession === null) {
      return h.div.class("inline-flex");
    }

    const { user } = activeSession;
    const role = normalizeDisplayRole(user.role);
    const initials = getInitials(user.name);

    return h.div.class("inline-flex").children(
      Menu(h, {
        props: {
          open: model.open,
          side: "bottom",
          align: "end",
          sideOffset: 8,
          items: [
            {
              value: "sign-out",
              label: model.signingOut ? "Signing out…" : "Sign Out",
              disabled: model.signingOut,
            },
          ],
        },
        onEmit: (event) =>
          MenuEvents.match(event, {
            RequestedOpen: () => UserMenuMessage.RequestedOpen(),
            RequestedClose: () => UserMenuMessage.RequestedClose(),
            Picked: ({ value }) =>
              value === "sign-out" ? UserMenuMessage.RequestedSignOut() : undefined,
            Highlighted: () => undefined,
            RequestedQuery: () => undefined,
            Settled: () => undefined,
          }),
        view: (menu) =>
          h.div.class("relative inline-flex").children(
            Button(h, {
              element: menu.trigger({ element: h.button }),
              variant: "outline",
              size: "sm",
              className: "h-10 gap-2 rounded-xl pl-1.5 pr-2.5",
            })
              .attr("aria-label", `Account menu for ${user.name}`)
              .children(
                Avatar(h, {
                  props: {
                    ...(typeof user.image === "string" && user.image.length > 0
                      ? { src: user.image }
                      : {}),
                  },
                  view: (avatar) =>
                    avatar
                      .root(h.span.class(avatarRootClass("size-7")))
                      .children(
                        avatar.image(
                          h.img
                            .attr("alt", user.name)
                            .attr("width", "28")
                            .attr("height", "28")
                            .class(avatarImageClass()),
                        ),
                        avatar.fallback(h.span.class(avatarFallbackClass()))?.children(initials),
                      ),
                }),
                h.span
                  .class("hidden sm:inline max-w-32 truncate text-sm font-semibold text-foreground")
                  .children(user.name),
                Icon(h, ChevronDown, { className: "size-3.5 text-on-surface-variant" }),
              ),
            menu.mounted &&
              menu.positioner(h.div.class(menuPositionerClass())).children(
                menu.popup(h.div.class(menuPopupClass("w-64 p-2"))).children(
                  h.div.class("flex flex-col gap-1.5 px-2.5 py-2").children(
                    h.div.class("flex items-center justify-between gap-2").children(
                      h.span
                        .class("min-w-0 truncate text-sm font-bold text-foreground")
                        .children(user.name),
                      h.span
                        .attr("data-testid", "user-role-badge")
                        .class(badgeClass(role === "admin" ? "tertiary" : "secondary"))
                        .children(
                          role === "admin" ? Icon(h, Shield, { className: "size-3" }) : undefined,
                          role,
                        ),
                    ),
                    h.span
                      .class("truncate text-body-sm text-on-surface-variant")
                      .children(user.email),
                  ),
                  menu.separator(h.div.class(menuSeparatorClass())),
                  menu
                    .item({
                      element: h.div.class(
                        menuItemClass(
                          "text-destructive data-highlighted:bg-destructive-container data-highlighted:text-on-destructive-container",
                        ),
                      ),
                      value: "sign-out",
                    })
                    .children(
                      Icon(h, LogOut, { className: "size-4" }),
                      h.span.children(model.signingOut ? "Signing out…" : "Sign Out"),
                    ),
                ),
              ),
          ),
      }),
    );
  },
});

export const UserMenu = Component.provide(UserMenuNoDeps, SignOutCommand.layer);

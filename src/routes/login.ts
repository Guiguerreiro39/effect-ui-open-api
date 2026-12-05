import * as Head from "@effect/ui/Head";
import * as Html from "@effect/ui/html/Html";
import * as UiSchema from "@effect/ui/UiSchema";
import * as Schema from "effect/Schema";
import { ArrowRight, Sparkles } from "lucide";
import { SignInForm } from "#features/auth/ui/sign-in-form";
import { SignUpForm } from "#features/auth/ui/sign-up-form";
import { AppRoute } from "#shared/routing/routes";
import {
  cardClass,
  cardContentClass,
  cardDescriptionClass,
  cardHeaderClass,
  cardTitleClass,
} from "#shared/ui/card";
import { Icon } from "#shared/ui/icon";
import { makeTabs, tabsListClass, tabsPanelClass, tabsTriggerClass } from "#shared/ui/tabs";
import { ThemeSwitcher } from "#shared/ui/theme-switcher";

const AuthTabSchema = Schema.Literals(["sign-in", "sign-up"]);
type AuthTab = typeof AuthTabSchema.Type;

const AuthTabs = makeTabs({ value: AuthTabSchema });

const LoginPageMessage = UiSchema.TaggedEnum({
  SelectedTab: { tab: AuthTabSchema },
});

/**
 * Minimal centered-card `/login` route layout (`ADR-0010`).
 * Hosts brand mark + `ThemeSwitcher` in the top bar and tabbed `SignInForm` / `SignUpForm`
 * leaf components inside a Warm Tactile Studio card.
 */
export const LoginRoutePage = Html.component({
  name: "LoginRoutePage",
  model: Schema.Struct({
    activeTab: AuthTabSchema,
  }),
  message: LoginPageMessage,
}).make({
  init: () => ({
    activeTab: "sign-in" as AuthTab,
  }),
  update: {
    SelectedTab: ($, { tab }) => $.evolve({ activeTab: tab }),
  },
  head: ({ model }) => [Head.title(model.activeTab === "sign-in" ? "Sign In" : "Create Account")],
  view: (h, model) =>
    h.div.class("min-h-screen flex flex-col bg-background text-foreground").children(
      h.a
        .attr("href", "#main-content")
        .class(
          "sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-xl focus:bg-primary focus:px-4 focus:py-2 focus:text-sm focus:font-bold focus:text-primary-foreground focus:shadow-tactile",
        )
        .children("Skip to main content"),
      h.header
        .class("mx-auto flex h-16 w-full max-w-5xl items-center justify-between px-4 sm:px-6")
        .children(
          h.a
            .attr("href", AppRoute.Showcase.href())
            .class(
              "inline-flex items-center gap-2.5 rounded-xl py-1 text-foreground font-display text-base font-bold tracking-tight focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/35",
            )
            .children(
              h.span
                .class(
                  "inline-flex size-8 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-xs",
                )
                .children(Icon(h, Sparkles, { className: "size-4" })),
              h.span.attr("translate", "no").children("Effect UI Studio"),
            ),
          ThemeSwitcher(h, {}),
        ),
      h.main
        .attr("id", "main-content")
        .class("mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-4 py-10 sm:px-6")
        .children(
          h.div.class(cardClass("w-full")).children(
            h.div
              .class(cardHeaderClass())
              .children(
                h.h1
                  .class(cardTitleClass())
                  .children(
                    model.activeTab === "sign-in"
                      ? "Sign in to your workspace"
                      : "Create your account",
                  ),
                h.p
                  .class(cardDescriptionClass())
                  .children(
                    model.activeTab === "sign-in"
                      ? "Use your email and password to continue with cookie-backed session security."
                      : "Start a workspace account with instant tasks and file storage access.",
                  ),
              ),
            h.div.class(cardContentClass()).children(
              AuthTabs(h, {
                props: {
                  value: model.activeTab,
                  tabs: [{ value: "sign-in" }, { value: "sign-up" }],
                },
                onEmit: {
                  Selected: ({ value }) => LoginPageMessage.SelectedTab({ tab: value }),
                },
                view: (tabs) =>
                  tabs
                    .root(h.div)
                    .children(
                      tabs
                        .list(h.div.class(tabsListClass()))
                        .children(
                          tabs
                            .tab({ element: h.button.class(tabsTriggerClass()), value: "sign-in" })
                            .children("Sign In"),
                          tabs
                            .tab({ element: h.button.class(tabsTriggerClass()), value: "sign-up" })
                            .children("Create Account"),
                        ),
                      tabs
                        .panel({ element: h.div.class(tabsPanelClass()), value: "sign-in" })
                        ?.children(model.activeTab === "sign-in" ? SignInForm(h, {}) : undefined),
                      tabs
                        .panel({ element: h.div.class(tabsPanelClass()), value: "sign-up" })
                        ?.children(model.activeTab === "sign-up" ? SignUpForm(h, {}) : undefined),
                    ),
              }),
            ),
          ),
          h.div.class("mt-6 text-center").children(
            h.a
              .attr("href", AppRoute.Showcase.href())
              .class(
                "inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-body-sm font-semibold text-on-surface-variant transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/35",
              )
              .children(
                "Explore the public Design System Showcase",
                Icon(h, ArrowRight, { className: "size-3.5" }),
              ),
          ),
        ),
    ),
});

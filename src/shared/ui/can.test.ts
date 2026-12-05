import * as Html from "@effect/ui/html/Html";
import * as HtmlLocator from "@effect/ui/html/testing/HtmlLocator";
import * as HtmlPlay from "@effect/ui/html/testing/HtmlPlay";
import * as Locator from "@effect/ui/testing/Locator";
import * as UiSchema from "@effect/ui/UiSchema";
import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { SessionProvider } from "#shared/auth/session-provider";
import { Can } from "#shared/ui/can";
import { makeAppTestLayer, makeTestSession } from "#test/fakes/app-layer";

const CanProbeMessage = UiSchema.TaggedEnum({
  ClickedOwnTask: {},
});

const CanProbeInner = Html.component({
  name: "CanProbeInner",
  model: Schema.Struct({ clicks: Schema.Number }),
  message: CanProbeMessage,
  reads: { session: SessionProvider },
}).make({
  init: () => ({ clicks: 0 }),
  update: {
    ClickedOwnTask: ($) => $.evolve({ clicks: $.model.clicks + 1 }),
  },
  view: (h, model) =>
    h.div.children(
      h.span.attr("data-testid", "click-count").children(String(model.clicks)),
      Can(h, {
        permission: { task: ["read:any"] },
        children: () => h.span.attr("data-testid", "scope-any").children("All workspaces"),
        fallback: () => h.span.attr("data-testid", "scope-own").children("Personal scope"),
      }),
      Can(h, {
        permission: { user: ["impersonate-admins"] },
        children: h.span.attr("data-testid", "impersonate-admins").children("Danger"),
        fallback: h.span
          .attr("data-testid", "impersonate-denied")
          .children("No admin impersonation"),
      }),
      Can(h, {
        resource: "task",
        action: "update",
        ownerId: "user_ada_1",
        children: () =>
          h.button
            .attr("type", "button")
            .on("click", CanProbeMessage.ClickedOwnTask())
            .children("Edit Ada Task"),
      }),
      Can(h, {
        resource: "file",
        action: "delete",
        ownerId: null,
        children: () => h.button.attr("type", "button").children("Delete Orphan File"),
        fallback: () => h.span.attr("data-testid", "orphan-denied").children("Orphan denied"),
      }),
    ),
});

const CanProbeHost = Html.component({
  name: "CanProbeHost",
  model: Schema.Null,
  message: Schema.Never,
}).make({
  init: () => null,
  update: ($) => $.model,
  view: (h) =>
    SessionProvider(h, {
      view: () => CanProbeInner(h, {}),
    }),
});

describe("stateless Can view helper (ADR-0003)", () => {
  it.effect(
    "renders admin capabilities, enforces resource :any scope, and still denies impersonate-admins",
    () =>
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(CanProbeHost, {});

        yield* play.expect(Locator.testId("scope-any")).toHaveText("All workspaces");
        yield* play.expect(Locator.testId("scope-own")).toBeAbsent();
        yield* play.expect(Locator.testId("impersonate-admins")).toBeAbsent();
        yield* play.expect(Locator.testId("impersonate-denied")).toExist();
        yield* play.expect(HtmlLocator.role("button", { name: "Edit Ada Task" })).toExist();
        yield* play.expect(HtmlLocator.role("button", { name: "Delete Orphan File" })).toExist();
        yield* play.expect(Locator.testId("orphan-denied")).toBeAbsent();
      }).pipe(Effect.scoped, Effect.provide(makeAppTestLayer({ auth: "admin" }))),
  );

  it.effect(
    "enforces own-only resource access for standard user and dispatches parent Msg directly",
    () =>
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(CanProbeHost, {});

        yield* play.expect(Locator.testId("scope-any")).toBeAbsent();
        yield* play.expect(Locator.testId("scope-own")).toHaveText("Personal scope");
        yield* play.expect(HtmlLocator.role("button", { name: "Delete Orphan File" })).toBeAbsent();
        yield* play.expect(Locator.testId("orphan-denied")).toExist();

        // Stateless Can forwards parent Msg directly with zero stateful wrapper
        yield* play.expect(Locator.testId("click-count")).toHaveText("0");
        yield* play.click(HtmlLocator.role("button", { name: "Edit Ada Task" }));
        yield* play.expect(Locator.testId("click-count")).toHaveText("1");
      }).pipe(Effect.scoped, Effect.provide(makeAppTestLayer({ auth: "user" }))),
  );

  it.effect("fails closed for unknown/viewer role sessions", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(CanProbeHost, {});

      yield* play.expect(Locator.testId("scope-any")).toBeAbsent();
      yield* play.expect(Locator.testId("scope-own")).toExist();
      yield* play.expect(HtmlLocator.role("button", { name: "Edit Ada Task" })).toBeAbsent();
      yield* play.expect(HtmlLocator.role("button", { name: "Delete Orphan File" })).toBeAbsent();
      yield* play.expect(Locator.testId("orphan-denied")).toExist();
    }).pipe(
      Effect.scoped,
      Effect.provide(
        makeAppTestLayer({
          auth: { session: makeTestSession({ id: "user_ada_1", role: "viewer" }) },
        }),
      ),
    ),
  );

  it.effect("fails closed when unauthenticated (session.user is null)", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(CanProbeHost, {});

      yield* play.expect(Locator.testId("scope-any")).toBeAbsent();
      yield* play.expect(Locator.testId("scope-own")).toExist();
      yield* play.expect(HtmlLocator.role("button", { name: "Edit Ada Task" })).toBeAbsent();
      yield* play.expect(Locator.testId("orphan-denied")).toExist();
    }).pipe(Effect.scoped, Effect.provide(makeAppTestLayer({ auth: "unauthenticated" }))),
  );

  it("forbids unsupported resource actions at compile time", () => {
    const verifyCompileTimeConstraints = () => {
      const fakeH = {} as { readonly reads: { readonly session: { readonly user: null } } };
      // @ts-expect-error "file" forbids "update" action in Can
      Can(fakeH, { resource: "file", action: "update", ownerId: "u1", children: "Nope" });
    };
    expect(typeof verifyCompileTimeConstraints).toBe("function");
  });
});

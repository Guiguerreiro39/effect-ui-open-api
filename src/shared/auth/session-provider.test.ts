import * as Html from "@effect/ui/html/Html";
import * as HtmlPlay from "@effect/ui/html/testing/HtmlPlay";
import * as Locator from "@effect/ui/testing/Locator";
import * as Story from "@effect/ui/testing/Story";
import * as TestHost from "@effect/ui/testing/TestHost";
import { describe, expect, it } from "@effect/vitest";
import * as Arbitrary from "effect/Arbitrary";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import * as TestClock from "effect/testing/TestClock";
import type { AuthEnvelope } from "#shared/api/auth-client";
import { AuthClient } from "#shared/api/auth-client";
import { AuthSessionQuery } from "#shared/api/auth-session-query";
import { ApiHttpClient } from "#shared/api/http-client";
import { UnauthorizedHandler } from "#shared/api/unauthorized-handler";
import {
  ExpireSessionCommand,
  PurgeUserQueriesCommand,
  SessionProvider,
  SessionProviderLayer,
  SessionProviderMessage,
  SessionProviderNoDeps,
} from "#shared/auth/session-provider";
import { ClientConfig } from "#shared/config/client";
import { jsonResponse, makeTestHttpClient } from "#test/fakes/http";

const USER_A: AuthEnvelope = {
  session: {
    id: "sess_a",
    userId: "user_a",
    expiresAt: "2026-12-31T00:00:00.000Z",
  },
  user: {
    id: "user_a",
    name: "Alice",
    email: "alice@example.com",
    role: "user",
  },
};

const USER_B: AuthEnvelope = {
  session: {
    id: "sess_b",
    userId: "user_b",
    expiresAt: "2026-12-31T00:00:00.000Z",
  },
  user: {
    id: "user_b",
    name: "Bob",
    email: "bob@example.com",
    role: "admin",
  },
};

describe("SessionProvider state space (Story.explore & Story.check)", () => {
  it("exhaustively proves 401 storm deduplication and cross-account query purging via Story.explore", () => {
    const explored = Story.explore(
      SessionProviderNoDeps,
      {},
      {
        depth: 6,
        states: 5_000,
        messages: [
          SessionProviderMessage.SyncedSession({ session: USER_A }),
          SessionProviderMessage.SyncedSession({ session: USER_B }),
          SessionProviderMessage.SyncedSession({ session: null }),
          SessionProviderMessage.ReceivedUnauthorized({ requestId: "req-storm-1" }),
          SessionProviderMessage.ReceivedUnauthorized({ requestId: "req-storm-2" }),
          SessionProviderMessage.StartedSignOut(),
          SessionProviderMessage.CompletedSignOut(),
        ],
        commands: [
          [ExpireSessionCommand, { success: [SessionProviderMessage.CompletedExpireSession()] }],
          [
            PurgeUserQueriesCommand,
            { success: [SessionProviderMessage.CompletedPurgeUserQueries()] },
          ],
        ],
        transition: ({ before, message, after }) => {
          // Cross-account switch MUST keep session consistent with incoming user
          if (
            message._tag === "SyncedSession" &&
            message.session !== null &&
            !before.handlingExpiry &&
            !before.signingOut
          ) {
            expect(after.session?.user.id).toBe(message.session.user.id);
          }

          // Receiving 401 while already unauthenticated or expiring must be a pure no-op
          if (
            message._tag === "ReceivedUnauthorized" &&
            (before.session === null || before.handlingExpiry || before.signingOut)
          ) {
            expect(after).toEqual(before);
          }
        },
        invariant: (story) => {
          const pendingExpires = story.pending.filter(
            (p) => p.command.name === "auth/ExpireSession",
          );
          // Storm deduplication: NEVER more than one in-flight ExpireSessionCommand!
          expect(pendingExpires.length).toBeLessThanOrEqual(1);
          expect(story.model.handlingExpiry).toBe(pendingExpires.length === 1);

          // Teardown invariant: whenever expiry is running, session MUST already be null
          if (story.model.handlingExpiry) {
            expect(story.model.session).toBeNull();
            expect(story.model.status).toBe("unauthenticated");
          }

          // Status/session consistency
          if (story.model.status === "authenticated") {
            expect(story.model.session).not.toBeNull();
          }
          if (story.model.status === "unauthenticated") {
            expect(story.model.session).toBeNull();
          }
        },
      },
    );

    expect(explored.states).toBeGreaterThan(10);
    expect(explored.closed).toBe(true);
  });

  it.effect(
    "verifies random interleavings of 401 storms and account switches via Story.check",
    () =>
      Story.check(
        SessionProviderNoDeps,
        {},
        {
          runs: 80,
          messages: Arbitrary.schema(
            Schema.Literals([
              "syncA",
              "syncB",
              "syncNull",
              "unauth1",
              "unauth2",
              "startSignOut",
              "doneSignOut",
              "failQuery",
            ]),
          ).pipe(
            Arbitrary.map((tag) => {
              switch (tag) {
                case "syncA":
                  return SessionProviderMessage.SyncedSession({ session: USER_A });
                case "syncB":
                  return SessionProviderMessage.SyncedSession({ session: USER_B });
                case "syncNull":
                  return SessionProviderMessage.SyncedSession({ session: null });
                case "unauth1":
                  return SessionProviderMessage.ReceivedUnauthorized({ requestId: "req-1" });
                case "unauth2":
                  return SessionProviderMessage.ReceivedUnauthorized({ requestId: "req-2" });
                case "startSignOut":
                  return SessionProviderMessage.StartedSignOut();
                case "doneSignOut":
                  return SessionProviderMessage.CompletedSignOut();
                default:
                  return SessionProviderMessage.FailedSessionQuery();
              }
            }),
          ),
          commands: [
            [
              ExpireSessionCommand,
              { success: Arbitrary.Constant(SessionProviderMessage.CompletedExpireSession()) },
            ],
            [
              PurgeUserQueriesCommand,
              { success: Arbitrary.Constant(SessionProviderMessage.CompletedPurgeUserQueries()) },
            ],
          ],
          invariant: (story) => {
            const pendingExpires = story.pending.filter(
              (p) => p.command.name === "auth/ExpireSession",
            );
            expect(pendingExpires.length).toBeLessThanOrEqual(1);
            expect(story.model.handlingExpiry).toBe(pendingExpires.length === 1);
            if (story.model.handlingExpiry) {
              expect(story.model.session).toBeNull();
            }
          },
        },
      ),
  );

  it.effect(
    "issues PurgeUserQueriesCommand on direct cross-account switch (User A -> User B)",
    () =>
      Effect.gen(function* () {
        const s = yield* Story.make(SessionProviderNoDeps, {});
        s.loaded("session", USER_A);
        expect(s.model.session?.user.id).toBe("user_a");

        s.loaded("session", USER_B)
          .expectExact(PurgeUserQueriesCommand.make())
          .resolve(PurgeUserQueriesCommand, SessionProviderMessage.CompletedPurgeUserQueries());

        expect(s.model.session?.user.id).toBe("user_b");
      }).pipe(Effect.scoped),
  );
});

describe("SessionProvider tab-visibility & reconnect revalidation", () => {
  it.effect(
    "revalidates AuthSessionQuery after 5-minute staleTime on visibility & connectivity edges",
    () => {
      let fetchCount = 0;
      const testHttp = makeTestHttpClient({
        "GET /api/auth/get-session": () => {
          fetchCount += 1;
          return jsonResponse({
            session: {
              id: `sess_${fetchCount}`,
              userId: "user_a",
              expiresAt: "2026-12-31T00:00:00.000Z",
              token: "secret-wire-token",
            },
            user: {
              id: "user_a",
              name: fetchCount >= 2 ? "Alice Updated" : "Alice",
              email: "alice@example.com",
              role: "user",
            },
          });
        },
      });

      const Reader = Html.component({
        name: "SessionReader",
        model: Schema.Null,
        message: Schema.Never,
        reads: { session: SessionProvider },
      }).make({
        init: () => null,
        update: ($) => $.model,
        view: (h) =>
          h.div
            .attr("data-testid", "session-name")
            .children(h.reads.session.session?.user.name ?? "guest"),
      });

      const Host = Html.component({
        name: "SessionHost",
        model: Schema.Null,
        message: Schema.Never,
      }).make({
        init: () => null,
        update: ($) => $.model,
        view: (h) => SessionProvider(h, { view: () => Reader(h, {}) }),
      });

      const configLayer = ClientConfig.layerFromRecord({ VITE_API_URL: "" }).pipe(Layer.orDie);
      const apiHttpLayer = ApiHttpClient.layerClient.pipe(
        Layer.provide(testHttp.httpClientLayer),
        Layer.provide(configLayer),
      );
      const authClientLayer = AuthClient.layer.pipe(Layer.provide(apiHttpLayer));
      const queryLayer = AuthSessionQuery.layer.pipe(Layer.provide(authClientLayer));
      const fullLayer = Layer.mergeAll(
        configLayer,
        apiHttpLayer,
        authClientLayer,
        queryLayer,
        SessionProviderLayer,
        UnauthorizedHandler.live,
      ).pipe(Layer.provideMerge(TestHost.layer()));

      return Effect.gen(function* () {
        const play = yield* HtmlPlay.make(Host, {});
        expect(fetchCount).toBe(1);
        yield* play.expect(Locator.testId("session-name")).toHaveText("Alice");

        // Visibility edge before 5m staleTime -> no refetch
        yield* TestHost.setVisible(false);
        yield* TestHost.setVisible(true);
        yield* TestHost.settle;
        expect(fetchCount).toBe(1);

        // Advance past 5 minutes + visibility edge -> revalidates!
        yield* TestClock.adjust("5 minutes");
        yield* TestHost.setVisible(false);
        yield* TestHost.setVisible(true);
        yield* TestHost.settle;
        expect(fetchCount).toBe(2);
        yield* play.expect(Locator.testId("session-name")).toHaveText("Alice Updated");

        // Advance past 5 minutes + connectivity reconnect -> revalidates!
        yield* TestClock.adjust("5 minutes");
        yield* TestHost.setOnline(false);
        yield* TestHost.setOnline(true);
        yield* TestHost.settle;
        expect(fetchCount).toBe(3);
      }).pipe(Effect.scoped, Effect.provide(fullLayer));
    },
  );
});

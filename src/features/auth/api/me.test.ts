import * as Query from "@effect/ui/Query";
import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { MeLayer, MeQuery, MeTag, UpdateProfileCommand } from "#features/auth/api/me";
import { normalizeProfilePayload, ProfileValidation } from "#features/auth/model/validation";
import { AuthSessionTag, UserScopedTag } from "#shared/api/query-tags";
import { makeAppTestLayer, TEST_USER_SESSION } from "#test/fakes/app-layer";
import { jsonResponse, makeTestHttpClient } from "#test/fakes/http";

const BASE_ME_PROFILE = {
  id: TEST_USER_SESSION.user.id,
  name: TEST_USER_SESSION.user.name,
  email: TEST_USER_SESSION.user.email,
  emailVerified: true,
  image: "https://example.com/ada.png",
  role: "user",
  createdAt: "2026-01-15T10:00:00.000Z",
  updatedAt: "2026-01-15T10:00:00.000Z",
};

describe("MeQuery, UpdateProfileCommand, and ProfileValidation", () => {
  it("normalizes blank and whitespace-only image input to null and trims name", () => {
    expect(normalizeProfilePayload({ name: "  Ada Byron  ", image: "" })).toEqual({
      name: "Ada Byron",
      image: null,
    });
    expect(normalizeProfilePayload({ name: "Ada", image: "   \t\n  " })).toEqual({
      name: "Ada",
      image: null,
    });
    expect(
      normalizeProfilePayload({ name: "Ada", image: "  https://cdn.example.com/a.png  " }),
    ).toEqual({
      name: "Ada",
      image: "https://cdn.example.com/a.png",
    });

    const invalidEmptyName = ProfileValidation.submit(
      ProfileValidation.init({ name: "   ", image: "" }),
    );
    expect(ProfileValidation.validate(invalidEmptyName).fields.name._tag).toBe("Invalid");

    const validWhitespaceImage = ProfileValidation.submit(
      ProfileValidation.init({ name: "Ada Lovelace", image: "   " }),
    );
    expect(ProfileValidation.validate(validWhitespaceImage).fields.image._tag).toBe("Valid");
  });

  it.effect("fetches GET /api/v1/me via MeQuery and tags [UserScopedTag, MeTag]", () => {
    const testHttp = makeTestHttpClient({
      "GET /api/v1/me": () => jsonResponse(BASE_ME_PROFILE),
    });
    const appLayer = makeAppTestLayer({ httpClient: testHttp });

    return Effect.gen(function* () {
      const profile = yield* MeQuery.get({});
      expect(profile.name).toBe("Ada Lovelace");
      expect(profile.image).toBe("https://example.com/ada.png");
      expect(MeTag.name).toBe("me");
      expect(UserScopedTag.name).toBe("user-scoped");
      expect(AuthSessionTag.name).toBe("auth-session");
    }).pipe(
      Effect.scoped,
      Effect.provide(
        Layer.mergeAll(MeLayer.pipe(Layer.provide(appLayer)), appLayer, Query.layer()),
      ),
    );
  });

  it.effect("surfaces structured MeQueryError on GET /api/v1/me failure", () => {
    const testHttp = makeTestHttpClient({
      "GET /api/v1/me": () =>
        jsonResponse(
          {
            error: {
              code: "INTERNAL_SERVER_ERROR",
              message: "Profile service temporarily down",
              requestId: "req-me-500",
            },
          },
          { status: 500 },
        ),
    });
    const appLayer = makeAppTestLayer({ httpClient: testHttp });

    return Effect.gen(function* () {
      const err = yield* Effect.flip(MeQuery.get({}));
      expect(err._tag).toBe("MeQueryError");
      expect(err.status).toBe(500);
      expect(err.message).toBe("Profile service temporarily down");
    }).pipe(
      Effect.scoped,
      Effect.provide(
        Layer.mergeAll(MeLayer.pipe(Layer.provide(appLayer)), appLayer, Query.layer()),
      ),
    );
  });

  it("declares [MeTag, AuthSessionTag] invalidation on UpdateProfileCommand", () => {
    const command = UpdateProfileCommand.make({ name: "Ada Byron", image: null });
    expect(command.args).toEqual({ name: "Ada Byron", image: null });
    expect(command.invalidates).toEqual([MeTag, AuthSessionTag]);
  });
});

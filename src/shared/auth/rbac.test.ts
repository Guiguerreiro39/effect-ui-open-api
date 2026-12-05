import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import { ForbiddenError } from "#shared/api/errors";
import {
  Authorization,
  canAccessResource,
  canReadAny,
  clampResourceScope,
  hasPermission,
  isAdmin,
  isAppRole,
  RBAC_STATEMENTS,
  ROLE_STATEMENTS,
  requirePermission,
  requireResourceAccess,
  resolveAppRole,
} from "#shared/auth/rbac";

const userAccount = { id: "user_ada_1", role: "user" } as const;
const adminAccount = { id: "user_grace_admin", role: "admin" } as const;

describe("fail-closed RBAC policy & Authorization service (ADR-0003)", () => {
  it("mirrors hono-open-api's two roles exactly and omits impersonate-admins from admin.user", () => {
    expect(Object.keys(ROLE_STATEMENTS).sort()).toEqual(["admin", "user"]);
    expect(RBAC_STATEMENTS.user).toContain("impersonate-admins");
    expect(ROLE_STATEMENTS.admin.user).not.toContain("impersonate-admins");
    expect(RBAC_STATEMENTS.file).toEqual(["create", "read", "read:any", "delete", "delete:any"]);
    expect(RBAC_STATEMENTS.file).not.toContain("update");
  });

  it("fails closed on null, undefined, empty, viewer, or unknown roles", () => {
    expect(isAppRole("admin")).toBe(true);
    expect(isAppRole("user")).toBe(true);
    expect(isAppRole("viewer")).toBe(false);
    expect(isAppRole("member")).toBe(false);
    expect(isAppRole("")).toBe(false);
    expect(isAppRole(null)).toBe(false);
    expect(isAppRole(undefined)).toBe(false);

    expect(resolveAppRole("viewer")).toBeNull();
    expect(resolveAppRole(null)).toBeNull();
    expect(resolveAppRole(undefined)).toBeNull();
    expect(isAdmin(adminAccount)).toBe(true);
    expect(isAdmin(userAccount)).toBe(false);
    expect(isAdmin({ id: "u1", role: "viewer" })).toBe(false);
    expect(isAdmin(null)).toBe(false);

    const invalidUsers = [
      null,
      undefined,
      { id: "u1", role: null },
      { id: "u1", role: undefined },
      { id: "u1", role: "" },
      { id: "u1", role: "viewer" },
      { id: "u1", role: "member" },
      { id: "u1", role: "superadmin" },
    ] as const;

    for (const candidate of invalidUsers) {
      expect(hasPermission(candidate, { task: ["read"] })).toBe(false);
      expect(hasPermission(candidate, { file: ["read"] })).toBe(false);
      expect(hasPermission(candidate, {})).toBe(false);
      expect(canAccessResource(candidate, { resource: "task", ownerId: "u1" }, "read")).toBe(false);
      expect(canReadAny(candidate, "task")).toBe(false);
    }
  });

  it("evaluates ROLE_STATEMENTS strictly without an admin wildcard shortcut", () => {
    // Admin is denied impersonate-admins because ROLE_STATEMENTS.admin.user omits it
    expect(hasPermission(adminAccount, { user: ["impersonate"] })).toBe(true);
    expect(hasPermission(adminAccount, { user: ["impersonate-admins"] })).toBe(false);
    expect(hasPermission(adminAccount, { user: ["list", "set-role"], session: ["revoke"] })).toBe(
      true,
    );
    expect(hasPermission(adminAccount, { task: ["read:any", "update:any", "delete:any"] })).toBe(
      true,
    );
    expect(hasPermission(adminAccount, { file: ["read:any", "delete:any"] })).toBe(true);

    // Standard user gets own task/file actions only
    expect(hasPermission(userAccount, { task: ["create", "read", "update", "delete"] })).toBe(true);
    expect(hasPermission(userAccount, { file: ["create", "read", "delete"] })).toBe(true);
    expect(hasPermission(userAccount, { task: ["read:any"] })).toBe(false);
    expect(hasPermission(userAccount, { file: ["read:any"] })).toBe(false);
    expect(hasPermission(userAccount, { user: ["list"] })).toBe(false);
    expect(hasPermission(userAccount, { session: ["list"] })).toBe(false);
  });

  it("enforces ownership, missing ownerId fail-closed semantics, and compile-time action constraints in canAccessResource", () => {
    // Standard user: own resources allowed, foreign or missing ownerId denied
    expect(
      canAccessResource(userAccount, { resource: "task", ownerId: "user_ada_1" }, "read"),
    ).toBe(true);
    expect(
      canAccessResource(userAccount, { resource: "task", ownerId: "user_ada_1" }, "update"),
    ).toBe(true);
    expect(
      canAccessResource(userAccount, { resource: "task", ownerId: "user_ada_1" }, "delete"),
    ).toBe(true);
    expect(
      canAccessResource(userAccount, { resource: "task", ownerId: "user_other" }, "read"),
    ).toBe(false);
    expect(canAccessResource(userAccount, { resource: "task", ownerId: null }, "read")).toBe(false);
    expect(canAccessResource(userAccount, { resource: "task", ownerId: undefined }, "update")).toBe(
      false,
    );
    expect(canAccessResource(userAccount, { resource: "task", ownerId: "" }, "delete")).toBe(false);
    expect(
      canAccessResource({ id: "", role: "user" }, { resource: "task", ownerId: "" }, "read"),
    ).toBe(false);

    expect(
      canAccessResource(userAccount, { resource: "file", ownerId: "user_ada_1" }, "read"),
    ).toBe(true);
    expect(
      canAccessResource(userAccount, { resource: "file", ownerId: "user_ada_1" }, "delete"),
    ).toBe(true);
    expect(canAccessResource(userAccount, { resource: "file", ownerId: null }, "delete")).toBe(
      false,
    );

    // Admin: :any Resource Scope allows foreign and null/undefined ownerId
    expect(
      canAccessResource(adminAccount, { resource: "task", ownerId: "user_ada_1" }, "update"),
    ).toBe(true);
    expect(canAccessResource(adminAccount, { resource: "task", ownerId: null }, "delete")).toBe(
      true,
    );
    expect(canAccessResource(adminAccount, { resource: "file", ownerId: undefined }, "read")).toBe(
      true,
    );
    expect(canAccessResource(adminAccount, { resource: "file", ownerId: null }, "delete")).toBe(
      true,
    );

    // Scope clamping helper
    expect(clampResourceScope(adminAccount, "task", "all")).toBe("all");
    expect(clampResourceScope(adminAccount, "task", "own")).toBe("own");
    expect(clampResourceScope(userAccount, "task", "all")).toBe("own");
    expect(clampResourceScope(null, "file", "all")).toBe("own");

    // Compile-time RBAC_STATEMENTS constraint: "file" forbids "update"
    const verifyCompileTimeConstraints = () => {
      // @ts-expect-error "file" does not support "update" in RBAC_STATEMENTS
      canAccessResource(adminAccount, { resource: "file", ownerId: "u1" }, "update");
    };
    expect(typeof verifyCompileTimeConstraints).toBe("function");
  });

  it.effect(
    "Authorization service requirePermission and requireResourceAccess return Effect<void, ForbiddenError>",
    () =>
      Effect.gen(function* () {
        yield* requirePermission(adminAccount, { task: ["read:any"] });
        yield* requireResourceAccess(
          userAccount,
          { resource: "task", ownerId: "user_ada_1" },
          "update",
        );

        const deniedPermExit = yield* Effect.exit(
          requirePermission(adminAccount, { user: ["impersonate-admins"] }),
        );
        expect(Exit.isFailure(deniedPermExit)).toBe(true);
        if (Exit.isFailure(deniedPermExit)) {
          const failure = yield* Effect.flip(
            requirePermission(adminAccount, { user: ["impersonate-admins"] }),
          );
          expect(failure).toBeInstanceOf(ForbiddenError);
          expect(failure._tag).toBe("ForbiddenError");
          expect(failure.status).toBe(403);
          expect(failure.code).toBe("FORBIDDEN");
        }

        const missingOwnerFailure = yield* Effect.flip(
          requireResourceAccess(userAccount, { resource: "file", ownerId: null }, "delete"),
        );
        expect(missingOwnerFailure).toBeInstanceOf(ForbiddenError);
        expect(missingOwnerFailure.status).toBe(403);

        const unknownRoleFailure = yield* Effect.flip(
          requirePermission({ id: "u1", role: "viewer" }, { task: ["read"] }),
        );
        expect(unknownRoleFailure).toBeInstanceOf(ForbiddenError);
        expect(unknownRoleFailure.status).toBe(403);
      }).pipe(Effect.provide(Authorization.layer)),
  );
});

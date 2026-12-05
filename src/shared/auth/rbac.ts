import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { ForbiddenError } from "#shared/api/errors";

/**
 * Exact 1:1 mirror of `hono-open-api/src/core/auth/permissions.ts` (`ADR-0003`).
 * Note: `file` intentionally omits `"update"`, and `ROLE_STATEMENTS.admin.user`
 * intentionally omits `"impersonate-admins"`.
 */
export const RBAC_STATEMENTS = {
  user: [
    "create",
    "list",
    "set-role",
    "ban",
    "impersonate",
    "impersonate-admins",
    "delete",
    "set-password",
    "set-email",
    "get",
    "update",
  ],
  session: ["list", "revoke", "delete"],
  task: ["create", "read", "read:any", "update", "update:any", "delete", "delete:any"],
  file: ["create", "read", "read:any", "delete", "delete:any"],
} as const;

export const ROLE_STATEMENTS = {
  user: {
    user: [],
    session: [],
    task: ["create", "read", "update", "delete"],
    file: ["create", "read", "delete"],
  },
  admin: {
    user: [
      "create",
      "list",
      "set-role",
      "ban",
      "impersonate",
      "delete",
      "set-password",
      "set-email",
      "get",
      "update",
    ],
    session: ["list", "revoke", "delete"],
    task: ["create", "read", "read:any", "update", "update:any", "delete", "delete:any"],
    file: ["create", "read", "read:any", "delete", "delete:any"],
  },
} as const;

export type AppRole = keyof typeof ROLE_STATEMENTS;
export type RbacResource = keyof typeof RBAC_STATEMENTS;
export type RbacAction<R extends RbacResource = RbacResource> = (typeof RBAC_STATEMENTS)[R][number];

export type RbacPermissionMap = {
  readonly [K in RbacResource]?: ReadonlyArray<(typeof RBAC_STATEMENTS)[K][number]>;
};

export type ScopedResourceAction<R extends RbacResource> = {
  [A in RbacAction<R>]: `${A}:any` extends RbacAction<R> ? A : never;
}[RbacAction<R>];

export type ScopedResource = {
  [R in RbacResource]: ScopedResourceAction<R> extends never ? never : R;
}[RbacResource];

export interface RbacUser {
  readonly id: string;
  readonly role?: string | null | undefined;
}

export interface ResourceTarget<R extends ScopedResource = ScopedResource> {
  readonly resource: R;
  readonly ownerId?: string | null | undefined;
}

export type ResourceScope = "own" | "all";

/**
 * Type guard accepting strictly `hono-open-api`'s two canonical roles (`"admin" | "user"`).
 * Never accepts `"viewer"`, `"member"`, empty strings, or nullish values.
 */
export function isAppRole(role: unknown): role is AppRole {
  return role === "admin" || role === "user";
}

/**
 * Resolves a raw role string into a valid `AppRole` or `null` (fail-closed).
 */
export function resolveAppRole(role: string | null | undefined): AppRole | null {
  return isAppRole(role) ? role : null;
}

export function isAdmin(user: RbacUser | null | undefined): boolean {
  return resolveAppRole(user?.role) === "admin";
}

/**
 * Pure fail-closed role statement evaluation (`ADR-0003`).
 * - Returns `false` for `null`, `undefined`, missing, empty, or unknown roles.
 * - Never shortcuts `admin` to `true`; checks every requested action against `ROLE_STATEMENTS`.
 */
export function hasPermission(
  user: RbacUser | null | undefined,
  permissions: RbacPermissionMap,
): boolean {
  if (user == null) {
    return false;
  }
  const role = resolveAppRole(user.role);
  if (role === null) {
    return false;
  }

  const granted = ROLE_STATEMENTS[role];
  for (const [resource, actions] of Object.entries(permissions)) {
    if (actions === undefined || actions.length === 0) {
      continue;
    }
    if (!Object.hasOwn(granted, resource)) {
      return false;
    }
    const allowedActions = granted[resource as RbacResource] as ReadonlyArray<string>;
    for (const action of actions) {
      if (!allowedActions.includes(action)) {
        return false;
      }
    }
  }

  return true;
}

export function hasRoleAction<R extends RbacResource>(
  user: RbacUser | null | undefined,
  resource: R,
  action: RbacAction<R>,
): boolean {
  return hasPermission(user, { [resource]: [action] } as RbacPermissionMap);
}

/**
 * Compile-time constrained resource access evaluation (`ADR-0003`):
 * - Action is constrained by `RBAC_STATEMENTS` (e.g. `"file"` forbids `"update"`).
 * - Grants immediately when the user's role includes `${action}:any`.
 * - Otherwise requires the base `action` AND strict non-empty ownership (`ownerId === user.id`),
 *   failing closed whenever `ownerId` or `user.id` is null, undefined, or empty.
 */
export function canAccessResource<R extends ScopedResource>(
  user: RbacUser | null | undefined,
  target: ResourceTarget<R>,
  action: ScopedResourceAction<R>,
): boolean {
  if (user == null || resolveAppRole(user.role) === null) {
    return false;
  }

  const anyAction = `${action}:any` as RbacAction<R>;
  if (hasRoleAction(user, target.resource, anyAction)) {
    return true;
  }

  if (!hasRoleAction(user, target.resource, action as RbacAction<R>)) {
    return false;
  }

  return (
    typeof user.id === "string" &&
    user.id.length > 0 &&
    typeof target.ownerId === "string" &&
    target.ownerId.length > 0 &&
    target.ownerId === user.id
  );
}

export function canReadAny(user: RbacUser | null | undefined, resource: ScopedResource): boolean {
  return hasRoleAction(user, resource, "read:any" as RbacAction<typeof resource>);
}

/**
 * Clamps a requested `Resource Scope` (`"own" | "all"`) to `"own"` unless the user holds
 * `<resource>:read:any` (`ADR-0010`).
 */
export function clampResourceScope(
  user: RbacUser | null | undefined,
  resource: ScopedResource,
  requested: ResourceScope | undefined,
): ResourceScope {
  if (requested === "all" && canReadAny(user, resource)) {
    return "all";
  }
  return "own";
}

function makeForbiddenError(message: string): ForbiddenError {
  return new ForbiddenError({
    status: 403,
    code: "FORBIDDEN",
    message,
    requestId: "local-rbac",
  });
}

export interface AuthorizationShape {
  readonly hasPermission: (
    user: RbacUser | null | undefined,
    permissions: RbacPermissionMap,
  ) => boolean;
  readonly canAccessResource: <R extends ScopedResource>(
    user: RbacUser | null | undefined,
    target: ResourceTarget<R>,
    action: ScopedResourceAction<R>,
  ) => boolean;
  readonly requirePermission: (
    user: RbacUser | null | undefined,
    permissions: RbacPermissionMap,
    message?: string,
  ) => Effect.Effect<void, ForbiddenError>;
  readonly requireResourceAccess: <R extends ScopedResource>(
    user: RbacUser | null | undefined,
    target: ResourceTarget<R>,
    action: ScopedResourceAction<R>,
    message?: string,
  ) => Effect.Effect<void, ForbiddenError>;
}

const liveAuthorization: AuthorizationShape = {
  hasPermission,
  canAccessResource,
  requirePermission: (user, permissions, message) =>
    hasPermission(user, permissions)
      ? Effect.void
      : Effect.fail(
          makeForbiddenError(message ?? "You do not have permission to perform this action."),
        ),
  requireResourceAccess: (user, target, action, message) =>
    canAccessResource(user, target, action)
      ? Effect.void
      : Effect.fail(
          makeForbiddenError(
            message ?? `You do not have permission to ${action} this ${target.resource}.`,
          ),
        ),
};

/**
 * Effect-native `Authorization` `Service` (`ADR-0003`) enforcing fail-closed RBAC policies
 * using the canonical `ForbiddenError`.
 */
export class Authorization extends Context.Service<Authorization, AuthorizationShape>()(
  "@app/Authorization",
) {
  static readonly live: AuthorizationShape = liveAuthorization;
  static readonly layer: Layer.Layer<Authorization> = Layer.succeed(
    Authorization,
    liveAuthorization,
  );
}

export function requirePermission(
  user: RbacUser | null | undefined,
  permissions: RbacPermissionMap,
  message?: string,
): Effect.Effect<void, ForbiddenError, Authorization> {
  return Effect.flatMap(Authorization, (auth) =>
    auth.requirePermission(user, permissions, message),
  );
}

export function requireResourceAccess<R extends ScopedResource>(
  user: RbacUser | null | undefined,
  target: ResourceTarget<R>,
  action: ScopedResourceAction<R>,
  message?: string,
): Effect.Effect<void, ForbiddenError, Authorization> {
  return Effect.flatMap(Authorization, (auth) =>
    auth.requireResourceAccess(user, target, action, message),
  );
}

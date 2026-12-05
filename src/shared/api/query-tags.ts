import * as Query from "@effect/ui/Query";

/**
 * Invalidation tag for all user-scoped domain queries (tasks, files, `/api/v1/me`).
 * Purged on explicit sign-out, `401` session expiry, and cross-account switches.
 */
export const UserScopedTag = Query.Tag("user-scoped");

/**
 * Invalidation tag exclusively for `AuthSessionQuery` (`ADR-0003`).
 * Distinct from `UserScopedTag` so profile updates (`PATCH /api/v1/me`) can
 * refresh session metadata without purging unrelated user queries.
 */
export const AuthSessionTag = Query.Tag("auth-session");

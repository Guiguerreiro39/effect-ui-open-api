import * as Option from "effect/Option";
import type { AuthEnvelope } from "#shared/api/auth-client";
import { AppRoute, type ProtectedRoute } from "./routes.ts";

// biome-ignore lint/suspicious/noControlCharactersInRegex: Explicitly reject ASCII control characters in redirect paths.
const CONTROL_CHAR_PATTERN = /[\u0000-\u001f\u007f]/;
const PROTOCOL_SCHEME_PATTERN = /^[a-zA-Z][a-zA-Z\d+\-.]*:/;

export type GuardDecision =
  | { readonly _tag: "Allow" }
  | { readonly _tag: "Redirect"; readonly to: AppRoute };

export function isProtectedRoute(route: AppRoute): route is ProtectedRoute {
  return route._tag === "Home" || route._tag === "Tasks" || route._tag === "Files";
}

/**
 * Validates a post-login redirect target strictly as a same-origin relative app path.
 * Rejects protocol-relative (`//`), backslash bypasses (`/\` or any `\`),
 * absolute URIs (`https:`, `javascript:`, etc.), control characters, and `/login` loops.
 */
export function sanitizeRedirect(redirect: string | undefined): string {
  if (typeof redirect !== "string") {
    return "/";
  }

  const trimmed = redirect.trim();
  if (
    trimmed.length === 0 ||
    !trimmed.startsWith("/") ||
    trimmed.startsWith("//") ||
    trimmed.startsWith("/\\") ||
    trimmed.includes("\\") ||
    CONTROL_CHAR_PATTERN.test(trimmed) ||
    PROTOCOL_SCHEME_PATTERN.test(trimmed)
  ) {
    return "/";
  }

  try {
    const parsed = new URL(trimmed, "http://localhost");
    if (parsed.origin !== "http://localhost" || !parsed.pathname.startsWith("/")) {
      return "/";
    }
    if (parsed.pathname === "/login" || parsed.pathname.startsWith("/login/")) {
      return "/";
    }
    return `${parsed.pathname}${parsed.search}`;
  } catch {
    return "/";
  }
}

/**
 * Single-source, host-agnostic route access policy (`ADR-0003`, `ADR-0010`).
 * Governs both pre-render SSR HTTP `302` redirects in `src/app/entry-server.ts`
 * and reactive client `Router.replace` transitions inside `App`.
 */
export function guardRoute(route: AppRoute, session: AuthEnvelope | null): GuardDecision {
  if (isProtectedRoute(route) && session === null) {
    const currentUrl = AppRoute.print(route);
    return {
      _tag: "Redirect",
      to: AppRoute.Login({ search: { redirect: currentUrl } }),
    };
  }

  if (route._tag === "Login" && session !== null) {
    const safePath = sanitizeRedirect(route.search.redirect);
    const resolved = AppRoute.resolve(safePath);
    if (
      Option.isSome(resolved) &&
      !resolved.value.notFound &&
      resolved.value.route._tag !== "Login"
    ) {
      return {
        _tag: "Redirect",
        to: resolved.value.route,
      };
    }
    return {
      _tag: "Redirect",
      to: AppRoute.Home(),
    };
  }

  return { _tag: "Allow" };
}

import { describe, expect, it } from "@effect/vitest";
import type { AuthEnvelope } from "#shared/api/auth-client";
import { guardRoute, isProtectedRoute, sanitizeRedirect } from "#shared/routing/guards";
import { AppRoute } from "#shared/routing/routes";

const SAMPLE_SESSION: AuthEnvelope = {
  session: {
    id: "sess_1",
    userId: "user_1",
    expiresAt: "2026-12-31T00:00:00.000Z",
  },
  user: {
    id: "user_1",
    name: "Ada Lovelace",
    email: "ada@example.com",
    role: "user",
  },
};

describe("sanitizeRedirect", () => {
  it("allows safe relative app paths and preserves query strings", () => {
    expect(sanitizeRedirect("/")).toBe("/");
    expect(sanitizeRedirect("/tasks")).toBe("/tasks");
    expect(sanitizeRedirect("/tasks?scope=all&limit=25")).toBe("/tasks?scope=all&limit=25");
    expect(sanitizeRedirect("/files?cursor=abc")).toBe("/files?cursor=abc");
    expect(sanitizeRedirect("  /showcase  ")).toBe("/showcase");
  });

  it("rejects protocol-relative //, backslash /\\, absolute URIs, control chars, and /login loops", () => {
    expect(sanitizeRedirect(undefined)).toBe("/");
    expect(sanitizeRedirect("")).toBe("/");
    expect(sanitizeRedirect("   ")).toBe("/");
    expect(sanitizeRedirect("//evil.example/phish")).toBe("/");
    expect(sanitizeRedirect("///evil.example")).toBe("/");
    expect(sanitizeRedirect("/\\evil.example")).toBe("/");
    expect(sanitizeRedirect("/tasks\\..\\evil")).toBe("/");
    expect(sanitizeRedirect("https://evil.example/tasks")).toBe("/");
    expect(sanitizeRedirect("http://localhost:3000/tasks")).toBe("/");
    expect(sanitizeRedirect("javascript:alert(1)")).toBe("/");
    expect(sanitizeRedirect("data:text/html,<script>")).toBe("/");
    expect(sanitizeRedirect("tasks")).toBe("/");
    expect(sanitizeRedirect("/tasks\r\nSet-Cookie: a=b")).toBe("/");
    expect(sanitizeRedirect("/login")).toBe("/");
    expect(sanitizeRedirect("/login?redirect=/tasks")).toBe("/");
  });
});

describe("guardRoute", () => {
  it("identifies protected routes accurately", () => {
    expect(isProtectedRoute(AppRoute.Home())).toBe(true);
    expect(isProtectedRoute(AppRoute.Tasks({ search: {} }))).toBe(true);
    expect(isProtectedRoute(AppRoute.Files({ search: {} }))).toBe(true);
    expect(isProtectedRoute(AppRoute.Login({ search: {} }))).toBe(false);
    expect(isProtectedRoute(AppRoute.Showcase())).toBe(false);
    expect(isProtectedRoute(AppRoute.NotFound({ params: { "*": "missing" } }))).toBe(false);
  });

  it("redirects unauthenticated users on protected routes to /login?redirect=<path+search>", () => {
    const homeDecision = guardRoute(AppRoute.Home(), null);
    expect(homeDecision._tag).toBe("Redirect");
    if (homeDecision._tag === "Redirect") {
      expect(AppRoute.print(homeDecision.to)).toBe("/login?redirect=%2F");
    }

    const tasksDecision = guardRoute(AppRoute.Tasks({ search: { scope: "all", limit: 20 } }), null);
    expect(tasksDecision._tag).toBe("Redirect");
    if (tasksDecision._tag === "Redirect") {
      expect(tasksDecision.to._tag).toBe("Login");
      if (tasksDecision.to._tag === "Login") {
        expect(tasksDecision.to.search.redirect).toBe("/tasks?limit=20&scope=all");
      }
    }

    const filesDecision = guardRoute(AppRoute.Files({ search: { cursor: "c1" } }), null);
    expect(filesDecision._tag).toBe("Redirect");
    if (filesDecision._tag === "Redirect") {
      expect(filesDecision.to._tag).toBe("Login");
      if (filesDecision.to._tag === "Login") {
        expect(filesDecision.to.search.redirect).toBe("/files?cursor=c1");
      }
    }
  });

  it("allows authenticated users on protected routes", () => {
    expect(guardRoute(AppRoute.Home(), SAMPLE_SESSION)).toEqual({ _tag: "Allow" });
    expect(guardRoute(AppRoute.Tasks({ search: {} }), SAMPLE_SESSION)).toEqual({ _tag: "Allow" });
    expect(guardRoute(AppRoute.Files({ search: {} }), SAMPLE_SESSION)).toEqual({ _tag: "Allow" });
  });

  it("redirects authenticated users away from /login using sanitizeRedirect", () => {
    const safeRedirect = guardRoute(
      AppRoute.Login({ search: { redirect: "/tasks?scope=own&limit=10" } }),
      SAMPLE_SESSION,
    );
    expect(safeRedirect._tag).toBe("Redirect");
    if (safeRedirect._tag === "Redirect") {
      expect(safeRedirect.to._tag).toBe("Tasks");
      if (safeRedirect.to._tag === "Tasks") {
        expect(safeRedirect.to.search.scope).toBe("own");
        expect(safeRedirect.to.search.limit).toBe(10);
      }
    }

    const evilRedirect = guardRoute(
      AppRoute.Login({ search: { redirect: "//evil.com/steal" } }),
      SAMPLE_SESSION,
    );
    expect(evilRedirect).toEqual({ _tag: "Redirect", to: AppRoute.Home() });

    const backslashRedirect = guardRoute(
      AppRoute.Login({ search: { redirect: "/\\evil.com" } }),
      SAMPLE_SESSION,
    );
    expect(backslashRedirect).toEqual({ _tag: "Redirect", to: AppRoute.Home() });

    const defaultRedirect = guardRoute(AppRoute.Login({ search: {} }), SAMPLE_SESSION);
    expect(defaultRedirect).toEqual({ _tag: "Redirect", to: AppRoute.Home() });
  });

  it("allows public routes (/showcase, /login when guest, NotFound) in their valid states", () => {
    expect(guardRoute(AppRoute.Login({ search: {} }), null)).toEqual({ _tag: "Allow" });
    expect(guardRoute(AppRoute.Showcase(), null)).toEqual({ _tag: "Allow" });
    expect(guardRoute(AppRoute.Showcase(), SAMPLE_SESSION)).toEqual({ _tag: "Allow" });
    expect(guardRoute(AppRoute.NotFound({ params: { "*": "missing" } }), null)).toEqual({
      _tag: "Allow",
    });
    expect(guardRoute(AppRoute.NotFound({ params: { "*": "missing" } }), SAMPLE_SESSION)).toEqual({
      _tag: "Allow",
    });
  });
});

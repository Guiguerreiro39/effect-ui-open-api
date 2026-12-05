import { describe, expect, it } from "@effect/vitest";
import * as Option from "effect/Option";
import { AppRoute, ProtectedRoute, PublicRoute } from "#shared/routing/routes";

describe("shared/routing/routes", () => {
  it("resolves all canonical routes and query parameters", () => {
    const home = AppRoute.resolve("/");
    expect(Option.isSome(home)).toBe(true);
    if (Option.isSome(home)) {
      expect(home.value.route._tag).toBe("Home");
      expect(home.value.notFound).toBe(false);
    }

    const tasks = AppRoute.resolve("/tasks?cursor=abc&limit=25&scope=all&userId=u1&status=active");
    expect(Option.isSome(tasks)).toBe(true);
    if (Option.isSome(tasks)) {
      expect(tasks.value.route._tag).toBe("Tasks");
      if (tasks.value.route._tag === "Tasks") {
        expect(tasks.value.route.search).toEqual({
          cursor: "abc",
          limit: 25,
          scope: "all",
          userId: "u1",
          status: "active",
        });
      }
    }

    const files = AppRoute.resolve("/files?cursor=f1&limit=10&scope=own&userId=u2");
    expect(Option.isSome(files)).toBe(true);
    if (Option.isSome(files)) {
      expect(files.value.route._tag).toBe("Files");
      if (files.value.route._tag === "Files") {
        expect(files.value.route.search).toEqual({
          cursor: "f1",
          limit: 10,
          scope: "own",
          userId: "u2",
        });
      }
    }

    const login = AppRoute.resolve("/login?redirect=%2Ftasks");
    expect(Option.isSome(login)).toBe(true);
    if (Option.isSome(login) && login.value.route._tag === "Login") {
      expect(login.value.route.search.redirect).toBe("/tasks");
    }

    const showcase = AppRoute.resolve("/showcase");
    expect(Option.isSome(showcase)).toBe(true);
    if (Option.isSome(showcase)) {
      expect(showcase.value.route._tag).toBe("Showcase");
    }
  });

  it("resolves unknown paths to NotFound with notFound=true", () => {
    const unknown = AppRoute.resolve("/does-not-exist/nested");
    expect(Option.isSome(unknown)).toBe(true);
    if (Option.isSome(unknown)) {
      expect(unknown.value.route._tag).toBe("NotFound");
      expect(unknown.value.notFound).toBe(true);
    }
  });

  it("prints typed hrefs and exposes ProtectedRoute and PublicRoute subsets", () => {
    expect(AppRoute.Home.href()).toBe("/");
    expect(AppRoute.Tasks.href({ search: { scope: "all", status: "completed" } })).toBe(
      "/tasks?scope=all&status=completed",
    );
    expect(AppRoute.Files.href()).toBe("/files");
    expect(AppRoute.Login.href({ search: { redirect: "/files" } })).toBe(
      "/login?redirect=%2Ffiles",
    );
    expect(AppRoute.Showcase.href()).toBe("/showcase");

    expect(ProtectedRoute.Home()._tag).toBe("Home");
    expect(ProtectedRoute.Tasks()._tag).toBe("Tasks");
    expect(ProtectedRoute.Files()._tag).toBe("Files");
    expect(PublicRoute.Login()._tag).toBe("Login");
    expect(PublicRoute.Showcase()._tag).toBe("Showcase");
    expect(PublicRoute.NotFound({ params: { "*": "missing" } })._tag).toBe("NotFound");
  });
});

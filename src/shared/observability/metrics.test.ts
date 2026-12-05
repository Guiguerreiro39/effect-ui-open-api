import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Metric from "effect/Metric";
import {
  extractSafeMessageTag,
  recordSlowPhase,
  recordSsrMetrics,
  SLOW_PHASE_BUDGET_MS,
  SSR_RENDER_DURATION_METRIC_NAME,
  SSR_RESPONSE_STATUS_METRIC_NAME,
  slowPhasesMetricsLayer,
  UI_SLOW_PHASE_METRIC_NAME,
} from "#shared/observability/metrics";

describe("shared/observability/metrics", () => {
  it("extracts strictly safe message tags and never leaks raw payloads", () => {
    expect(
      extractSafeMessageTag({
        _tag: "SubmittedSignIn",
        password: "secret-password",
        email: "ada@example.com",
      }),
    ).toBe("SubmittedSignIn");
    expect(extractSafeMessageTag({ password: "no-tag-secret" })).toBe("unknown");
    expect(extractSafeMessageTag("raw-string-secret")).toBe("unknown");
    expect(extractSafeMessageTag(null)).toBe("none");
    expect(extractSafeMessageTag(undefined)).toBe("none");
    expect(SLOW_PHASE_BUDGET_MS).toEqual({ update: 16, view: 16, flush: 16 });
  });

  it.effect(
    "records slow update, view, and flush phases into Effect Metric.histogram tagged strictly with { phase, componentPath, messageTag }",
    () =>
      Effect.gen(function* () {
        yield* recordSlowPhase({
          phase: "update",
          path: "/App/LoginRoutePage/SignInForm",
          component: "SignInForm",
          message: {
            _tag: "SubmittedLogin",
            password: "never-leak-this-password",
            email: "never-leak@example.com",
          },
          duration: 28.5,
          budget: 16,
        });

        yield* recordSlowPhase({
          phase: "view",
          path: "/App/TasksWorkspace",
          component: "TasksWorkspace",
          duration: 22.1,
          budget: 16,
        });

        yield* recordSlowPhase({
          phase: "flush",
          duration: 35.0,
          budget: 16,
        });

        const snapshots = yield* Metric.snapshot;
        const slowSnapshots = snapshots.filter((entry) => entry.id === UI_SLOW_PHASE_METRIC_NAME);

        expect(slowSnapshots.length).toBeGreaterThanOrEqual(3);

        const updateSnap = slowSnapshots.find(
          (s) =>
            s.attributes?.phase === "update" &&
            s.attributes?.componentPath === "/App/LoginRoutePage/SignInForm" &&
            s.attributes?.messageTag === "SubmittedLogin",
        );
        expect(updateSnap).toBeDefined();
        expect(Object.keys(updateSnap?.attributes ?? {}).sort()).toEqual([
          "componentPath",
          "messageTag",
          "phase",
        ]);
        expect(updateSnap?.type === "Histogram" && updateSnap.state.count).toBeGreaterThanOrEqual(
          1,
        );

        const viewSnap = slowSnapshots.find(
          (s) =>
            s.attributes?.phase === "view" &&
            s.attributes?.componentPath === "/App/TasksWorkspace" &&
            s.attributes?.messageTag === "none",
        );
        expect(viewSnap).toBeDefined();

        const flushSnap = slowSnapshots.find(
          (s) =>
            s.attributes?.phase === "flush" &&
            s.attributes?.componentPath === "root" &&
            s.attributes?.messageTag === "none",
        );
        expect(flushSnap).toBeDefined();

        const serialized = JSON.stringify(slowSnapshots);
        expect(serialized).not.toContain("never-leak-this-password");
        expect(serialized).not.toContain("never-leak@example.com");
      }),
  );

  it.effect("records server SSR render-duration and status histograms", () =>
    Effect.gen(function* () {
      yield* recordSsrMetrics({
        route: "Tasks",
        status: 200,
        durationMs: 42.5,
      });

      yield* recordSsrMetrics({
        route: "Home",
        status: 500,
        durationMs: 112.0,
      });

      const snapshots = yield* Metric.snapshot;
      const durationSnap = snapshots.find(
        (s) =>
          s.id === SSR_RENDER_DURATION_METRIC_NAME &&
          s.attributes?.route === "Tasks" &&
          s.attributes?.status === "200",
      );
      expect(durationSnap).toBeDefined();
      expect(durationSnap?.type).toBe("Histogram");
      if (durationSnap?.type === "Histogram") {
        expect(durationSnap.state.count).toBeGreaterThanOrEqual(1);
        expect(durationSnap.state.sum).toBeGreaterThanOrEqual(42.5);
      }

      const statusSnap = snapshots.find(
        (s) =>
          s.id === SSR_RESPONSE_STATUS_METRIC_NAME &&
          s.attributes?.route === "Home" &&
          s.attributes?.status === "500",
      );
      expect(statusSnap).toBeDefined();
      expect(statusSnap?.type).toBe("Histogram");
      if (statusSnap?.type === "Histogram") {
        expect(statusSnap.state.count).toBeGreaterThanOrEqual(1);
        expect(statusSnap.state.max).toBeGreaterThanOrEqual(500);
      }
    }),
  );

  it.effect("builds slowPhasesMetricsLayer cleanly", () =>
    Effect.void.pipe(Effect.provide(slowPhasesMetricsLayer)),
  );
});

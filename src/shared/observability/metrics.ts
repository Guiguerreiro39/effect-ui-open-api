import * as Renderer from "@effect/ui/Renderer";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Metric from "effect/Metric";

export const SLOW_PHASE_BUDGET_MS = {
  update: 16,
  view: 16,
  flush: 16,
} as const;

export const UI_SLOW_PHASE_METRIC_NAME = "ui_slow_phase_duration_ms";
export const SSR_RENDER_DURATION_METRIC_NAME = "ssr_render_duration_ms";
export const SSR_RESPONSE_STATUS_METRIC_NAME = "ssr_response_status";

export const uiSlowPhaseDurationHistogram = Metric.histogram(UI_SLOW_PHASE_METRIC_NAME, {
  description: "Duration in milliseconds of slow @effect/ui update/view/flush phases",
  boundaries: [16, 32, 50, 100, 250, 500, 1000, 2500],
});

export const ssrRenderDurationHistogram = Metric.histogram(SSR_RENDER_DURATION_METRIC_NAME, {
  description: "Server-side render duration in milliseconds",
  boundaries: [5, 10, 25, 50, 100, 250, 500, 1000, 2500],
});

export const ssrResponseStatusHistogram = Metric.histogram(SSR_RESPONSE_STATUS_METRIC_NAME, {
  description: "Server-side render HTTP status code distribution",
  boundaries: [200, 300, 400, 500, 600],
});

/**
 * Extracts strictly the low-cardinality `_tag` string from a TEA message object,
 * never forwarding raw message payloads or PII (`ADR-0006`).
 */
export function extractSafeMessageTag(message: unknown): string {
  if (message === null || message === undefined) {
    return "none";
  }
  if (
    typeof message === "object" &&
    "_tag" in message &&
    typeof message._tag === "string" &&
    message._tag.trim().length > 0
  ) {
    return message._tag;
  }
  return "unknown";
}

/**
 * Records a slow `@effect/ui` render phase into `uiSlowPhaseDurationHistogram`
 * tagged strictly with `{ phase, componentPath, messageTag }` (never raw payloads).
 */
export function recordSlowPhase(slow: Renderer.SlowPhase): Effect.Effect<void> {
  const attributes = {
    phase: slow.phase,
    componentPath: slow.phase === "flush" ? "root" : slow.path,
    messageTag: slow.phase === "update" ? extractSafeMessageTag(slow.message) : "none",
  } as const;

  return Metric.update(
    Metric.withAttributes(uiSlowPhaseDurationHistogram, attributes),
    slow.duration,
  );
}

/**
 * Wires `Renderer.slowPhases({ update: 16, view: 16, flush: 16 })` into Effect `Metric.histogram`
 * (`ADR-0006`).
 */
export const slowPhasesMetricsLayer: Layer.Layer<never> = Layer.unwrap(
  Effect.gen(function* () {
    const services = yield* Effect.context<never>();
    return Renderer.slowPhases({
      update: SLOW_PHASE_BUDGET_MS.update,
      view: SLOW_PHASE_BUDGET_MS.view,
      flush: SLOW_PHASE_BUDGET_MS.flush,
      onSlow: (slow) => {
        try {
          Effect.runSyncWith(services)(recordSlowPhase(slow));
        } catch {
          // Never throw from slow-phase instrumentation.
        }
      },
    });
  }),
);

export interface SsrMetricsInput {
  readonly route: string;
  readonly status: number;
  readonly durationMs: number;
}

/**
 * Records server SSR render-duration and HTTP status histograms (`ADR-0006`).
 */
export function recordSsrMetrics(input: SsrMetricsInput): Effect.Effect<void> {
  const attributes = {
    route: input.route,
    status: String(input.status),
  } as const;

  return Effect.all(
    [
      Metric.update(
        Metric.withAttributes(ssrRenderDurationHistogram, attributes),
        Math.max(0, input.durationMs),
      ),
      Metric.update(Metric.withAttributes(ssrResponseStatusHistogram, attributes), input.status),
    ],
    { discard: true },
  );
}

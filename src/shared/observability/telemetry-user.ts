import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { type AppRole, resolveAppRole } from "#shared/auth/rbac";

export type TelemetryUserRole = AppRole | "unknown";

/**
 * Strictly non-PII user identity propagated to logs, error reports, and Tier-2 adapters (`ADR-0006`).
 * Deliberately excludes `email`, `name`, `image`, and session tokens.
 */
export type TelemetryUser = {
  readonly id: string;
  readonly role: TelemetryUserRole;
} | null;

export interface TelemetryUserSource {
  readonly id: string;
  readonly role?: string | null | undefined;
}

/**
 * Projects any auth user-like record to strictly `{ id, role } | null`,
 * stripping `email` and any other PII fields. Unknown/missing roles normalize to `"unknown"`.
 */
export function toTelemetryUser(user: TelemetryUserSource | null | undefined): TelemetryUser {
  if (user === null || user === undefined) {
    return null;
  }
  const id = user.id.trim();
  if (id.length === 0) {
    return null;
  }
  return {
    id,
    role: resolveAppRole(user.role) ?? "unknown",
  };
}

export function telemetryUsersEqual(a: TelemetryUser, b: TelemetryUser): boolean {
  if (a === b) {
    return true;
  }
  if (a === null || b === null) {
    return false;
  }
  return a.id === b.id && a.role === b.role;
}

export function toTelemetryUserAttributes(user: TelemetryUser): Readonly<Record<string, string>> {
  if (user === null) {
    return {};
  }
  return {
    "user.id": user.id,
    "user.role": user.role,
  };
}

export type SessionTelemetryListener = (user: TelemetryUser) => void;

export interface SessionTelemetryShape {
  readonly getUser: () => Effect.Effect<TelemetryUser>;
  readonly getUserSync: () => TelemetryUser;
  readonly setUser: (user: TelemetryUser) => Effect.Effect<void>;
  readonly subscribe: (listener: SessionTelemetryListener) => Effect.Effect<() => void>;
}

function makeNoopSessionTelemetry(): SessionTelemetryShape {
  return {
    getUser: () => Effect.succeed(null),
    getUserSync: () => null,
    setUser: () => Effect.void,
    subscribe: () => Effect.succeed(() => undefined),
  };
}

export function makeLiveSessionTelemetry(initialUser: TelemetryUser = null): SessionTelemetryShape {
  let current: TelemetryUser =
    initialUser === null ? null : { id: initialUser.id, role: initialUser.role };
  const listeners = new Set<SessionTelemetryListener>();

  return {
    getUser: () => Effect.sync(() => current),
    getUserSync: () => current,
    setUser: (rawNext) =>
      Effect.sync(() => {
        const next: TelemetryUser =
          rawNext === null
            ? null
            : { id: rawNext.id, role: resolveAppRole(rawNext.role) ?? "unknown" };
        if (telemetryUsersEqual(current, next)) {
          return;
        }
        current = next;
        for (const listener of listeners) {
          try {
            listener(next);
          } catch {
            // Keep telemetry listeners isolated from app execution.
          }
        }
      }),
    subscribe: (listener) =>
      Effect.sync(() => {
        listeners.add(listener);
        return () => {
          listeners.delete(listener);
        };
      }),
  };
}

/**
 * Effect `Service` propagating non-PII `TelemetryUser` (`{ id, role } | null`)
 * from `SessionProvider` to logs, `ErrorReporter`s, and optional Tier-2 adapters (`ADR-0006`).
 * Uses `layerNoop` in SSR/stateless tests and `live` in browser runtimes.
 */
export class SessionTelemetry extends Context.Service<SessionTelemetry, SessionTelemetryShape>()(
  "@app/SessionTelemetry",
) {
  static readonly layerNoop: Layer.Layer<SessionTelemetry> = Layer.succeed(
    SessionTelemetry,
    makeNoopSessionTelemetry(),
  );

  static readonly live: Layer.Layer<SessionTelemetry> = Layer.sync(SessionTelemetry, () =>
    makeLiveSessionTelemetry(null),
  );
}

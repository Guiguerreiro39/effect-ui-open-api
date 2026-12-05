import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as PubSub from "effect/PubSub";
import * as Queue from "effect/Queue";
import * as Ref from "effect/Ref";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";

export const ThemeMode = Schema.Literals(["system", "light", "dark"]);
export type ThemeMode = typeof ThemeMode.Type;

export const ThemePreset = Schema.Literals(["warm-tactile", "editorial-slate", "neo-brutalist"]);
export type ThemePreset = typeof ThemePreset.Type;

export const ResolvedThemeMode = Schema.Literals(["light", "dark"]);
export type ResolvedThemeMode = typeof ResolvedThemeMode.Type;

export const ThemeSnapshot = Schema.Struct({
  mode: ThemeMode,
  preset: ThemePreset,
  systemDark: Schema.Boolean,
});
export type ThemeSnapshot = typeof ThemeSnapshot.Type;

export const THEME_MODE_KEY = "theme-mode";
export const THEME_PRESET_KEY = "theme-preset";
export const DEFAULT_THEME_MODE: ThemeMode = "system";
export const DEFAULT_THEME_PRESET: ThemePreset = "warm-tactile";

export interface ThemePresetMeta {
  readonly id: ThemePreset;
  readonly label: string;
  readonly description: string;
}

export const THEME_PRESETS: ReadonlyArray<ThemePresetMeta> = [
  {
    id: "warm-tactile",
    label: "Warm Tactile Studio",
    description: "Terracotta, sage & parchment with offset tactile elevation",
  },
  {
    id: "editorial-slate",
    label: "Editorial Slate",
    description: "Cool slate, indigo & emerald with diffuse elevation",
  },
  {
    id: "neo-brutalist",
    label: "Neo Brutalist",
    description: "High-contrast cobalt, citron & crisp hard shadows",
  },
];

export const isThemeMode = Schema.is(ThemeMode);
export const isThemePreset = Schema.is(ThemePreset);

export function parseStoredThemeMode(raw: string | null | undefined): ThemeMode {
  return raw !== null && raw !== undefined && isThemeMode(raw) ? raw : DEFAULT_THEME_MODE;
}

export function parseStoredThemePreset(raw: string | null | undefined): ThemePreset {
  return raw !== null && raw !== undefined && isThemePreset(raw) ? raw : DEFAULT_THEME_PRESET;
}

export function resolveThemeMode(mode: ThemeMode, systemDark: boolean): ResolvedThemeMode {
  if (mode === "dark") return "dark";
  if (mode === "light") return "light";
  return systemDark ? "dark" : "light";
}

export interface ThemeStorageShape {
  readonly read: Effect.Effect<ThemeSnapshot>;
  readonly writeMode: (mode: ThemeMode) => Effect.Effect<void>;
  readonly writePreset: (preset: ThemePreset) => Effect.Effect<void>;
  readonly changes: Stream.Stream<ThemeSnapshot>;
}

export interface ThemeStorageMemoryOptions {
  readonly mode?: ThemeMode | undefined;
  readonly preset?: ThemePreset | undefined;
  readonly systemDark?: boolean | undefined;
}

export interface ThemeStorageMemoryHandle {
  readonly service: ThemeStorageShape;
  readonly simulateExternalChange: (patch: Partial<ThemeSnapshot>) => Effect.Effect<void>;
}

function readBrowserSnapshot(): ThemeSnapshot {
  if (typeof window === "undefined") {
    return {
      mode: DEFAULT_THEME_MODE,
      preset: DEFAULT_THEME_PRESET,
      systemDark: false,
    };
  }

  let mode: ThemeMode = DEFAULT_THEME_MODE;
  let preset: ThemePreset = DEFAULT_THEME_PRESET;
  let systemDark = false;

  try {
    mode = parseStoredThemeMode(window.localStorage.getItem(THEME_MODE_KEY));
    preset = parseStoredThemePreset(window.localStorage.getItem(THEME_PRESET_KEY));
  } catch {
    // Storage access may be blocked in restricted browser contexts.
  }

  try {
    systemDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
  } catch {
    systemDark = false;
  }

  return { mode, preset, systemDark };
}

export class ThemeStorage extends Context.Service<ThemeStorage, ThemeStorageShape>()(
  "@app/ThemeStorage",
) {
  static readonly layerServer: Layer.Layer<ThemeStorage> = Layer.succeed(ThemeStorage, {
    read: Effect.succeed({
      mode: DEFAULT_THEME_MODE,
      preset: DEFAULT_THEME_PRESET,
      systemDark: false,
    }),
    writeMode: () => Effect.void,
    writePreset: () => Effect.void,
    changes: Stream.empty,
  });

  static readonly layerBrowser: Layer.Layer<ThemeStorage> = Layer.succeed(ThemeStorage, {
    read: Effect.sync(readBrowserSnapshot),
    writeMode: (mode) =>
      Effect.sync(() => {
        try {
          window.localStorage.setItem(THEME_MODE_KEY, mode);
        } catch {
          // Ignore storage quota/security errors.
        }
      }),
    writePreset: (preset) =>
      Effect.sync(() => {
        try {
          window.localStorage.setItem(THEME_PRESET_KEY, preset);
        } catch {
          // Ignore storage quota/security errors.
        }
      }),
    changes: Stream.callback<ThemeSnapshot>((queue) =>
      Effect.acquireRelease(
        Effect.sync(() => {
          if (typeof window === "undefined") {
            return () => {};
          }
          const handler = (event: StorageEvent) => {
            if (
              event.key === null ||
              event.key === THEME_MODE_KEY ||
              event.key === THEME_PRESET_KEY
            ) {
              Queue.offerUnsafe(queue, readBrowserSnapshot());
            }
          };
          window.addEventListener("storage", handler);
          return () => {
            window.removeEventListener("storage", handler);
          };
        }),
        (cleanup) => Effect.sync(cleanup),
      ),
    ),
  });

  static readonly makeMemory = (
    options?: ThemeStorageMemoryOptions,
  ): Effect.Effect<ThemeStorageMemoryHandle> =>
    Effect.gen(function* () {
      const stateRef = yield* Ref.make<ThemeSnapshot>({
        mode: options?.mode ?? DEFAULT_THEME_MODE,
        preset: options?.preset ?? DEFAULT_THEME_PRESET,
        systemDark: options?.systemDark ?? false,
      });
      const pubsub = yield* PubSub.unbounded<ThemeSnapshot>();

      const service: ThemeStorageShape = {
        read: Ref.get(stateRef),
        writeMode: (mode) => Ref.update(stateRef, (current) => ({ ...current, mode })),
        writePreset: (preset) => Ref.update(stateRef, (current) => ({ ...current, preset })),
        changes: Stream.fromPubSub(pubsub),
      };

      const simulateExternalChange = (patch: Partial<ThemeSnapshot>) =>
        Ref.updateAndGet(stateRef, (current) => ({
          mode: patch.mode ?? current.mode,
          preset: patch.preset ?? current.preset,
          systemDark: patch.systemDark ?? current.systemDark,
        })).pipe(
          Effect.flatMap((next) => PubSub.publish(pubsub, next)),
          Effect.asVoid,
        );

      return { service, simulateExternalChange };
    });

  static readonly layerMemory = (options?: ThemeStorageMemoryOptions): Layer.Layer<ThemeStorage> =>
    Layer.effect(
      ThemeStorage,
      ThemeStorage.makeMemory(options).pipe(Effect.map((handle) => handle.service)),
    );
}

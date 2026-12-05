import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import {
  DEFAULT_THEME_MODE,
  DEFAULT_THEME_PRESET,
  resolveThemeMode,
  THEME_PRESETS,
  ThemeStorage,
} from "#shared/lib/theme";

describe("shared/lib/theme", () => {
  it("resolves theme mode against system preference", () => {
    expect(resolveThemeMode("light", true)).toBe("light");
    expect(resolveThemeMode("dark", false)).toBe("dark");
    expect(resolveThemeMode("system", true)).toBe("dark");
    expect(resolveThemeMode("system", false)).toBe("light");
  });

  it("defines all three theme presets", () => {
    expect(THEME_PRESETS.map((p) => p.id)).toEqual([
      "warm-tactile",
      "editorial-slate",
      "neo-brutalist",
    ]);
  });

  it.effect("persists mode and preset through in-memory ThemeStorage", () =>
    Effect.gen(function* () {
      const storage = yield* ThemeStorage;
      const initial = yield* storage.read;
      expect(initial).toEqual({
        mode: DEFAULT_THEME_MODE,
        preset: DEFAULT_THEME_PRESET,
        systemDark: false,
      });

      yield* storage.writeMode("dark");
      yield* storage.writePreset("editorial-slate");
      const updated = yield* storage.read;
      expect(updated).toEqual({
        mode: "dark",
        preset: "editorial-slate",
        systemDark: false,
      });
    }).pipe(Effect.provide(ThemeStorage.layerMemory())),
  );
});

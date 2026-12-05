import * as Command from "@effect/ui/Command";
import * as Html from "@effect/ui/html/Html";
import * as HtmlHead from "@effect/ui/html/HtmlHead";
import * as HtmlSubscription from "@effect/ui/html/HtmlSubscription";
import * as Subscription from "@effect/ui/Subscription";
import * as UiSchema from "@effect/ui/UiSchema";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import {
  DEFAULT_THEME_MODE,
  DEFAULT_THEME_PRESET,
  ResolvedThemeMode,
  resolveThemeMode,
  ThemeMode,
  ThemePreset,
  ThemeSnapshot,
  ThemeStorage,
} from "#shared/lib/theme";

export const ThemeSharedState = Schema.Struct({
  mode: ThemeMode,
  preset: ThemePreset,
  resolved: ResolvedThemeMode,
  synced: Schema.Boolean,
});
export type ThemeSharedState = typeof ThemeSharedState.Type;

export const ThemeProviderModel = Schema.Struct({
  mode: ThemeMode,
  preset: ThemePreset,
  systemDark: Schema.Boolean,
  synced: Schema.Boolean,
});
export type ThemeProviderModel = typeof ThemeProviderModel.Type;

export const ThemeProviderMessage = UiSchema.TaggedEnum({
  CompletedReadThemeStorage: { snapshot: ThemeSnapshot },
  ChangedSystemDark: { dark: Schema.Boolean },
  ChangedStorageSnapshot: { snapshot: ThemeSnapshot },
  RequestedSetMode: { mode: ThemeMode },
  RequestedSetPreset: { preset: ThemePreset },
});
export type ThemeProviderMessage = typeof ThemeProviderMessage.Type;

class ReadThemeStorage extends Command.Service<ReadThemeStorage>()(
  "shared/theme/ReadThemeStorage",
  {
    success: ThemeProviderMessage,
  },
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const storage = yield* ThemeStorage;
      return () =>
        storage.read.pipe(
          Effect.map((snapshot) => ThemeProviderMessage.CompletedReadThemeStorage({ snapshot })),
        );
    }),
  );
}

class WriteThemeMode extends Command.Service<WriteThemeMode>()("shared/theme/WriteThemeMode", {
  args: { mode: ThemeMode },
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const storage = yield* ThemeStorage;
      return ({ mode }) => storage.writeMode(mode);
    }),
  );
}

class WriteThemePreset extends Command.Service<WriteThemePreset>()(
  "shared/theme/WriteThemePreset",
  {
    args: { preset: ThemePreset },
  },
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const storage = yield* ThemeStorage;
      return ({ preset }) => storage.writePreset(preset);
    }),
  );
}

/**
 * Provides the Command Services required by `ThemeProvider` from `ThemeStorage`.
 */
export const ThemeProviderLayer = Layer.mergeAll(
  ReadThemeStorage.layer,
  WriteThemeMode.layer,
  WriteThemePreset.layer,
);

const themeStorageChangesSubscription = Subscription.make(
  "shared/theme/storage-changes",
  Stream.unwrap(
    ThemeStorage.use((storage) =>
      Effect.succeed(
        Stream.map(storage.changes, (snapshot) =>
          ThemeProviderMessage.ChangedStorageSnapshot({ snapshot }),
        ),
      ),
    ),
  ),
);

export const ThemeProvider = Html.component({
  name: "ThemeProvider",
  model: ThemeProviderModel,
  message: ThemeProviderMessage,
  restore: false,
  shares: {
    value: ({ model }): ThemeSharedState => ({
      mode: model.mode,
      preset: model.preset,
      resolved: resolveThemeMode(model.mode, model.systemDark),
      synced: model.synced,
    }),
    schema: ThemeSharedState,
    receives: ["RequestedSetMode", "RequestedSetPreset"],
  },
}).make({
  init: ($) =>
    $.set({
      mode: DEFAULT_THEME_MODE,
      preset: DEFAULT_THEME_PRESET,
      systemDark: false,
      synced: false,
    }).run(ReadThemeStorage.make()),
  update: {
    CompletedReadThemeStorage: ($, { snapshot }) =>
      $.set({
        mode: snapshot.mode,
        preset: snapshot.preset,
        systemDark: snapshot.systemDark,
        synced: true,
      }),
    ChangedSystemDark: ($, { dark }) => $.evolve({ systemDark: dark }),
    ChangedStorageSnapshot: ($, { snapshot }) =>
      $.evolve({
        mode: snapshot.mode,
        preset: snapshot.preset,
        synced: true,
      }),
    RequestedSetMode: ($, { mode }) =>
      $.evolve({ mode, synced: true }).run(WriteThemeMode.make({ mode })),
    RequestedSetPreset: ($, { preset }) =>
      $.evolve({ preset, synced: true }).run(WriteThemePreset.make({ preset })),
  },
  subscriptions: ({ model }) =>
    model.synced
      ? [
          HtmlSubscription.onMediaQuery("(prefers-color-scheme: dark)", (dark) =>
            ThemeProviderMessage.ChangedSystemDark({ dark }),
          ),
          themeStorageChangesSubscription,
        ]
      : [],
  head: ({ model }) => {
    const base: Array<HtmlHead.Entry> = [
      HtmlHead.meta({ name: "color-scheme", content: "light dark" }),
    ];
    if (!model.synced) {
      return base;
    }
    const resolved = resolveThemeMode(model.mode, model.systemDark);
    base.push(HtmlHead.htmlData("data-theme", model.preset));
    if (resolved === "dark") {
      base.push(HtmlHead.htmlClass("dark"));
    }
    return base;
  },
});

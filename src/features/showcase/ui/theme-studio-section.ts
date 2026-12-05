import * as Html from "@effect/ui/html/Html";
import * as UiSchema from "@effect/ui/UiSchema";
import * as Schema from "effect/Schema";
import { Check, Monitor, Moon, Palette, Sparkles, Sun } from "lucide";
import { cn } from "#shared/lib/cn";
import { THEME_PRESETS, ThemeMode, ThemePreset } from "#shared/lib/theme";
import { Badge } from "#shared/ui/badge";
import { Button } from "#shared/ui/button";
import { cardClass } from "#shared/ui/card";
import { Icon } from "#shared/ui/icon";
import { ThemeProvider, ThemeProviderMessage } from "#shared/ui/theme-provider";

const ThemeStudioMessage = UiSchema.TaggedEnum({
  SelectedPreset: { preset: ThemePreset },
  SelectedMode: { mode: ThemeMode },
});

const MODE_CONTROLS: ReadonlyArray<{
  readonly id: ThemeMode;
  readonly label: string;
}> = [
  { id: "light", label: "Light" },
  { id: "dark", label: "Dark" },
  { id: "system", label: "System" },
];

/**
 * Section 1: Live Theme Studio (`ADR-0008`).
 * Dispatches `$.send(ThemeProvider, ...)` directly without any inline CSS variable overrides.
 */
export const ThemeStudioSection = Html.component({
  name: "ThemeStudioSection",
  model: Schema.Null,
  message: ThemeStudioMessage,
  reads: { provider: ThemeProvider },
}).make({
  init: () => null,
  update: {
    SelectedPreset: ($, { preset }) =>
      $.set($.model).send(ThemeProvider, ThemeProviderMessage.RequestedSetPreset({ preset })),
    SelectedMode: ($, { mode }) =>
      $.set($.model).send(ThemeProvider, ThemeProviderMessage.RequestedSetMode({ mode })),
  },
  view: (h) => {
    const theme = h.reads.provider;

    return h.section
      .attr("aria-labelledby", "showcase-theme-studio-heading")
      .attr("data-testid", "showcase-theme-studio")
      .class(cardClass("rounded-3xl p-6 lg:p-8 space-y-6"))
      .children(
        h.div.class("flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between").children(
          h.div
            .class("space-y-2 max-w-2xl")
            .children(
              h.h1
                .attr("id", "showcase-theme-studio-heading")
                .class("text-headline-xl font-display text-foreground text-balance")
                .children("Design System & Component Showcase"),
              h.p
                .class("text-body-md text-on-surface-variant text-pretty")
                .children(
                  "Switch OKLCH Theme Presets and color modes live through ThemeProvider. Every card, button, chart, and top-layer overlay below derives from theme.css with zero hardcoded styles.",
                ),
            ),
          h.div.class("flex flex-wrap items-center gap-2").children(
            Badge(h, { variant: "secondary", className: "gap-1.5" })
              .attr("data-testid", "active-preset-badge")
              .children(Icon(h, Palette, { className: "size-3.5" }), `Preset: ${theme.preset}`),
            Badge(h, { variant: "info", className: "gap-1.5" })
              .attr("data-testid", "active-mode-badge")
              .children(
                Icon(h, Sun, { className: "size-3.5 dark:hidden" }),
                Icon(h, Moon, { className: "hidden size-3.5 dark:block" }),
                `Mode: ${theme.mode} (${theme.resolved})`,
              ),
          ),
        ),
        h.div.class("grid gap-5 lg:grid-cols-[2fr_1fr]").children(
          h.div.class("space-y-3").children(
            h.p.class("text-label-sm uppercase text-on-surface-variant").children("Theme Presets"),
            h.div
              .attr("role", "group")
              .attr("aria-label", "Theme preset selection")
              .class("grid gap-3 sm:grid-cols-3")
              .children(
                ...THEME_PRESETS.map((preset) => {
                  const active = theme.preset === preset.id;
                  return h.button
                    .key(preset.id)
                    .attr("type", "button")
                    .attr("aria-pressed", active ? "true" : "false")
                    .attr("data-active", active ? "" : undefined)
                    .on("click", ThemeStudioMessage.SelectedPreset({ preset: preset.id }))
                    .class(
                      cn(
                        "flex flex-col items-start gap-2 rounded-2xl border p-4 text-left cursor-pointer select-none",
                        "transition-[border-color,background-color,box-shadow,transform] duration-150 motion-reduce:transition-none",
                        "focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/35 interactive-tactile",
                        active
                          ? "border-primary bg-primary-fixed/45 text-foreground"
                          : "border-outline-variant/50 bg-surface-container-low text-foreground hover:bg-surface-container",
                      ),
                    )
                    .children(
                      h.div.class("flex w-full items-center justify-between gap-2").children(
                        h.span
                          .class("text-sm font-bold font-display text-foreground")
                          .children(preset.label),
                        h.span
                          .attr("aria-hidden", "true")
                          .class(
                            cn(
                              "inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground transition-opacity duration-150 motion-reduce:transition-none",
                              active ? "opacity-100" : "opacity-0",
                            ),
                          )
                          .children(Icon(h, Check, { className: "size-3" })),
                      ),
                      h.p
                        .class("text-xs text-on-surface-variant leading-relaxed text-pretty")
                        .children(preset.description),
                      h.span
                        .attr("translate", "no")
                        .class(
                          "mt-auto inline-flex rounded-md bg-surface-container-lowest/90 px-2 py-0.5 font-mono text-label-md text-on-surface-variant border border-outline-variant/40",
                        )
                        .children(preset.id),
                    );
                }),
              ),
          ),
          h.div
            .class(
              "flex flex-col justify-between gap-4 rounded-2xl border border-outline-variant/40 bg-surface-container-low p-5",
            )
            .children(
              h.div.class("space-y-3").children(
                h.p.class("text-label-sm uppercase text-on-surface-variant").children("Color Mode"),
                h.div
                  .attr("role", "group")
                  .attr("aria-label", "Color mode selection")
                  .class("grid grid-cols-3 gap-2")
                  .children(
                    ...MODE_CONTROLS.map((modeOption) => {
                      const active = theme.mode === modeOption.id;
                      const ModeIcon =
                        modeOption.id === "light" ? Sun : modeOption.id === "dark" ? Moon : Monitor;
                      return Button(h, {
                        variant: active ? "default" : "outline",
                        size: "sm",
                        onPress: ThemeStudioMessage.SelectedMode({ mode: modeOption.id }),
                        className: "w-full",
                      })
                        .key(modeOption.id)
                        .attr("aria-pressed", active ? "true" : "false")
                        .children(Icon(h, ModeIcon, { className: "size-3.5" }), modeOption.label);
                    }),
                  ),
              ),
              h.div
                .class(
                  "flex items-center gap-2.5 rounded-xl border border-outline-variant/40 bg-surface-container-lowest px-3.5 py-2.5 text-xs text-on-surface-variant",
                )
                .children(
                  Icon(h, Sparkles, { className: "size-4 shrink-0 text-primary" }),
                  h.span.children(
                    "Persists via ThemeStorage and hydrates with zero FOUC through ThemeProvider.",
                  ),
                ),
            ),
        ),
      );
  },
});

import * as Head from "@effect/ui/Head";
import * as Html from "@effect/ui/html/Html";
import * as Schema from "effect/Schema";
import { ActionsTactileSection } from "#features/showcase/ui/actions-tactile-section";
import { AdvancedWidgetsSection } from "#features/showcase/ui/advanced-widgets-section";
import { DataChartSection } from "#features/showcase/ui/data-chart-section";
import { FormsValidationSection } from "#features/showcase/ui/forms-validation-section";
import { OverlaysCommandSection } from "#features/showcase/ui/overlays-command-section";
import { PaletteTypographySection } from "#features/showcase/ui/palette-typography-section";
import { ThemeStudioSection } from "#features/showcase/ui/theme-studio-section";

/**
 * Lazy-loaded modular `/showcase` page (`ADR-0008`).
 * Composes 7 focused, controlled TEA section components that collectively
 * exercise 100% of the 42-module `src/shared/ui/` catalog.
 */
export const ShowcasePage = Html.component({
  name: "ShowcasePage",
  model: Schema.Null,
  message: Schema.Never,
}).make({
  init: () => null,
  update: ($) => $.model,
  head: () => [Head.title("Design System Showcase")],
  view: (h) =>
    h.div
      .attr("data-testid", "showcase-page")
      .class("space-y-6")
      .children(
        ThemeStudioSection(h, { key: "theme-studio" }),
        PaletteTypographySection(h, { key: "palette-typography" }),
        ActionsTactileSection(h, { key: "actions-tactile" }),
        FormsValidationSection(h, { key: "forms-validation" }),
        OverlaysCommandSection(h, { key: "overlays-command" }),
        DataChartSection(h, { key: "data-chart" }),
        AdvancedWidgetsSection(h, { key: "advanced-widgets" }),
      ),
});

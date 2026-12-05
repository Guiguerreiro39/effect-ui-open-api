import * as Html from "@effect/ui/html/Html";
import * as Schema from "effect/Schema";
import { AlertTriangle, CheckCircle2, Info, OctagonAlert } from "lucide";
import {
  BRAND_SWATCHES,
  CHART_SWATCHES,
  STATUS_SWATCHES,
  SURFACE_SWATCHES,
  TYPOGRAPHY_SPECIMENS,
} from "#features/showcase/model/showcase-data";
import { cn } from "#shared/lib/cn";
import { Badge } from "#shared/ui/badge";
import { cardClass } from "#shared/ui/card";
import { Icon } from "#shared/ui/icon";

const STATUS_ICON_MAP = {
  success: CheckCircle2,
  info: Info,
  warning: AlertTriangle,
  destructive: OctagonAlert,
} as const;

/**
 * Section 2: Palette & Typography Swatches (`DESIGN.md`).
 * Pure semantic token specimens across surface tiers, brand accents, status containers,
 * chart palette, and semantic typography utilities.
 */
export const PaletteTypographySection = Html.component({
  name: "PaletteTypographySection",
  model: Schema.Null,
  message: Schema.Never,
}).make({
  init: () => null,
  update: ($) => $.model,
  view: (h) =>
    h.section
      .attr("aria-labelledby", "showcase-palette-heading")
      .class("grid gap-6 lg:grid-cols-2")
      .children(
        h.div.class(cardClass("rounded-3xl p-6 space-y-5")).children(
          h.div
            .class("space-y-1")
            .children(
              h.h2
                .attr("id", "showcase-palette-heading")
                .class("text-headline-md font-display text-foreground text-balance")
                .children("OKLCH Palette & Surface Tiers"),
              h.p
                .class("text-body-sm text-on-surface-variant text-pretty")
                .children(
                  "Six container elevations, brand pairs, accessible status containers, and chart series tokens.",
                ),
            ),
          h.div.class("space-y-2.5").children(
            h.h3
              .class("text-label-sm uppercase text-on-surface-variant")
              .children("Surface Hierarchy"),
            h.div.class("grid grid-cols-2 gap-2.5 sm:grid-cols-3").children(
              ...SURFACE_SWATCHES.map((swatch) =>
                h.div
                  .key(swatch.token)
                  .class(
                    cn(
                      "flex flex-col justify-between gap-2 rounded-2xl border p-3 min-h-20",
                      swatch.bgClass,
                      swatch.textClass,
                      swatch.borderClass ?? "border-outline-variant/40",
                    ),
                  )
                  .children(
                    h.span.class("text-xs font-bold").children(swatch.label),
                    h.code
                      .attr("translate", "no")
                      .class("font-mono text-label-md opacity-80 truncate")
                      .children(swatch.token),
                  ),
              ),
            ),
          ),
          h.div.class("space-y-2.5").children(
            h.h3
              .class("text-label-sm uppercase text-on-surface-variant")
              .children("Brand & Accent Pairs"),
            h.div.class("grid grid-cols-2 gap-2.5 sm:grid-cols-3").children(
              ...BRAND_SWATCHES.map((swatch) =>
                h.div
                  .key(swatch.token)
                  .class(
                    cn(
                      "flex flex-col justify-between gap-2 rounded-2xl p-3 min-h-20 shadow-xs",
                      swatch.bgClass,
                      swatch.textClass,
                    ),
                  )
                  .children(
                    h.span.class("text-xs font-bold").children(swatch.label),
                    h.code
                      .attr("translate", "no")
                      .class("font-mono text-label-md opacity-90 truncate")
                      .children(swatch.token),
                  ),
              ),
            ),
          ),
          h.div.class("space-y-2.5").children(
            h.h3
              .class("text-label-sm uppercase text-on-surface-variant")
              .children("Status Containers & Chart Palette"),
            h.div.class("grid grid-cols-2 gap-2.5").children(
              ...STATUS_SWATCHES.map((swatch) =>
                h.div
                  .key(swatch.kind)
                  .class(
                    cn(
                      "flex items-center justify-between gap-2 rounded-xl border px-3 py-2.5",
                      swatch.containerClass,
                    ),
                  )
                  .children(
                    h.span
                      .class("inline-flex items-center gap-2 text-xs font-bold")
                      .children(
                        Icon(h, STATUS_ICON_MAP[swatch.kind], { className: "size-4" }),
                        swatch.label,
                      ),
                    h.span
                      .class(cn("size-3 rounded-full shrink-0", swatch.solidClass))
                      .attr("aria-hidden", "true"),
                  ),
              ),
            ),
            h.div.class("flex flex-wrap items-center gap-2 pt-1").children(
              ...CHART_SWATCHES.map((swatch) =>
                h.span
                  .key(swatch.token)
                  .class(
                    "inline-flex items-center gap-2 rounded-xl border border-outline-variant/40 bg-surface-container-low px-2.5 py-1.5 text-xs font-medium text-foreground",
                  )
                  .children(
                    h.span
                      .class(cn("size-3 rounded-full", swatch.bgClass))
                      .attr("aria-hidden", "true"),
                    swatch.label,
                  ),
              ),
            ),
          ),
        ),
        h.div.class(cardClass("rounded-3xl p-6 space-y-5")).children(
          h.div
            .class("flex flex-wrap items-start justify-between gap-3")
            .children(
              h.div
                .class("space-y-1")
                .children(
                  h.h2
                    .class("text-headline-md font-display text-foreground text-balance")
                    .children("Typography Scale"),
                  h.p
                    .class("text-body-sm text-on-surface-variant text-pretty")
                    .children(
                      "Display and body fonts swap automatically with the active Theme Preset while JetBrains Mono aligns code and tabular metrics.",
                    ),
                ),
              Badge(h, { variant: "outline" }).children("Quicksand · Jakarta · Mono"),
            ),
          h.div
            .class(
              "divide-y divide-outline-variant/35 rounded-2xl border border-outline-variant/40 bg-surface-container-low",
            )
            .children(
              ...TYPOGRAPHY_SPECIMENS.map((specimen) =>
                h.div
                  .key(specimen.utility)
                  .class("flex flex-col gap-1.5 px-4 py-3.5")
                  .children(
                    h.div
                      .class("flex items-center justify-between gap-2")
                      .children(
                        h.code
                          .attr("translate", "no")
                          .class("font-mono text-label-md text-primary")
                          .children(specimen.utility),
                        h.span
                          .class("font-mono text-label-md tabular-nums text-on-surface-variant")
                          .children(specimen.meta),
                      ),
                    h.p.class(cn(specimen.className, "truncate")).children(specimen.sample),
                  ),
              ),
            ),
        ),
      ),
});

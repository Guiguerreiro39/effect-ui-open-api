import * as Html from "@effect/ui/html/Html";
import * as UiSchema from "@effect/ui/UiSchema";
import * as Schema from "effect/Schema";
import { BarChart3 } from "lucide";
import {
  CHART_METRIC_META,
  ChartMetricSchema,
  chartValueFor,
  SHOWCASE_CHART_DATA,
} from "#features/showcase/model/showcase-data";
import { cn } from "#shared/lib/cn";
import { Badge } from "#shared/ui/badge";
import { Button } from "#shared/ui/button";
import { cardClass } from "#shared/ui/card";
import { Icon } from "#shared/ui/icon";
import {
  tableBodyClass,
  tableCellClass,
  tableClass,
  tableContainerClass,
  tableHeadClass,
  tableHeaderClass,
  tableRowClass,
} from "#shared/ui/table";

const DataChartMessage = UiSchema.TaggedEnum({
  SelectedMetric: { metric: ChartMetricSchema },
  SelectedRouteId: { id: Schema.String },
});

const METRIC_OPTIONS = ["throughput", "latency", "hydration"] as const;

const CHART_VIEWBOX_WIDTH = 520;
const CHART_VIEWBOX_HEIGHT = 210;
const CHART_PLOT_TOP = 18;
const CHART_PLOT_BOTTOM = 176;
const CHART_PLOT_HEIGHT = CHART_PLOT_BOTTOM - CHART_PLOT_TOP;
const CHART_LEFT = 36;
const BAR_SLOT_WIDTH = 92;
const BAR_WIDTH = 54;

/**
 * Section 6: Data Table & SSR-Native Interactive `h.svg` Chart (`ADR-0005`, `ADR-0008`).
 * Styled exclusively via semantic `fill-chart-*` / `stroke-chart-*` Tailwind classes with
 * zero arbitrary color utilities and zero inline color/shadow styles.
 */
export const DataChartSection = Html.component({
  name: "DataChartSection",
  model: Schema.Struct({
    metric: ChartMetricSchema,
    selectedId: Schema.String,
  }),
  message: DataChartMessage,
}).make({
  init: () => ({
    metric: "throughput" as const,
    selectedId: "showcase",
  }),
  update: {
    SelectedMetric: ($, { metric }) => $.evolve({ metric }),
    SelectedRouteId: ($, { id }) => $.evolve({ selectedId: id }),
  },
  view: (h, model) => {
    const metricMeta = CHART_METRIC_META[model.metric];
    const selectedDatum =
      SHOWCASE_CHART_DATA.find((row) => row.id === model.selectedId) ?? SHOWCASE_CHART_DATA[0];
    const selectedValue = chartValueFor(selectedDatum, model.metric);

    const trendPoints = SHOWCASE_CHART_DATA.map((datum, index) => {
      const value = chartValueFor(datum, model.metric);
      const cx = CHART_LEFT + index * BAR_SLOT_WIDTH + BAR_WIDTH / 2;
      const cy = CHART_PLOT_BOTTOM - Math.round((value / 100) * CHART_PLOT_HEIGHT);
      return `${cx},${cy}`;
    }).join(" ");

    return h.section
      .attr("aria-labelledby", "showcase-data-chart-heading")
      .attr("data-testid", "showcase-data-chart-section")
      .class(cardClass("rounded-3xl p-6 space-y-6"))
      .children(
        h.div.class("flex flex-wrap items-start justify-between gap-4").children(
          h.div
            .class("space-y-1 max-w-2xl")
            .children(
              h.h2
                .attr("id", "showcase-data-chart-heading")
                .class("text-headline-md font-display text-foreground text-balance")
                .children("Route Telemetry Table & SSR-Native SVG Chart"),
              h.p
                .class("text-body-sm text-on-surface-variant text-pretty")
                .children(metricMeta.description),
            ),
          h.div
            .attr("role", "group")
            .attr("aria-label", "Chart metric selector")
            .class("flex flex-wrap items-center gap-2")
            .children(
              ...METRIC_OPTIONS.map((metric) =>
                Button(h, {
                  variant: model.metric === metric ? "default" : "outline",
                  size: "sm",
                  onPress: DataChartMessage.SelectedMetric({ metric }),
                })
                  .key(metric)
                  .attr("aria-pressed", model.metric === metric ? "true" : "false")
                  .children(CHART_METRIC_META[metric].label),
              ),
            ),
        ),
        h.div.class("grid gap-6 xl:grid-cols-[1.1fr_1.3fr] items-start").children(
          h.div
            .class(
              "rounded-2xl border border-outline-variant/40 bg-surface-container-low p-5 space-y-4",
            )
            .children(
              h.div
                .class("flex flex-wrap items-center justify-between gap-2")
                .children(
                  h.div
                    .class("flex items-center gap-2")
                    .children(
                      Icon(h, BarChart3, { className: "size-4 text-primary" }),
                      h.span
                        .attr("data-testid", "chart-active-summary")
                        .class("text-sm font-semibold text-foreground tabular-nums")
                        .children(
                          `${selectedDatum.label} (${selectedDatum.route}): ${selectedValue} ${metricMeta.unit}`,
                        ),
                    ),
                  Badge(h, { variant: "outline" }).children("0 KB Chart Deps"),
                ),
              h.svg
                .attrs({
                  viewBox: `0 0 ${CHART_VIEWBOX_WIDTH} ${CHART_VIEWBOX_HEIGHT}`,
                  role: "img",
                  "aria-label": `${metricMeta.label} across application routes`,
                })
                .class("w-full h-auto overflow-visible")
                .children(
                  ...[25, 50, 75, 100].map((tick) => {
                    const y = CHART_PLOT_BOTTOM - Math.round((tick / 100) * CHART_PLOT_HEIGHT);
                    return h.g.key(`grid-${tick}`).children(
                      h.line
                        .attrs({
                          x1: String(CHART_LEFT - 6),
                          x2: String(CHART_VIEWBOX_WIDTH - 12),
                          y1: String(y),
                          y2: String(y),
                          "stroke-dasharray": "4 4",
                        })
                        .class("stroke-outline-variant/50"),
                      h
                        .el("text")
                        .attrs({
                          x: String(CHART_LEFT - 12),
                          y: String(y + 4),
                          "text-anchor": "end",
                          class: "fill-on-surface-variant font-mono text-label-md",
                        })
                        .children(`${tick}`),
                    );
                  }),
                  h.line
                    .attrs({
                      x1: String(CHART_LEFT - 6),
                      x2: String(CHART_VIEWBOX_WIDTH - 12),
                      y1: String(CHART_PLOT_BOTTOM),
                      y2: String(CHART_PLOT_BOTTOM),
                    })
                    .class("stroke-outline-variant"),
                  ...SHOWCASE_CHART_DATA.map((datum, index) => {
                    const value = chartValueFor(datum, model.metric);
                    const barHeight = Math.max(8, Math.round((value / 100) * CHART_PLOT_HEIGHT));
                    const x = CHART_LEFT + index * BAR_SLOT_WIDTH;
                    const y = CHART_PLOT_BOTTOM - barHeight;
                    const isSelected = datum.id === model.selectedId;
                    return h.g
                      .key(datum.id)
                      .class("cursor-pointer")
                      .on("click", DataChartMessage.SelectedRouteId({ id: datum.id }))
                      .children(
                        h.rect
                          .attrs({
                            x: String(x),
                            y: String(y),
                            width: String(BAR_WIDTH),
                            height: String(barHeight),
                            rx: "10",
                            "data-selected": isSelected ? "" : undefined,
                          })
                          .class(
                            cn(
                              datum.fillClass,
                              "transition-[opacity] duration-150 motion-reduce:transition-none",
                              isSelected
                                ? "opacity-100 stroke-foreground stroke-2"
                                : "opacity-75 hover:opacity-95",
                            ),
                          ),
                        h
                          .el("text")
                          .attrs({
                            x: String(x + BAR_WIDTH / 2),
                            y: String(y - 6),
                            "text-anchor": "middle",
                            class: "fill-foreground font-mono text-label-md font-bold",
                          })
                          .children(`${value}`),
                        h
                          .el("text")
                          .attrs({
                            x: String(x + BAR_WIDTH / 2),
                            y: String(CHART_PLOT_BOTTOM + 18),
                            "text-anchor": "middle",
                            class: cn(
                              "text-label-md",
                              isSelected
                                ? "fill-primary font-bold"
                                : "fill-on-surface-variant font-medium",
                            ),
                          })
                          .children(datum.label),
                      );
                  }),
                  h.polyline
                    .attrs({
                      fill: "none",
                      points: trendPoints,
                      "stroke-width": "2.5",
                      "stroke-linecap": "round",
                      "stroke-linejoin": "round",
                    })
                    .class("stroke-chart-1 opacity-80 pointer-events-none"),
                ),
              h.div
                .attr("role", "group")
                .attr("aria-label", "Select chart route bar")
                .class("flex flex-wrap items-center gap-1.5 pt-1")
                .children(
                  ...SHOWCASE_CHART_DATA.map((datum) => {
                    const active = datum.id === model.selectedId;
                    return Button(h, {
                      variant: active ? "secondary" : "ghost",
                      size: "sm",
                      onPress: DataChartMessage.SelectedRouteId({ id: datum.id }),
                    })
                      .key(`btn-${datum.id}`)
                      .attr("aria-pressed", active ? "true" : "false")
                      .children(
                        h.span
                          .class(cn("size-2.5 rounded-full shrink-0", datum.dotBgClass))
                          .attr("aria-hidden", "true"),
                        datum.label,
                      );
                  }),
                ),
            ),
          h.div.class(tableContainerClass("shadow-none")).children(
            h.table.class(tableClass()).children(
              h.thead
                .class(tableHeaderClass())
                .children(
                  h.tr.children(
                    h.th.class(tableHeadClass()).children("Route"),
                    h.th.class(tableHeadClass("text-right")).children("Score"),
                    h.th.class(tableHeadClass("text-right")).children("P95"),
                    h.th.class(tableHeadClass()).children("Bundle"),
                    h.th.class(tableHeadClass()).children("Status"),
                  ),
                ),
              h.tbody.class(tableBodyClass()).children(
                ...SHOWCASE_CHART_DATA.map((row) => {
                  const selected = row.id === model.selectedId;
                  return h.tr
                    .key(row.id)
                    .attr("data-selected", selected ? "" : undefined)
                    .class(
                      tableRowClass(
                        selected ? "bg-primary-fixed/30 hover:bg-primary-fixed/40" : undefined,
                      ),
                    )
                    .children(
                      h.td.class(tableCellClass()).children(
                        h.button
                          .attr("type", "button")
                          .on("click", DataChartMessage.SelectedRouteId({ id: row.id }))
                          .class(
                            "inline-flex items-center gap-2 font-semibold text-foreground cursor-pointer hover:text-primary focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/35 rounded-md",
                          )
                          .children(
                            h.span
                              .class(cn("size-2.5 rounded-full shrink-0", row.dotBgClass))
                              .attr("aria-hidden", "true"),
                            h.span.children(row.label),
                            h.code
                              .attr("translate", "no")
                              .class("font-mono text-xs text-on-surface-variant")
                              .children(row.route),
                          ),
                      ),
                      h.td
                        .class(tableCellClass("text-right font-mono tabular-nums"))
                        .children(`${row.throughput} pts`),
                      h.td
                        .class(tableCellClass("text-right font-mono tabular-nums"))
                        .children(`${row.latency} ms`),
                      h.td
                        .class(tableCellClass("font-mono text-xs text-on-surface-variant"))
                        .children(row.bundleKb),
                      h.td.class(tableCellClass()).children(
                        Badge(h, {
                          variant:
                            row.status === "optimal"
                              ? "success"
                              : row.status === "guarded"
                                ? "info"
                                : "secondary",
                        }).children(row.status),
                      ),
                    );
                }),
              ),
            ),
          ),
        ),
      );
  },
});

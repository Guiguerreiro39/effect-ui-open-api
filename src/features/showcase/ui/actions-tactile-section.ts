import * as Html from "@effect/ui/html/Html";
import * as UiSchema from "@effect/ui/UiSchema";
import * as Schema from "effect/Schema";
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Bold,
  Italic,
  Layers,
  Sparkles,
  Underline,
  Zap,
} from "lucide";
import { Badge } from "#shared/ui/badge";
import { Button } from "#shared/ui/button";
import { ButtonGroup, buttonGroupItemClass } from "#shared/ui/button-group";
import { cardClass } from "#shared/ui/card";
import { Icon } from "#shared/ui/icon";
import { Kbd } from "#shared/ui/kbd";
import { labelClass } from "#shared/ui/label";
import { ProgressBar } from "#shared/ui/progress";
import { Separator } from "#shared/ui/separator";
import {
  Slider,
  sliderControlClass,
  sliderIndicatorClass,
  sliderRootClass,
  sliderThumbClass,
  sliderTrackClass,
  sliderValueClass,
} from "#shared/ui/slider";
import { Spinner } from "#shared/ui/spinner";
import { Toggle } from "#shared/ui/toggle";
import { ToggleGroup, toggleGroupItemClass, toggleGroupRootClass } from "#shared/ui/toggle-group";

const ActionsTactileMessage = UiSchema.TaggedEnum({
  ClickedAction: { action: Schema.String },
  ToggledBold: { pressed: Schema.Boolean },
  ToggledItalic: { pressed: Schema.Boolean },
  ToggledUnderline: { pressed: Schema.Boolean },
  ChangedAlignment: { value: Schema.Array(Schema.String) },
  MovedSlider: { value: Schema.Number },
});

/**
 * Section 3: Tactile Actions, Toggles, Slider, Progress, Badges, Kbd, Spinner & Separator.
 */
export const ActionsTactileSection = Html.component({
  name: "ActionsTactileSection",
  model: Schema.Struct({
    lastAction: Schema.String,
    bold: Schema.Boolean,
    italic: Schema.Boolean,
    underline: Schema.Boolean,
    alignment: Schema.Array(Schema.String),
    progressLevel: Schema.Number,
  }),
  message: ActionsTactileMessage,
}).make({
  init: () => ({
    lastAction: "Ready",
    bold: true,
    italic: false,
    underline: false,
    alignment: ["left"],
    progressLevel: 68,
  }),
  update: {
    ClickedAction: ($, { action }) => $.evolve({ lastAction: action }),
    ToggledBold: ($, { pressed }) => $.evolve({ bold: pressed }),
    ToggledItalic: ($, { pressed }) => $.evolve({ italic: pressed }),
    ToggledUnderline: ($, { pressed }) => $.evolve({ underline: pressed }),
    ChangedAlignment: ($, { value }) =>
      $.evolve({ alignment: value.length > 0 ? value : ["left"] }),
    MovedSlider: ($, { value }) => $.evolve({ progressLevel: value }),
  },
  view: (h, model) =>
    h.section
      .attr("aria-labelledby", "showcase-actions-heading")
      .class(cardClass("rounded-3xl p-6 space-y-6"))
      .children(
        h.div
          .class("flex flex-wrap items-start justify-between gap-4")
          .children(
            h.div
              .class("space-y-1")
              .children(
                h.h2
                  .attr("id", "showcase-actions-heading")
                  .class("text-headline-md font-display text-foreground text-balance")
                  .children("Tactile Actions, Toggles & Progress"),
                h.p
                  .class("text-body-sm text-on-surface-variant text-pretty")
                  .children(
                    "Interactive buttons, grouped toolbars, toggle states, keyboard hints, and a slider driving a live progress bar.",
                  ),
              ),
            h.div
              .class("flex items-center gap-2")
              .children(
                Badge(h, { variant: "secondary" })
                  .attr("data-testid", "tactile-last-action")
                  .children(`Last action: ${model.lastAction}`),
                Kbd(h, {}).children("⌘"),
                Kbd(h, {}).children("K"),
              ),
          ),
        h.div.class("grid gap-6 lg:grid-cols-2").children(
          h.div
            .class(
              "space-y-4 rounded-2xl border border-outline-variant/40 bg-surface-container-low p-5",
            )
            .children(
              h.p
                .class("text-label-sm uppercase text-on-surface-variant")
                .children("Button Variants & ButtonGroup"),
              h.div.class("flex flex-wrap items-center gap-2.5").children(
                Button(h, {
                  variant: "default",
                  onPress: ActionsTactileMessage.ClickedAction({ action: "Primary CTA" }),
                }).children(Icon(h, Sparkles, { className: "size-4" }), "Primary"),
                Button(h, {
                  variant: "secondary",
                  onPress: ActionsTactileMessage.ClickedAction({ action: "Secondary" }),
                }).children("Secondary"),
                Button(h, {
                  variant: "outline",
                  onPress: ActionsTactileMessage.ClickedAction({ action: "Outline" }),
                }).children("Outline"),
                Button(h, {
                  variant: "ghost",
                  onPress: ActionsTactileMessage.ClickedAction({ action: "Ghost" }),
                }).children("Ghost"),
                Button(h, {
                  variant: "destructive",
                  onPress: ActionsTactileMessage.ClickedAction({ action: "Destructive" }),
                }).children("Destructive"),
                Button(h, {
                  variant: "outline",
                  props: { disabled: true, focusableWhenDisabled: true },
                }).children(Spinner(h, { className: "size-4" }), "Syncing…"),
              ),
              Separator(h, { decorative: true }),
              h.div.class("flex flex-wrap items-center justify-between gap-3").children(
                ButtonGroup(h, {
                  orientation: "horizontal",
                  ariaLabel: "Build target actions",
                }).children(
                  Button(h, {
                    variant: "outline",
                    size: "sm",
                    className: buttonGroupItemClass("horizontal"),
                    onPress: ActionsTactileMessage.ClickedAction({ action: "Client Build" }),
                  }).children("Client"),
                  Button(h, {
                    variant: "outline",
                    size: "sm",
                    className: buttonGroupItemClass("horizontal"),
                    onPress: ActionsTactileMessage.ClickedAction({ action: "SSR Build" }),
                  }).children("SSR"),
                  Button(h, {
                    variant: "outline",
                    size: "sm",
                    className: buttonGroupItemClass("horizontal"),
                    onPress: ActionsTactileMessage.ClickedAction({ action: "Verify" }),
                  }).children("Verify"),
                ),
                h.div
                  .class("flex flex-wrap items-center gap-1.5")
                  .children(
                    Badge(h, { variant: "default" }).children("v4.2"),
                    Badge(h, { variant: "success" }).children("Zero React"),
                    Badge(h, { variant: "warning" }).children("Beta"),
                    Badge(h, { variant: "destructive" }).children("Fail-Closed"),
                  ),
              ),
            ),
          h.div
            .class(
              "space-y-4 rounded-2xl border border-outline-variant/40 bg-surface-container-low p-5",
            )
            .children(
              h.div.class("flex flex-wrap items-center justify-between gap-3").children(
                h.div.class("flex items-center gap-2").children(
                  Toggle(h, {
                    props: { pressed: model.bold },
                    onToggle: ({ pressed }) => ActionsTactileMessage.ToggledBold({ pressed }),
                    size: "sm",
                  })
                    .attr("aria-label", "Toggle bold")
                    .children(Icon(h, Bold, { className: "size-3.5" }), "Bold"),
                  Toggle(h, {
                    props: { pressed: model.italic },
                    onToggle: ({ pressed }) => ActionsTactileMessage.ToggledItalic({ pressed }),
                    size: "sm",
                  })
                    .attr("aria-label", "Toggle italic")
                    .children(Icon(h, Italic, { className: "size-3.5" }), "Italic"),
                  Toggle(h, {
                    props: { pressed: model.underline },
                    onToggle: ({ pressed }) => ActionsTactileMessage.ToggledUnderline({ pressed }),
                    size: "sm",
                  })
                    .attr("aria-label", "Toggle underline")
                    .children(Icon(h, Underline, { className: "size-3.5" })),
                ),
                Separator(h, { props: { orientation: "vertical" }, decorative: true }),
                ToggleGroup(h, {
                  props: {
                    value: model.alignment,
                    items: [{ value: "left" }, { value: "center" }, { value: "right" }],
                  },
                  onEmit: {
                    Toggled: ({ value }) => ActionsTactileMessage.ChangedAlignment({ value }),
                  },
                  view: (group) =>
                    group
                      .root(
                        h.div.class(toggleGroupRootClass()).attr("aria-label", "Canvas alignment"),
                      )
                      .children(
                        group
                          .item({
                            element: h.button
                              .key("left")
                              .class(toggleGroupItemClass())
                              .attr("aria-label", "Align left"),
                            value: "left",
                          })
                          .children(Icon(h, AlignLeft, { className: "size-3.5" })),
                        group
                          .item({
                            element: h.button
                              .key("center")
                              .class(toggleGroupItemClass())
                              .attr("aria-label", "Align center"),
                            value: "center",
                          })
                          .children(Icon(h, AlignCenter, { className: "size-3.5" })),
                        group
                          .item({
                            element: h.button
                              .key("right")
                              .class(toggleGroupItemClass())
                              .attr("aria-label", "Align right"),
                            value: "right",
                          })
                          .children(Icon(h, AlignRight, { className: "size-3.5" })),
                      ),
                }),
              ),
              Separator(h, { decorative: true }),
              h.div.class("space-y-3").children(
                h.div
                  .class("flex items-center justify-between gap-2")
                  .children(
                    h.span
                      .class(labelClass("inline-flex items-center gap-1.5"))
                      .children(
                        Icon(h, Zap, { className: "size-3.5 text-primary" }),
                        "Worker Pool Allocation",
                      ),
                    h.span
                      .attr("data-testid", "slider-readout")
                      .class(sliderValueClass())
                      .children(`${model.progressLevel}%`),
                  ),
                Slider(h, {
                  props: {
                    value: model.progressLevel,
                    min: 0,
                    max: 100,
                    step: 2,
                  },
                  onEmit: {
                    Moved: ({ value }) =>
                      typeof value === "number"
                        ? ActionsTactileMessage.MovedSlider({ value })
                        : undefined,
                    Committed: () => undefined,
                  },
                  view: (slider) =>
                    slider.root(h.div.class(sliderRootClass())).children(
                      slider.control(h.div.class(sliderControlClass())).children(
                        slider.track(h.div.class(sliderTrackClass())).children(
                          slider.indicator(h.div.class(sliderIndicatorClass())),
                          slider.thumb({
                            element: h.div.class(sliderThumbClass()),
                            input: h.input.attr("aria-label", "Worker pool allocation"),
                          }),
                        ),
                      ),
                    ),
                }),
                ProgressBar(h, {
                  key: "worker-pool-progress",
                  value: model.progressLevel,
                  label: "Runtime capacity",
                  tone: model.progressLevel >= 85 ? "success" : "default",
                }),
                h.div
                  .class("flex items-center gap-2 text-xs text-on-surface-variant")
                  .children(
                    Icon(h, Layers, { className: "size-3.5 shrink-0" }),
                    h.span.children(
                      `Active styles: ${[model.bold && "Bold", model.italic && "Italic", model.underline && "Underline"].filter(Boolean).join(", ") || "Plain"} · Align ${model.alignment[0] ?? "left"}`,
                    ),
                  ),
              ),
            ),
        ),
      ),
});

import * as Html from "@effect/ui/html/Html";
import * as HtmlLocator from "@effect/ui/html/testing/HtmlLocator";
import * as HtmlPlay from "@effect/ui/html/testing/HtmlPlay";
import * as HtmlScene from "@effect/ui/html/testing/HtmlScene";
import * as TestGlobalEvents from "@effect/ui/html/testing/TestGlobalEvents";
import * as Locator from "@effect/ui/testing/Locator";
import * as TestHost from "@effect/ui/testing/TestHost";
import * as UiSchema from "@effect/ui/UiSchema";
import { describe, expect, it } from "@effect/vitest";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Redacted from "effect/Redacted";
import * as Schema from "effect/Schema";
import {
  Accordion,
  AccordionItem,
  accordionHeaderClass,
  accordionItemClass,
  accordionPanelClass,
  accordionRootClass,
  accordionTriggerClass,
} from "#shared/ui/accordion";
import { Button } from "#shared/ui/button";
import { ButtonGroup, buttonGroupItemClass } from "#shared/ui/button-group";
import {
  CommandCombobox,
  commandBackdropClass,
  commandDialogClass,
  commandEmptyClass,
  commandGroupLabelClass,
  commandInputClass,
  commandInputWrapperClass,
  commandItemClass,
  commandListClass,
  commandPortalClass,
  commandShortcutSubscription,
  commandViewportClass,
} from "#shared/ui/command";
import {
  calendarDayClass,
  calendarGridClass,
  calendarHeaderClass,
  calendarNavButtonClass,
  calendarRootClass,
  calendarWeekdayClass,
  DatePicker,
  datePickerInputClass,
  datePickerPopupClass,
  datePickerPositionerClass,
  datePickerTriggerClass,
} from "#shared/ui/date-picker";
import {
  Dialog,
  dialogBackdropClass,
  dialogDescriptionClass,
  dialogFooterClass,
  dialogPopupClass,
  dialogPortalClass,
  dialogTitleClass,
  dialogViewportClass,
} from "#shared/ui/dialog";
import {
  Drawer,
  drawerBackdropClass,
  drawerDescriptionClass,
  drawerHandleClass,
  drawerPopupClass,
  drawerPortalClass,
  drawerTitleClass,
  drawerViewportClass,
} from "#shared/ui/drawer";
import { Kbd } from "#shared/ui/kbd";
import { OTPField, otpFieldRootClass, otpFieldSlotClass } from "#shared/ui/otp-field";
import {
  Popover,
  popoverDescriptionClass,
  popoverPopupClass,
  popoverPortalClass,
  popoverPositionerClass,
  popoverTitleClass,
} from "#shared/ui/popover";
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
import { Toggle } from "#shared/ui/toggle";
import { ToggleGroup, toggleGroupItemClass, toggleGroupRootClass } from "#shared/ui/toggle-group";
import { TestHtmlHostLayer } from "#test/fakes/html-host";

describe("shared/ui primitives (Slice 1A: layout, tactile toggles, slider, accordion)", () => {
  it.effect("renders Separator, Kbd, ButtonGroup, and interactive Toggle via HtmlScene", () =>
    Effect.gen(function* () {
      const Msg = UiSchema.TaggedEnum({
        ToggledBold: { pressed: Schema.Boolean },
        ClickedAction: { action: Schema.String },
      });

      const Harness = Html.component({
        name: "TactilePrimitivesHarness",
        model: Schema.Struct({ bold: Schema.Boolean, lastAction: Schema.String }),
        message: Msg,
      }).make({
        init: () => ({ bold: false, lastAction: "none" }),
        update: {
          ToggledBold: ($, { pressed }) => $.evolve({ bold: pressed }),
          ClickedAction: ($, { action }) => $.evolve({ lastAction: action }),
        },
        view: (h, model) =>
          h.div.children(
            ButtonGroup(h, { orientation: "horizontal", ariaLabel: "Formatting actions" }).children(
              Button(h, {
                variant: "outline",
                size: "sm",
                className: buttonGroupItemClass("horizontal"),
                onPress: Msg.ClickedAction({ action: "copy" }),
              }).children("Copy"),
              Button(h, {
                variant: "outline",
                size: "sm",
                className: buttonGroupItemClass("horizontal"),
                onPress: Msg.ClickedAction({ action: "paste" }),
              }).children("Paste"),
            ),
            Separator(h, { props: { orientation: "vertical" } }),
            Toggle(h, {
              props: { pressed: model.bold },
              onToggle: ({ pressed }) => Msg.ToggledBold({ pressed }),
            })
              .attr("aria-label", "Bold")
              .children("Bold"),
            Kbd(h, {}).children("⌘K"),
            h.p.attr("data-testid", "last-action").children(model.lastAction),
          ),
      });

      const scene = yield* HtmlScene.make(Harness, {});

      scene
        .expect(HtmlLocator.role("group", { name: "Formatting actions" }))
        .toExist()
        .expect(HtmlLocator.role("separator"))
        .toHaveAttribute("aria-orientation", "vertical")
        .expect(Locator.tag("kbd"))
        .toHaveText("⌘K")
        .expect(HtmlLocator.role("button", { name: "Bold" }))
        .toHaveAttribute("aria-pressed", "false")
        .click(HtmlLocator.role("button", { name: "Bold" }))
        .expect(HtmlLocator.role("button", { name: "Bold" }))
        .toHaveAttribute("aria-pressed", "true")
        .click(HtmlLocator.role("button", { name: "Copy" }))
        .expect(Locator.testId("last-action"))
        .toHaveText("copy");
    }).pipe(Effect.scoped),
  );

  it.effect("operates ToggleGroup, Slider, and Accordion end-to-end via HtmlPlay", () =>
    Effect.gen(function* () {
      const Msg = UiSchema.TaggedEnum({
        ChangedAlign: { value: Schema.Array(Schema.String) },
        MovedSlider: { value: Schema.Number },
        ToggledAccordion: { value: Schema.Array(Schema.String) },
      });

      const Harness = Html.component({
        name: "InteractiveControlsHarness",
        model: Schema.Struct({
          align: Schema.Array(Schema.String),
          volume: Schema.Number,
          openItems: Schema.Array(Schema.String),
        }),
        message: Msg,
      }).make({
        init: () => ({ align: ["left"], volume: 35, openItems: ["tokens"] }),
        update: {
          ChangedAlign: ($, { value }) => $.evolve({ align: value }),
          MovedSlider: ($, { value }) => $.evolve({ volume: value }),
          ToggledAccordion: ($, { value }) => $.evolve({ openItems: value }),
        },
        view: (h, model) =>
          h.div.children(
            ToggleGroup(h, {
              props: {
                value: model.align,
                items: [{ value: "left" }, { value: "center" }, { value: "right" }],
              },
              onEmit: {
                Toggled: ({ value }) => Msg.ChangedAlign({ value }),
              },
              view: (group) =>
                group
                  .root(h.div.class(toggleGroupRootClass()).attr("aria-label", "Alignment"))
                  .children(
                    group
                      .item({
                        element: h.button.key("left").class(toggleGroupItemClass()),
                        value: "left",
                      })
                      .children("Left"),
                    group
                      .item({
                        element: h.button.key("center").class(toggleGroupItemClass()),
                        value: "center",
                      })
                      .children("Center"),
                    group
                      .item({
                        element: h.button.key("right").class(toggleGroupItemClass()),
                        value: "right",
                      })
                      .children("Right"),
                  ),
            }),
            Slider(h, {
              props: { value: model.volume, min: 0, max: 100, step: 5 },
              onEmit: {
                Moved: ({ value }) =>
                  typeof value === "number" ? Msg.MovedSlider({ value }) : undefined,
                Committed: () => undefined,
              },
              view: (slider) =>
                slider.root(h.div.class(sliderRootClass())).children(
                  slider.value(h.output.class(sliderValueClass())).children(`${model.volume}%`),
                  slider.control(h.div.class(sliderControlClass())).children(
                    slider.track(h.div.class(sliderTrackClass())).children(
                      slider.indicator(h.div.class(sliderIndicatorClass())),
                      slider.thumb({
                        element: h.div.class(sliderThumbClass()),
                        input: h.input.attr("aria-label", "Density"),
                      }),
                    ),
                  ),
                ),
            }),
            Accordion(h, {
              props: { value: model.openItems },
              onEmit: {
                Toggled: ({ value }) => Msg.ToggledAccordion({ value }),
              },
              view: (accordion) =>
                accordion.root(h.div.class(accordionRootClass())).children(
                  AccordionItem(h, {
                    key: "tokens",
                    props: { value: "tokens" },
                    view: (item) =>
                      item
                        .root(h.div.class(accordionItemClass()))
                        .children(
                          item
                            .header(h.h3.class(accordionHeaderClass()))
                            .children(
                              item
                                .trigger(h.button.class(accordionTriggerClass()))
                                .children("OKLCH Tokens"),
                            ),
                          item
                            .panel(h.div.class(accordionPanelClass()))
                            ?.children("All colors derive from theme.css."),
                        ),
                  }),
                  AccordionItem(h, {
                    key: "hydration",
                    props: { value: "hydration" },
                    view: (item) =>
                      item
                        .root(h.div.class(accordionItemClass()))
                        .children(
                          item
                            .header(h.h3.class(accordionHeaderClass()))
                            .children(
                              item
                                .trigger(h.button.class(accordionTriggerClass()))
                                .children("Zero-FOUC Hydration"),
                            ),
                          item
                            .panel(h.div.class(accordionPanelClass()))
                            ?.children("Two-phase ThemeProvider handoff."),
                        ),
                  }),
                ),
            }),
          ),
      });

      const play = yield* HtmlPlay.make(Harness, {});

      // ToggleGroup switches pressed button
      yield* play
        .expect(HtmlLocator.role("button", { name: "Left" }))
        .toHaveAttribute("aria-pressed", "true");
      yield* play.click(HtmlLocator.role("button", { name: "Center" }));
      yield* play
        .expect(HtmlLocator.role("button", { name: "Center" }))
        .toHaveAttribute("aria-pressed", "true");
      yield* play
        .expect(HtmlLocator.role("button", { name: "Left" }))
        .toHaveAttribute("aria-pressed", "false");

      // Slider updates via keyboard ArrowRight (+5)
      yield* play.expect(Locator.tag("output")).toHaveText("35%");
      yield* play.keydown(HtmlLocator.role("slider", { name: "Density" }), "ArrowRight");
      yield* play.expect(Locator.tag("output")).toHaveText("40%");

      // Accordion toggles panels
      yield* play.expect(Locator.text("All colors derive from theme.css.")).toExist();
      yield* play.click(HtmlLocator.role("button", { name: "Zero-FOUC Hydration" }));
      yield* play.expect(Locator.text("Two-phase ThemeProvider handoff.")).toExist();
    }).pipe(Effect.scoped, Effect.provide(TestHost.layer())),
  );
});

describe("shared/ui primitives (Slice 1B: Dialog, Drawer, Popover, DatePicker, OTPField, Command)", () => {
  it.effect("opens and closes Dialog, Drawer, and Popover via triggers and close actions", () =>
    Effect.gen(function* () {
      const Msg = UiSchema.TaggedEnum({
        SetDialog: { open: Schema.Boolean },
        SetDrawer: { open: Schema.Boolean },
        SetPopover: { open: Schema.Boolean },
      });

      const Harness = Html.component({
        name: "OverlaysHarness",
        model: Schema.Struct({
          dialogOpen: Schema.Boolean,
          drawerOpen: Schema.Boolean,
          popoverOpen: Schema.Boolean,
        }),
        message: Msg,
      }).make({
        init: () => ({ dialogOpen: false, drawerOpen: false, popoverOpen: false }),
        update: {
          SetDialog: ($, { open }) => $.evolve({ dialogOpen: open }),
          SetDrawer: ($, { open }) => $.evolve({ drawerOpen: open }),
          SetPopover: ($, { open }) => $.evolve({ popoverOpen: open }),
        },
        view: (h, model) =>
          h.div.children(
            Dialog(h, {
              key: "demo-dialog",
              props: { open: model.dialogOpen },
              onEmit: {
                RequestedOpen: () => Msg.SetDialog({ open: true }),
                RequestedClose: () => Msg.SetDialog({ open: false }),
                Settled: () => undefined,
              },
              view: (dialog) =>
                h.div.children(
                  Button(h, { element: dialog.trigger(h.button), variant: "outline" }).children(
                    "Open Dialog",
                  ),
                  dialog
                    .portal(h.div.class(dialogPortalClass()))
                    ?.children(
                      dialog.backdrop(h.div.class(dialogBackdropClass())),
                      dialog
                        .viewport(h.div.class(dialogViewportClass()))
                        .children(
                          dialog
                            .popup(h.div.class(dialogPopupClass()))
                            .children(
                              dialog
                                .title(h.h2.class(dialogTitleClass()))
                                .children("Workspace Settings"),
                              dialog
                                .description(h.p.class(dialogDescriptionClass()))
                                .children("Review studio defaults."),
                              h.div
                                .class(dialogFooterClass())
                                .children(
                                  Button(h, { element: dialog.close(h.button) }).children(
                                    "Close Dialog",
                                  ),
                                ),
                            ),
                        ),
                    ),
                ),
            }),
            Drawer(h, {
              key: "demo-drawer",
              props: { open: model.drawerOpen, swipeDirection: "down" },
              onEmit: {
                RequestedOpen: () => Msg.SetDrawer({ open: true }),
                RequestedClose: () => Msg.SetDrawer({ open: false }),
                Settled: () => undefined,
                Snapped: () => undefined,
              },
              view: (drawer) =>
                h.div.children(
                  Button(h, { element: drawer.trigger(h.button), variant: "outline" }).children(
                    "Open Drawer",
                  ),
                  drawer
                    .portal(h.div.class(drawerPortalClass()))
                    ?.children(
                      drawer.backdrop(h.div.class(drawerBackdropClass())),
                      drawer
                        .viewport(h.div.class(drawerViewportClass()))
                        .children(
                          drawer
                            .popup(h.div.class(drawerPopupClass("down")))
                            .children(
                              h.div.class(drawerHandleClass()),
                              drawer
                                .title(h.h2.class(drawerTitleClass()))
                                .children("Quick Inspector"),
                              drawer
                                .description(h.p.class(drawerDescriptionClass()))
                                .children("Swipe down to dismiss."),
                              Button(h, { element: drawer.close(h.button) }).children(
                                "Close Drawer",
                              ),
                            ),
                        ),
                    ),
                ),
            }),
            Popover(h, {
              key: "demo-popover",
              props: { open: model.popoverOpen, side: "bottom", align: "start", sideOffset: 8 },
              onEmit: {
                RequestedOpen: () => Msg.SetPopover({ open: true }),
                RequestedClose: () => Msg.SetPopover({ open: false }),
                Settled: () => undefined,
              },
              view: (popover) =>
                h.div.children(
                  Button(h, {
                    element: popover.trigger({ element: h.button }),
                    variant: "outline",
                  }).children("Open Popover"),
                  popover
                    .portal(h.div.class(popoverPortalClass()))
                    ?.children(
                      popover
                        .positioner(h.div.class(popoverPositionerClass()))
                        .children(
                          popover
                            .popup(h.div.class(popoverPopupClass()))
                            .children(
                              popover.title(h.h3.class(popoverTitleClass())).children("Token Info"),
                              popover
                                .description(h.p.class(popoverDescriptionClass()))
                                .children("Rendered in the browser top layer."),
                              Button(h, { element: popover.close(h.button), size: "sm" }).children(
                                "Close Popover",
                              ),
                            ),
                        ),
                    ),
                ),
            }),
          ),
      });

      const play = yield* HtmlPlay.make(Harness, {});

      yield* play.click(HtmlLocator.role("button", { name: "Open Dialog" }));
      yield* play.expect(Locator.text("Workspace Settings")).toExist();
      yield* play.click(HtmlLocator.role("button", { name: "Close Dialog" }));
      yield* play.expect(Locator.text("Workspace Settings")).toBeAbsent();

      yield* play.click(HtmlLocator.role("button", { name: "Open Drawer" }));
      yield* play.expect(Locator.text("Quick Inspector")).toExist();
      yield* play.click(HtmlLocator.role("button", { name: "Close Drawer" }));
      yield* play.expect(Locator.text("Quick Inspector")).toBeAbsent();

      yield* play.click(HtmlLocator.role("button", { name: "Open Popover" }));
      yield* play.expect(Locator.text("Token Info")).toExist();
      yield* play.click(HtmlLocator.role("button", { name: "Close Popover" }));
      yield* play.expect(Locator.text("Token Info")).toBeAbsent();
    }).pipe(Effect.scoped, Effect.provide(TestHost.layer())),
  );

  it.effect(
    "operates DatePicker (effect/DateTime), OTPField (Schema.Redacted), and Command (Cmd+K + inline Combobox)",
    () =>
      Effect.gen(function* () {
        const Msg = UiSchema.TaggedEnum({
          PickedDate: { date: Schema.NullOr(Schema.DateTimeUtc) },
          SetDatePickerOpen: { open: Schema.Boolean },
          SetMonth: { month: Schema.DateTimeUtc },
          UpdatedOtp: { value: Schema.Redacted(Schema.String) },
          CompletedOtp: { value: Schema.Redacted(Schema.String) },
          ToggledCommand: {},
          SetCommandOpen: { open: Schema.Boolean },
          ChangedCommandQuery: { query: Schema.String },
          PickedCommand: { command: Schema.String },
        });

        const COMMAND_ITEMS = [
          { value: "preset:warm", label: "Switch to Warm Tactile", group: "Themes" },
          { value: "preset:slate", label: "Switch to Editorial Slate", group: "Themes" },
          { value: "nav:tasks", label: "Go to Tasks", group: "Navigation" },
        ] as const;

        const Harness = Html.component({
          name: "AdvancedWidgetsHarness",
          model: Schema.Struct({
            selectedDate: Schema.NullOr(Schema.DateTimeUtc),
            month: Schema.DateTimeUtc,
            dateOpen: Schema.Boolean,
            otp: Schema.Redacted(Schema.String),
            otpCompleted: Schema.Boolean,
            commandOpen: Schema.Boolean,
            commandQuery: Schema.String,
            lastCommand: Schema.String,
          }),
          message: Msg,
        }).make({
          init: () => ({
            selectedDate: DateTime.makeUnsafe("2026-06-15T00:00:00Z"),
            month: DateTime.makeUnsafe("2026-06-01T00:00:00Z"),
            dateOpen: false,
            otp: Redacted.make(""),
            otpCompleted: false,
            commandOpen: false,
            commandQuery: "",
            lastCommand: "none",
          }),
          update: {
            PickedDate: ($, { date }) => $.evolve({ selectedDate: date }),
            SetDatePickerOpen: ($, { open }) => $.evolve({ dateOpen: open }),
            SetMonth: ($, { month }) => $.evolve({ month }),
            UpdatedOtp: ($, { value }) => $.evolve({ otp: value, otpCompleted: false }),
            CompletedOtp: ($, { value }) => $.evolve({ otp: value, otpCompleted: true }),
            ToggledCommand: ($) =>
              $.evolve({ commandOpen: !$.model.commandOpen, commandQuery: "" }),
            SetCommandOpen: ($, { open }) =>
              $.evolve({ commandOpen: open, commandQuery: open ? $.model.commandQuery : "" }),
            ChangedCommandQuery: ($, { query }) => $.evolve({ commandQuery: query }),
            PickedCommand: ($, { command }) =>
              $.evolve({ lastCommand: command, commandOpen: false, commandQuery: "" }),
          },
          subscriptions: () => [commandShortcutSubscription(Msg.ToggledCommand())],
          view: (h, model) =>
            h.div.children(
              DatePicker(h, {
                props: {
                  value: model.selectedDate,
                  open: model.dateOpen,
                  month: model.month,
                  today: DateTime.makeUnsafe("2026-06-15T00:00:00Z"),
                  locale: "en-US",
                },
                onEmit: {
                  Picked: ({ date }) => Msg.PickedDate({ date }),
                  RequestedOpen: () => Msg.SetDatePickerOpen({ open: true }),
                  RequestedClose: () => Msg.SetDatePickerOpen({ open: false }),
                  RequestedMonth: ({ month }) => Msg.SetMonth({ month }),
                },
                view: (dp) =>
                  h.div.children(
                    dp
                      .input(h.input.class(datePickerInputClass()))
                      .attr("aria-label", "Release date"),
                    Button(h, {
                      element: dp.trigger(h.button),
                      variant: "outline",
                      className: datePickerTriggerClass(),
                    }).children("Pick Date"),
                    dp.positioner(h.div.class(datePickerPositionerClass())).children(
                      dp
                        .popup(h.div.class(datePickerPopupClass()).attr("aria-label", "Calendar"))
                        .children(
                          dp.root(h.div.class(calendarRootClass())).children(
                            h.div
                              .class(calendarHeaderClass())
                              .children(
                                dp
                                  .previous(h.button.class(calendarNavButtonClass()))
                                  .children("Prev"),
                                dp.months[0].heading(h.h3).children(dp.months[0].title),
                                dp.next(h.button.class(calendarNavButtonClass())).children("Next"),
                              ),
                            dp.months[0].grid(h.table.class(calendarGridClass())).children(
                              h.thead.children(
                                h.tr.children(
                                  ...dp.weekdays.map((day, index) =>
                                    dp
                                      .weekday({
                                        element: h.th.key(day.long).class(calendarWeekdayClass()),
                                        index,
                                      })
                                      .children(day.short),
                                  ),
                                ),
                              ),
                              h.tbody.children(
                                ...dp.months[0].weeks.map((week, wIndex) =>
                                  h.tr.key(`w-${wIndex}`).children(
                                    ...week.map((date) => {
                                      const iso = DateTime.formatIsoDateUtc(date);
                                      return dp.months[0]
                                        .cell({ element: h.td.key(iso), date })
                                        .children(
                                          dp.months[0]
                                            .day({
                                              element: h.button
                                                .key(`d-${iso}`)
                                                .class(calendarDayClass()),
                                              date,
                                            })
                                            .children(String(DateTime.getPartUtc(date, "day"))),
                                        );
                                    }),
                                  ),
                                ),
                              ),
                            ),
                          ),
                        ),
                    ),
                  ),
              }),
              h.p
                .attr("data-testid", "selected-iso")
                .children(
                  model.selectedDate ? DateTime.formatIsoDateUtc(model.selectedDate) : "none",
                ),
              OTPField(h, {
                props: { value: model.otp, length: 6, validationType: "numeric" },
                onEmit: {
                  Updated: ({ value }) => Msg.UpdatedOtp({ value }),
                  Completed: ({ value }) => Msg.CompletedOtp({ value }),
                  Rejected: () => undefined,
                },
                view: (otp) =>
                  otp
                    .root(h.div.class(otpFieldRootClass()).attr("aria-label", "Verification code"))
                    .children(
                      ...Array.from({ length: 6 }, (_, index) =>
                        otp.input({
                          element: h.input.class(otpFieldSlotClass()),
                          index,
                        }),
                      ),
                    ),
              }),
              h.p
                .attr("data-testid", "otp-status")
                .children(model.otpCompleted ? "verified" : "pending"),
              Dialog(h, {
                key: "cmd-palette",
                props: { open: model.commandOpen },
                onEmit: {
                  RequestedOpen: () => Msg.SetCommandOpen({ open: true }),
                  RequestedClose: () => Msg.SetCommandOpen({ open: false }),
                  Settled: () => undefined,
                },
                view: (dialog) =>
                  h.div.children(
                    dialog.portal(h.div.class(commandPortalClass()))?.children(
                      dialog.backdrop(h.div.class(commandBackdropClass())),
                      dialog.viewport(h.div.class(commandViewportClass())).children(
                        dialog
                          .popup(
                            h.div.class(commandDialogClass()).attr("aria-label", "Command Palette"),
                          )
                          .children(
                            CommandCombobox(h, {
                              props: {
                                open: true,
                                inline: true,
                                autoHighlight: true,
                                inputValue: model.commandQuery,
                                items: COMMAND_ITEMS,
                              },
                              onEmit: {
                                RequestedInputValue: ({ inputValue }) =>
                                  Msg.ChangedCommandQuery({ query: inputValue }),
                                Picked: ({ value }) =>
                                  typeof value === "string"
                                    ? Msg.PickedCommand({ command: value })
                                    : undefined,
                                RequestedOpen: () => undefined,
                                RequestedClose: () => undefined,
                                Highlighted: () => undefined,
                                Settled: () => undefined,
                              },
                              view: (combobox) =>
                                h.div.children(
                                  h.div
                                    .class(commandInputWrapperClass())
                                    .children(
                                      combobox.input(
                                        h.input
                                          .class(commandInputClass())
                                          .attr("placeholder", "Type a command…")
                                          .attr("aria-label", "Command search"),
                                      ),
                                    ),
                                  combobox.list(h.div.class(commandListClass())).children(
                                    ...combobox.groups.map((group) =>
                                      combobox
                                        .group({
                                          element: h.div.key(group.key ?? "default"),
                                          group: group.key ?? "default",
                                        })
                                        .children(
                                          group.key !== undefined
                                            ? combobox
                                                .groupLabel({
                                                  element: h.div.class(commandGroupLabelClass()),
                                                  group: group.key,
                                                })
                                                .children(group.key)
                                            : undefined,
                                          ...group.items.map((item) =>
                                            combobox
                                              .item({
                                                element: h.div
                                                  .key(item.value)
                                                  .class(commandItemClass()),
                                                value: item.value,
                                              })
                                              .children(item.label),
                                          ),
                                        ),
                                    ),
                                  ),
                                  combobox.listEmpty
                                    ? combobox
                                        .empty(h.div.class(commandEmptyClass()))
                                        .children("No matching commands.")
                                    : undefined,
                                ),
                            }),
                          ),
                      ),
                    ),
                  ),
              }),
              h.p.attr("data-testid", "last-command").children(model.lastCommand),
            ),
        });

        const play = yield* HtmlPlay.make(Harness, {});

        // DatePicker: open calendar & pick June 20, 2026
        yield* play.expect(Locator.testId("selected-iso")).toHaveText("2026-06-15");
        yield* play.click(HtmlLocator.role("button", { name: "Pick Date" }));
        yield* play.click(HtmlLocator.role("button", { name: /June 20, 2026/i }));
        yield* play.expect(Locator.testId("selected-iso")).toHaveText("2026-06-20");

        // OTPField: enter 6 digits into auto-labelled slots
        yield* play.expect(Locator.testId("otp-status")).toHaveText("pending");
        yield* play.type(HtmlLocator.role("textbox", { name: /1 of 6/ }), "4");
        yield* play.type(HtmlLocator.role("textbox", { name: /2 of 6/ }), "8");
        yield* play.type(HtmlLocator.role("textbox", { name: /3 of 6/ }), "1");
        yield* play.type(HtmlLocator.role("textbox", { name: /4 of 6/ }), "5");
        yield* play.type(HtmlLocator.role("textbox", { name: /5 of 6/ }), "1");
        yield* play.type(HtmlLocator.role("textbox", { name: /6 of 6/ }), "6");
        yield* play.expect(Locator.testId("otp-status")).toHaveText("verified");

        // Command palette: open via Cmd+K shortcut, filter, and pick item
        yield* play.expect(Locator.testId("last-command")).toHaveText("none");
        const prevented = yield* TestGlobalEvents.fire("document", "keydown", {
          key: "k",
          meta: true,
        });
        expect(prevented).toBe(true);
        yield* TestHost.settle;

        yield* play.type(HtmlLocator.label("Command search"), "Slate");
        yield* play.click(HtmlLocator.role("option", { name: "Switch to Editorial Slate" }));
        yield* play.expect(Locator.testId("last-command")).toHaveText("preset:slate");
      }).pipe(
        Effect.scoped,
        Effect.provide(
          Layer.mergeAll(TestGlobalEvents.layer, TestHtmlHostLayer).pipe(
            Layer.provideMerge(TestHost.layer()),
          ),
        ),
      ),
  );
});

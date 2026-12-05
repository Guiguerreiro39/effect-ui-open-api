import * as Command from "@effect/ui/Command";
import * as Component from "@effect/ui/Component";
import * as Html from "@effect/ui/html/Html";
import * as UiSchema from "@effect/ui/UiSchema";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import {
  Bell,
  ChevronDown,
  Command as CommandIcon,
  HelpCircle,
  Layers,
  MoreHorizontal,
  PanelBottom,
  PanelRight,
  Search,
  Sparkles,
  Trash2,
} from "lucide";
import { SHOWCASE_COMMAND_ITEMS, SHOWCASE_FAQ_ITEMS } from "#features/showcase/model/showcase-data";
import {
  Accordion,
  AccordionItem,
  accordionContentClass,
  accordionHeaderClass,
  accordionItemClass,
  accordionPanelClass,
  accordionRootClass,
  accordionTriggerClass,
} from "#shared/ui/accordion";
import {
  AlertDialog,
  alertDialogBackdropClass,
  alertDialogDescriptionClass,
  alertDialogFooterClass,
  alertDialogPopupClass,
  alertDialogPortalClass,
  alertDialogTitleClass,
  alertDialogViewportClass,
} from "#shared/ui/alert-dialog";
import { Badge } from "#shared/ui/badge";
import { Button } from "#shared/ui/button";
import { cardClass } from "#shared/ui/card";
import {
  CommandCombobox,
  CommandDialog,
  commandBackdropClass,
  commandDialogClass,
  commandEmptyClass,
  commandFooterClass,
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
  drawerFooterClass,
  drawerHandleClass,
  drawerPopupClass,
  drawerPortalClass,
  drawerTitleClass,
  drawerViewportClass,
} from "#shared/ui/drawer";
import { Icon } from "#shared/ui/icon";
import { Kbd } from "#shared/ui/kbd";
import {
  Menu,
  MenuEvents,
  menuGroupLabelClass,
  menuItemClass,
  menuPopupClass,
  menuPositionerClass,
  menuSeparatorClass,
} from "#shared/ui/menu";
import {
  Popover,
  popoverDescriptionClass,
  popoverPopupClass,
  popoverPortalClass,
  popoverPositionerClass,
  popoverTitleClass,
} from "#shared/ui/popover";
import { Separator } from "#shared/ui/separator";
import { Sheet, sheetBackdropClass, sheetPopupClass, sheetViewportClass } from "#shared/ui/sheet";
import { Tabs, tabsListClass, tabsPanelClass, tabsTriggerClass } from "#shared/ui/tabs";
import { ThemeProvider, ThemeProviderMessage } from "#shared/ui/theme-provider";
import { Toaster } from "#shared/ui/toast";
import { Tooltip, tooltipPopupClass, tooltipPositionerClass } from "#shared/ui/tooltip";

const ToastToneSchema = Schema.Literals(["success", "info", "warning", "error"]);

class EmitShowcaseToastCommand extends Command.Service<EmitShowcaseToastCommand>()(
  "features/showcase/EmitShowcaseToast",
  {
    args: {
      title: Schema.String,
      description: Schema.String,
      type: ToastToneSchema,
    },
  },
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const toaster = yield* Toaster;
      let sequence = 0;
      return ({ title, description, type }) => {
        sequence += 1;
        return toaster
          .add({ id: `showcase-toast-${sequence}`, title, description, type })
          .pipe(Effect.asVoid);
      };
    }),
  );
}

const OverlaysCommandMessage = UiSchema.TaggedEnum({
  SetDialogOpen: { open: Schema.Boolean },
  SetAlertDialogOpen: { open: Schema.Boolean },
  ConfirmedAlertReset: {},
  SetDrawerOpen: { open: Schema.Boolean },
  SetSheetOpen: { open: Schema.Boolean },
  SetPopoverOpen: { open: Schema.Boolean },
  SetTooltipOpen: { open: Schema.Boolean },
  SetMenuOpen: { open: Schema.Boolean },
  PickedMenuAction: { action: Schema.String },
  ToggledCommandPalette: {},
  SetCommandOpen: { open: Schema.Boolean },
  UpdatedCommandQuery: { query: Schema.String },
  PickedCommandItem: { value: Schema.String },
  TriggeredToast: { tone: ToastToneSchema },
  ToggledAccordion: { value: Schema.Array(Schema.String) },
  SelectedTab: { value: Schema.String },
});

const MENU_ACTIONS = [
  { value: "copy-tokens", label: "Copy OKLCH Token Summary" },
  { value: "inspect-layers", label: "Inspect Top-Layer Popovers" },
  { value: "trigger-toast", label: "Dispatch Notification Toast" },
] as const;

const SHOWCASE_TABS = [
  { value: "overlays", label: "Top-Layer Overlays" },
  { value: "faq", label: "Architecture FAQ" },
] as const;

/**
 * Section 5: Overlays, `Cmd+K` Command Palette, Accordion & Tabs (`ADR-0005`, `ADR-0008`).
 * Exercises `Command`, `Dialog`, `AlertDialog`, `Drawer`, `Sheet`, `Popover`, `Tooltip`,
 * `Menu`, `Toast`/`Toaster`, `Accordion`, and `Tabs`.
 */
export const OverlaysCommandSectionNoDeps = Html.component({
  name: "OverlaysCommandSection",
  model: Schema.Struct({
    dialogOpen: Schema.Boolean,
    alertDialogOpen: Schema.Boolean,
    drawerOpen: Schema.Boolean,
    sheetOpen: Schema.Boolean,
    popoverOpen: Schema.Boolean,
    tooltipOpen: Schema.Boolean,
    menuOpen: Schema.Boolean,
    commandOpen: Schema.Boolean,
    commandQuery: Schema.String,
    lastOverlayEvent: Schema.String,
    openFaq: Schema.Array(Schema.String),
    activeTab: Schema.String,
  }),
  message: OverlaysCommandMessage,
  reads: { provider: ThemeProvider },
}).make({
  init: () => ({
    dialogOpen: false,
    alertDialogOpen: false,
    drawerOpen: false,
    sheetOpen: false,
    popoverOpen: false,
    tooltipOpen: false,
    menuOpen: false,
    commandOpen: false,
    commandQuery: "",
    lastOverlayEvent: "Press ⌘K or open any overlay",
    openFaq: ["single-source"],
    activeTab: "overlays",
  }),
  update: {
    SetDialogOpen: ($, { open }) =>
      $.evolve({ dialogOpen: open, lastOverlayEvent: open ? "Opened Dialog" : "Closed Dialog" }),
    SetAlertDialogOpen: ($, { open }) => $.evolve({ alertDialogOpen: open }),
    ConfirmedAlertReset: ($) =>
      $.evolve({
        alertDialogOpen: false,
        lastOverlayEvent: "Confirmed destructive reset via AlertDialog",
      }).run(
        EmitShowcaseToastCommand.make({
          title: "Cache Cleared",
          description: "AlertDialog confirmed destructive action cleanly.",
          type: "warning",
        }),
      ),
    SetDrawerOpen: ($, { open }) =>
      $.evolve({ drawerOpen: open, lastOverlayEvent: open ? "Opened Drawer" : "Closed Drawer" }),
    SetSheetOpen: ($, { open }) =>
      $.evolve({ sheetOpen: open, lastOverlayEvent: open ? "Opened Sheet" : "Closed Sheet" }),
    SetPopoverOpen: ($, { open }) => $.evolve({ popoverOpen: open }),
    SetTooltipOpen: ($, { open }) => $.evolve({ tooltipOpen: open }),
    SetMenuOpen: ($, { open }) => $.evolve({ menuOpen: open }),
    PickedMenuAction: ($, { action }) => {
      const label = MENU_ACTIONS.find((item) => item.value === action)?.label ?? action;
      const step = $.evolve({ menuOpen: false, lastOverlayEvent: `Menu: ${label}` });
      return action === "trigger-toast"
        ? step.run(
            EmitShowcaseToastCommand.make({
              title: "Menu Action Executed",
              description: "Dispatched through root Toaster service.",
              type: "info",
            }),
          )
        : step;
    },
    ToggledCommandPalette: ($) =>
      $.evolve({
        commandOpen: !$.model.commandOpen,
        commandQuery: "",
        lastOverlayEvent: !$.model.commandOpen
          ? "Opened Command Palette (⌘K)"
          : "Closed Command Palette",
      }),
    SetCommandOpen: ($, { open }) =>
      $.evolve({
        commandOpen: open,
        commandQuery: open ? $.model.commandQuery : "",
      }),
    UpdatedCommandQuery: ($, { query }) => $.evolve({ commandQuery: query }),
    PickedCommandItem: ($, { value }) => {
      const item = SHOWCASE_COMMAND_ITEMS.find((entry) => entry.value === value);
      if (item === undefined) {
        return $.evolve({ commandOpen: false, commandQuery: "" });
      }
      const base = $.evolve({
        commandOpen: false,
        commandQuery: "",
        lastOverlayEvent: `Command: ${item.label}`,
      });
      if (item.preset !== undefined) {
        return base.send(
          ThemeProvider,
          ThemeProviderMessage.RequestedSetPreset({ preset: item.preset }),
        );
      }
      if (item.mode !== undefined) {
        return base.send(ThemeProvider, ThemeProviderMessage.RequestedSetMode({ mode: item.mode }));
      }
      if (item.toastType !== undefined) {
        return base.run(
          EmitShowcaseToastCommand.make({
            title: item.label,
            description: "Triggered via Cmd+K inline Combobox command palette.",
            type: item.toastType,
          }),
        );
      }
      return base;
    },
    TriggeredToast: ($, { tone }) =>
      $.evolve({ lastOverlayEvent: `Toast dispatched (${tone})` }).run(
        EmitShowcaseToastCommand.make({
          title:
            tone === "success"
              ? "Tokens Verified"
              : tone === "error"
                ? "Action Blocked"
                : "Studio Notice",
          description: `Top-layer toast styled with semantic --${tone === "error" ? "destructive" : tone}-container tokens.`,
          type: tone,
        }),
      ),
    ToggledAccordion: ($, { value }) => $.evolve({ openFaq: value }),
    SelectedTab: ($, { value }) => $.evolve({ activeTab: value }),
  },
  subscriptions: () => [
    commandShortcutSubscription(OverlaysCommandMessage.ToggledCommandPalette()),
  ],
  view: (h, model) =>
    h.section
      .attr("aria-labelledby", "showcase-overlays-heading")
      .attr("data-testid", "showcase-overlays-section")
      .class(cardClass("rounded-3xl p-6 space-y-6"))
      .children(
        h.div.class("flex flex-wrap items-start justify-between gap-4").children(
          h.div
            .class("space-y-1 max-w-2xl")
            .children(
              h.h2
                .attr("id", "showcase-overlays-heading")
                .class("text-headline-md font-display text-foreground text-balance")
                .children("Top-Layer Overlays, Command Palette & Disclosure"),
              h.p
                .class("text-body-sm text-on-surface-variant text-pretty")
                .children(
                  "Native top-layer dialogs, drawers, sheets, anchored popovers, tooltips, menus, toasts, and a Cmd+K inline Combobox palette.",
                ),
            ),
          h.div.class("flex flex-wrap items-center gap-2").children(
            Badge(h, { variant: "secondary" })
              .attr("data-testid", "overlay-last-event")
              .children(model.lastOverlayEvent),
            Button(h, {
              variant: "default",
              size: "sm",
              onPress: OverlaysCommandMessage.SetCommandOpen({ open: true }),
            }).children(
              Icon(h, CommandIcon, { className: "size-3.5" }),
              "Command Palette",
              Kbd(h, {
                className: "ml-1 bg-primary-container text-on-primary-container border-transparent",
              }).children("⌘K"),
            ),
          ),
        ),
        Tabs(h, {
          key: "showcase-overlays-tabs",
          props: {
            value: model.activeTab,
            tabs: SHOWCASE_TABS,
          },
          onEmit: {
            Selected: ({ value }) => OverlaysCommandMessage.SelectedTab({ value }),
          },
          view: (tabs) =>
            tabs.root(h.div.class("space-y-4")).children(
              tabs.list(h.div.class(tabsListClass("max-w-md"))).children(
                ...SHOWCASE_TABS.map((tab) =>
                  tabs
                    .tab({
                      element: h.button.key(tab.value).class(tabsTriggerClass()),
                      value: tab.value,
                    })
                    .children(tab.label),
                ),
              ),
              tabs
                .panel({
                  element: h.div.class(tabsPanelClass("pt-2 space-y-5")),
                  value: "overlays",
                })
                ?.children(
                  h.div
                    .class(
                      "flex flex-wrap items-center gap-2.5 rounded-2xl border border-outline-variant/40 bg-surface-container-low p-4",
                    )
                    .children(
                      Dialog(h, {
                        key: "showcase-dialog",
                        props: { open: model.dialogOpen },
                        onEmit: {
                          RequestedOpen: () => OverlaysCommandMessage.SetDialogOpen({ open: true }),
                          RequestedClose: () =>
                            OverlaysCommandMessage.SetDialogOpen({ open: false }),
                          Settled: () => undefined,
                        },
                        view: (dialog) =>
                          h.div.class("inline-flex").children(
                            Button(h, {
                              element: dialog.trigger(h.button),
                              variant: "outline",
                              size: "sm",
                            }).children(Icon(h, Layers, { className: "size-4" }), "Open Dialog"),
                            dialog.portal(h.div.class(dialogPortalClass()))?.children(
                              dialog.backdrop(h.div.class(dialogBackdropClass())),
                              dialog.viewport(h.div.class(dialogViewportClass())).children(
                                dialog.popup(h.div.class(dialogPopupClass())).children(
                                  dialog
                                    .title(h.h3.class(dialogTitleClass()))
                                    .children("Studio Runtime Summary"),
                                  dialog
                                    .description(h.p.class(dialogDescriptionClass()))
                                    .children(
                                      `Active preset is ${h.reads.provider.preset} in ${h.reads.provider.resolved} mode. Rendered natively in the browser top layer.`,
                                    ),
                                  h.div.class(dialogFooterClass()).children(
                                    Button(h, {
                                      element: dialog.close(h.button),
                                      variant: "default",
                                      size: "sm",
                                    }).children("Done"),
                                  ),
                                ),
                              ),
                            ),
                          ),
                      }),
                      AlertDialog(h, {
                        key: "showcase-alert-dialog",
                        props: { open: model.alertDialogOpen },
                        onEmit: {
                          RequestedOpen: () =>
                            OverlaysCommandMessage.SetAlertDialogOpen({ open: true }),
                          RequestedClose: () =>
                            OverlaysCommandMessage.SetAlertDialogOpen({ open: false }),
                          Settled: () => undefined,
                        },
                        view: (alertDialog) =>
                          h.div.class("inline-flex").children(
                            Button(h, {
                              element: alertDialog.trigger(h.button),
                              variant: "outline",
                              size: "sm",
                            }).children(
                              Icon(h, Trash2, { className: "size-4 text-destructive" }),
                              "Alert Dialog",
                            ),
                            alertDialog.portal(h.div.class(alertDialogPortalClass()))?.children(
                              alertDialog.backdrop(h.div.class(alertDialogBackdropClass())),
                              alertDialog
                                .viewport(h.div.class(alertDialogViewportClass()))
                                .children(
                                  alertDialog.popup(h.div.class(alertDialogPopupClass())).children(
                                    alertDialog
                                      .title(h.h3.class(alertDialogTitleClass()))
                                      .children("Clear local cache?"),
                                    alertDialog
                                      .description(h.p.class(alertDialogDescriptionClass()))
                                      .children(
                                        "AlertDialog blocks outside clicks and requires explicit confirmation or Escape.",
                                      ),
                                    h.div.class(alertDialogFooterClass()).children(
                                      Button(h, {
                                        element: alertDialog.close(h.button),
                                        variant: "outline",
                                        size: "sm",
                                      }).children("Cancel"),
                                      Button(h, {
                                        variant: "destructive",
                                        size: "sm",
                                        onPress: OverlaysCommandMessage.ConfirmedAlertReset(),
                                      }).children("Confirm Reset"),
                                    ),
                                  ),
                                ),
                            ),
                          ),
                      }),
                      Drawer(h, {
                        key: "showcase-drawer",
                        props: { open: model.drawerOpen, swipeDirection: "down" },
                        onEmit: {
                          RequestedOpen: () => OverlaysCommandMessage.SetDrawerOpen({ open: true }),
                          RequestedClose: () =>
                            OverlaysCommandMessage.SetDrawerOpen({ open: false }),
                          Settled: () => undefined,
                          Snapped: () => undefined,
                        },
                        view: (drawer) =>
                          h.div.class("inline-flex").children(
                            Button(h, {
                              element: drawer.trigger(h.button),
                              variant: "outline",
                              size: "sm",
                            }).children(
                              Icon(h, PanelBottom, { className: "size-4" }),
                              "Bottom Drawer",
                            ),
                            drawer.portal(h.div.class(drawerPortalClass()))?.children(
                              drawer.backdrop(h.div.class(drawerBackdropClass())),
                              drawer.viewport(h.div.class(drawerViewportClass())).children(
                                drawer.popup(h.div.class(drawerPopupClass("down"))).children(
                                  h.div.class(drawerHandleClass()),
                                  drawer
                                    .title(h.h3.class(drawerTitleClass()))
                                    .children("Swipeable Bottom Drawer"),
                                  drawer
                                    .description(h.p.class(drawerDescriptionClass()))
                                    .children(
                                      "Built directly on @effect/ui-kit Drawer with directional swipe dismissal and focus restoration.",
                                    ),
                                  h.div.class(drawerFooterClass()).children(
                                    Button(h, {
                                      element: drawer.close(h.button),
                                      variant: "default",
                                      size: "sm",
                                    }).children("Close Drawer"),
                                  ),
                                ),
                              ),
                            ),
                          ),
                      }),
                      Sheet(h, {
                        key: "showcase-sheet",
                        props: { open: model.sheetOpen, swipeDirection: "right" },
                        onEmit: {
                          RequestedOpen: () => OverlaysCommandMessage.SetSheetOpen({ open: true }),
                          RequestedClose: () =>
                            OverlaysCommandMessage.SetSheetOpen({ open: false }),
                          Settled: () => undefined,
                          Snapped: () => undefined,
                        },
                        view: (sheet) =>
                          h.div.class("inline-flex").children(
                            Button(h, {
                              element: sheet.trigger(h.button),
                              variant: "outline",
                              size: "sm",
                            }).children(
                              Icon(h, PanelRight, { className: "size-4" }),
                              "Right Sheet",
                            ),
                            sheet.portal(h.div)?.children(
                              sheet.backdrop(h.div.class(sheetBackdropClass())),
                              sheet.viewport(h.div.class(sheetViewportClass())).children(
                                sheet.popup(h.div.class(sheetPopupClass("right"))).children(
                                  sheet
                                    .title(
                                      h.h3.class("text-headline-sm font-display text-foreground"),
                                    )
                                    .children("Inspector Sheet"),
                                  sheet
                                    .description(h.p.class("text-body-sm text-on-surface-variant"))
                                    .children(
                                      "Sheet shares @effect/ui-kit Drawer for 4-direction edge slides and swipe-to-close.",
                                    ),
                                  h.div.class("mt-auto pt-4").children(
                                    Button(h, {
                                      element: sheet.close(h.button),
                                      variant: "default",
                                      size: "sm",
                                      className: "w-full",
                                    }).children("Close Sheet"),
                                  ),
                                ),
                              ),
                            ),
                          ),
                      }),
                      Popover(h, {
                        key: "showcase-popover",
                        props: {
                          open: model.popoverOpen,
                          side: "bottom",
                          align: "start",
                          sideOffset: 8,
                        },
                        onEmit: {
                          RequestedOpen: () =>
                            OverlaysCommandMessage.SetPopoverOpen({ open: true }),
                          RequestedClose: () =>
                            OverlaysCommandMessage.SetPopoverOpen({ open: false }),
                          Settled: () => undefined,
                        },
                        view: (popover) =>
                          h.div.class("inline-flex").children(
                            Button(h, {
                              element: popover.trigger({ element: h.button }),
                              variant: "outline",
                              size: "sm",
                            }).children("Popover"),
                            popover.portal(h.div.class(popoverPortalClass()))?.children(
                              popover.positioner(h.div.class(popoverPositionerClass())).children(
                                popover.popup(h.div.class(popoverPopupClass())).children(
                                  popover
                                    .title(h.h3.class(popoverTitleClass()))
                                    .children("Anchored Top-Layer Popover"),
                                  popover
                                    .description(h.p.class(popoverDescriptionClass()))
                                    .children(
                                      "Uses POPOVER_RESET and Positioning flip/shift collision avoidance.",
                                    ),
                                  Button(h, {
                                    element: popover.close(h.button),
                                    variant: "secondary",
                                    size: "sm",
                                  }).children("Got it"),
                                ),
                              ),
                            ),
                          ),
                      }),
                      Menu(h, {
                        key: "showcase-actions-menu",
                        props: {
                          open: model.menuOpen,
                          side: "bottom",
                          align: "start",
                          sideOffset: 8,
                          items: MENU_ACTIONS,
                        },
                        onEmit: (event) =>
                          MenuEvents.match(event, {
                            RequestedOpen: () => OverlaysCommandMessage.SetMenuOpen({ open: true }),
                            RequestedClose: () =>
                              OverlaysCommandMessage.SetMenuOpen({ open: false }),
                            Picked: ({ value }) =>
                              OverlaysCommandMessage.PickedMenuAction({ action: value }),
                            Highlighted: () => undefined,
                            RequestedQuery: () => undefined,
                            Settled: () => undefined,
                          }),
                        view: (menu) =>
                          h.div.class("inline-flex").children(
                            Button(h, {
                              element: menu.trigger({ element: h.button }),
                              variant: "outline",
                              size: "sm",
                            }).children(Icon(h, MoreHorizontal, { className: "size-4" }), "Menu"),
                            menu.mounted &&
                              menu.positioner(h.div.class(menuPositionerClass())).children(
                                menu.popup(h.div.class(menuPopupClass())).children(
                                  menu.group({ element: h.div, group: "quick" }).children(
                                    menu
                                      .groupLabel({
                                        element: h.div.class(menuGroupLabelClass()),
                                        group: "quick",
                                      })
                                      .children("Quick Actions"),
                                    ...MENU_ACTIONS.map((action) =>
                                      menu
                                        .item({
                                          element: h.div.key(action.value).class(menuItemClass()),
                                          value: action.value,
                                        })
                                        .children(action.label),
                                    ),
                                  ),
                                  menu.separator(h.div.class(menuSeparatorClass())),
                                  h.div
                                    .class("px-2.5 py-1 text-xs text-on-surface-variant")
                                    .children("Typeahead & arrow-key enabled"),
                                ),
                              ),
                          ),
                      }),
                      Tooltip(h, {
                        key: "showcase-tooltip",
                        props: {
                          open: model.tooltipOpen,
                          side: "top",
                          sideOffset: 6,
                          describesTrigger: true,
                        },
                        onEmit: {
                          RequestedOpen: () =>
                            OverlaysCommandMessage.SetTooltipOpen({ open: true }),
                          RequestedClose: () =>
                            OverlaysCommandMessage.SetTooltipOpen({ open: false }),
                        },
                        view: (tooltip) =>
                          h.div.class("inline-flex").children(
                            Button(h, {
                              element: tooltip.trigger(h.button),
                              variant: "ghost",
                              size: "icon",
                            })
                              .attr("aria-label", "Tooltip help")
                              .children(Icon(h, HelpCircle, { className: "size-4" })),
                            tooltip
                              .positioner(h.div.class(tooltipPositionerClass()))
                              .children(
                                tooltip
                                  .popup(h.div.class(tooltipPopupClass()))
                                  .children("Focus or hover to inspect tooltip"),
                              ),
                          ),
                      }),
                      Separator(h, { props: { orientation: "vertical" }, decorative: true }),
                      Button(h, {
                        variant: "secondary",
                        size: "sm",
                        onPress: OverlaysCommandMessage.TriggeredToast({ tone: "success" }),
                      }).children(Icon(h, Bell, { className: "size-3.5" }), "Success Toast"),
                      Button(h, {
                        variant: "outline",
                        size: "sm",
                        onPress: OverlaysCommandMessage.TriggeredToast({ tone: "info" }),
                      }).children(Icon(h, Sparkles, { className: "size-3.5" }), "Info Toast"),
                    ),
                ),
              tabs
                .panel({
                  element: h.div.class(tabsPanelClass("pt-2")),
                  value: "faq",
                })
                ?.children(
                  Accordion(h, {
                    key: "showcase-faq-accordion",
                    props: { value: model.openFaq },
                    onEmit: {
                      Toggled: ({ value }) => OverlaysCommandMessage.ToggledAccordion({ value }),
                    },
                    view: (accordion) =>
                      accordion.root(h.div.class(accordionRootClass("shadow-none"))).children(
                        ...SHOWCASE_FAQ_ITEMS.map((faq) =>
                          AccordionItem(h, {
                            key: faq.id,
                            props: { value: faq.id },
                            view: (item) =>
                              item.root(h.div.class(accordionItemClass())).children(
                                item.header(h.h3.class(accordionHeaderClass())).children(
                                  item.trigger(h.button.class(accordionTriggerClass())).children(
                                    h.span.children(faq.question),
                                    Icon(h, ChevronDown, {
                                      className:
                                        "size-4 shrink-0 text-on-surface-variant transition-transform duration-200 group-data-open:rotate-180",
                                    }),
                                  ),
                                ),
                                item
                                  .panel(h.div.class(accordionPanelClass()))
                                  ?.children(
                                    h.div.class(accordionContentClass()).children(faq.answer),
                                  ),
                              ),
                          }),
                        ),
                      ),
                  }),
                ),
            ),
        }),
        CommandDialog(h, {
          key: "showcase-command-dialog",
          props: { open: model.commandOpen },
          onEmit: {
            RequestedOpen: () => OverlaysCommandMessage.SetCommandOpen({ open: true }),
            RequestedClose: () => OverlaysCommandMessage.SetCommandOpen({ open: false }),
            Settled: () => undefined,
          },
          view: (dialog) =>
            h.div.class("contents").children(
              dialog.portal(h.div.class(commandPortalClass()))?.children(
                dialog.backdrop(h.div.class(commandBackdropClass())),
                dialog.viewport(h.div.class(commandViewportClass())).children(
                  dialog
                    .popup(
                      h.div
                        .class(commandDialogClass())
                        .attr("data-testid", "showcase-command-palette")
                        .attr("aria-label", "Command Palette"),
                    )
                    .children(
                      CommandCombobox(h, {
                        props: {
                          open: true,
                          inline: true,
                          autoHighlight: true,
                          inputValue: model.commandQuery,
                          items: SHOWCASE_COMMAND_ITEMS,
                        },
                        onEmit: {
                          RequestedInputValue: ({ inputValue }) =>
                            OverlaysCommandMessage.UpdatedCommandQuery({ query: inputValue }),
                          Picked: ({ value }) =>
                            typeof value === "string"
                              ? OverlaysCommandMessage.PickedCommandItem({ value })
                              : undefined,
                          RequestedOpen: () => undefined,
                          RequestedClose: () => undefined,
                          Highlighted: () => undefined,
                          Settled: () => undefined,
                        },
                        view: (combobox) =>
                          h.div.children(
                            h.div.class(commandInputWrapperClass()).children(
                              Icon(h, Search, {
                                className: "size-4 shrink-0 text-on-surface-variant",
                              }),
                              combobox.input(
                                h.input
                                  .class(commandInputClass())
                                  .attr("placeholder", "Search presets, appearance, or actions…")
                                  .attr("aria-label", "Command search"),
                              ),
                              Kbd(h, {}).children("Esc"),
                            ),
                            combobox.list(h.div.class(commandListClass())).children(
                              ...combobox.groups.map((group) =>
                                combobox
                                  .group({
                                    element: h.div.key(group.key ?? "general"),
                                    group: group.key ?? "general",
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
                                    ...group.items.map((item) => {
                                      const meta = SHOWCASE_COMMAND_ITEMS.find(
                                        (entry) => entry.value === item.value,
                                      );
                                      return combobox
                                        .item({
                                          element: h.div.key(item.value).class(commandItemClass()),
                                          value: item.value,
                                        })
                                        .children(
                                          h.span.children(item.label),
                                          meta?.shortcut !== undefined
                                            ? Kbd(h, {}).children(meta.shortcut)
                                            : undefined,
                                        );
                                    }),
                                  ),
                              ),
                            ),
                            combobox.listEmpty
                              ? combobox
                                  .empty(h.div.class(commandEmptyClass()))
                                  .children("No commands match that query.")
                              : undefined,
                            h.div
                              .class(commandFooterClass())
                              .children(
                                h.span.children("Arrow keys to navigate · Enter to execute"),
                                h.span
                                  .class("inline-flex items-center gap-1")
                                  .children(Kbd(h, {}).children("⌘"), Kbd(h, {}).children("K")),
                              ),
                          ),
                      }),
                    ),
                ),
              ),
            ),
        }),
      ),
});

export const OverlaysCommandSection = Component.provide(
  OverlaysCommandSectionNoDeps,
  EmitShowcaseToastCommand.layer,
);

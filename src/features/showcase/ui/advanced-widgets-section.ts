import * as Html from "@effect/ui/html/Html";
import * as UiSchema from "@effect/ui/UiSchema";
import * as ByteSize from "effect/ByteSize";
import * as DateTime from "effect/DateTime";
import * as Redacted from "effect/Redacted";
import * as Schema from "effect/Schema";
import {
  Calendar as CalendarIcon,
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeOff,
  FileUp,
  KeyRound,
  Lock,
  ShieldCheck,
} from "lucide";
import {
  SHOWCASE_DEFAULT_DATE_ISO,
  SHOWCASE_DEFAULT_MONTH_ISO,
  SHOWCASE_TEAM_MEMBERS,
  SHOWCASE_TODAY_ISO,
} from "#features/showcase/model/showcase-data";
import { SessionProvider } from "#shared/auth/session-provider";
import { formatUtcDate } from "#shared/lib/date";
import { Alert } from "#shared/ui/alert";
import { Avatar, avatarFallbackClass, avatarRootClass } from "#shared/ui/avatar";
import { Badge } from "#shared/ui/badge";
import { Button } from "#shared/ui/button";
import { Can } from "#shared/ui/can";
import { cardClass } from "#shared/ui/card";
import {
  calendarDayClass,
  calendarGridClass,
  calendarHeaderClass,
  calendarNavButtonClass,
  calendarRootClass,
  calendarTitleClass,
  calendarWeekdayClass,
  DatePicker,
  datePickerInputClass,
  datePickerPopupClass,
  datePickerPositionerClass,
  datePickerTriggerClass,
} from "#shared/ui/date-picker";
import { FileDrop, fileDropRootClass } from "#shared/ui/file-drop";
import { Icon } from "#shared/ui/icon";
import {
  OTPField,
  otpFieldRootClass,
  otpFieldSeparatorClass,
  otpFieldSlotClass,
} from "#shared/ui/otp-field";
import { Skeleton } from "#shared/ui/skeleton";

const SHOWCASE_TODAY = DateTime.makeUnsafe(SHOWCASE_TODAY_ISO);
const SHOWCASE_DEFAULT_DATE = DateTime.makeUnsafe(SHOWCASE_DEFAULT_DATE_ISO);
const SHOWCASE_DEFAULT_MONTH = DateTime.makeUnsafe(SHOWCASE_DEFAULT_MONTH_ISO);

const OtpWidgetMessage = UiSchema.TaggedEnum({
  UpdatedOtp: { value: Schema.Redacted(Schema.String) },
  CompletedOtp: { value: Schema.Redacted(Schema.String) },
  RejectedOtp: {},
  ToggledMask: {},
  ClearedOtp: {},
});

/**
 * Isolated leaf component holding `Schema.Redacted` OTP state so parent widgets
 * preserve full SSR hydration adoption (`ADR-0005`, `ADR-0008`).
 */
const OtpWidgetLeaf = Html.component({
  name: "OtpWidgetLeaf",
  model: Schema.Struct({
    code: Schema.Redacted(Schema.String),
    completed: Schema.Boolean,
    rejectedNotice: Schema.Boolean,
    masked: Schema.Boolean,
  }),
  message: OtpWidgetMessage,
}).make({
  init: () => ({
    code: Redacted.make(""),
    completed: false,
    rejectedNotice: false,
    masked: false,
  }),
  update: {
    UpdatedOtp: ($, { value }) =>
      $.evolve({
        code: value,
        completed: Redacted.value(value).length === 6,
        rejectedNotice: false,
      }),
    CompletedOtp: ($, { value }) =>
      $.evolve({
        code: value,
        completed: true,
        rejectedNotice: false,
      }),
    RejectedOtp: ($) => $.evolve({ rejectedNotice: true }),
    ToggledMask: ($) => $.evolve({ masked: !$.model.masked }),
    ClearedOtp: ($) =>
      $.evolve({
        code: Redacted.make(""),
        completed: false,
        rejectedNotice: false,
      }),
  },
  view: (h, model) => {
    const filledCount = Redacted.value(model.code).length;
    return h.div
      .class("rounded-2xl border border-outline-variant/40 bg-surface-container-low p-5 space-y-4")
      .children(
        h.div.class("flex flex-wrap items-center justify-between gap-2").children(
          h.div
            .class("space-y-0.5")
            .children(
              h.h3
                .class("text-title-md font-display text-foreground flex items-center gap-2")
                .children(Icon(h, KeyRound, { className: "size-4 text-primary" }), "OTP Field"),
              h.p
                .class("text-xs text-on-surface-variant")
                .children("Backed by Schema.Redacted(Schema.String) with paste & roving focus."),
            ),
          Badge(h, { variant: model.completed ? "success" : "secondary" })
            .attr("data-testid", "showcase-otp-status")
            .children(model.completed ? "6/6 Verified" : `${filledCount}/6 Digits`),
        ),
        OTPField(h, {
          key: "showcase-otp",
          props: {
            value: model.code,
            length: 6,
            validationType: "numeric",
            mask: model.masked,
          },
          onEmit: {
            Updated: ({ value }) => OtpWidgetMessage.UpdatedOtp({ value }),
            Completed: ({ value }) => OtpWidgetMessage.CompletedOtp({ value }),
            Rejected: () => OtpWidgetMessage.RejectedOtp(),
          },
          view: (otp) =>
            otp
              .root(
                h.div
                  .class(otpFieldRootClass("flex-wrap"))
                  .attr("aria-label", "Studio verification code"),
              )
              .children(
                otp.input({ element: h.input.class(otpFieldSlotClass()), index: 0 }),
                otp.input({ element: h.input.class(otpFieldSlotClass()), index: 1 }),
                otp.input({ element: h.input.class(otpFieldSlotClass()), index: 2 }),
                h.span.class(otpFieldSeparatorClass()).attr("aria-hidden", "true").children("–"),
                otp.input({ element: h.input.class(otpFieldSlotClass()), index: 3 }),
                otp.input({ element: h.input.class(otpFieldSlotClass()), index: 4 }),
                otp.input({ element: h.input.class(otpFieldSlotClass()), index: 5 }),
              ),
        }),
        model.rejectedNotice
          ? h.p
              .attr("role", "status")
              .class("text-xs font-medium text-destructive")
              .children("Only numeric digits 0–9 are accepted.")
          : undefined,
        h.div.class("flex flex-wrap items-center gap-2").children(
          Button(h, {
            variant: "outline",
            size: "sm",
            onPress: OtpWidgetMessage.ToggledMask(),
          }).children(
            Icon(h, model.masked ? Eye : EyeOff, { className: "size-3.5" }),
            model.masked ? "Show Digits" : "Mask Digits",
          ),
          Button(h, {
            variant: "ghost",
            size: "sm",
            onPress: OtpWidgetMessage.ClearedOtp(),
          }).children("Clear Code"),
        ),
      );
  },
});

const AdvancedWidgetsMessage = UiSchema.TaggedEnum({
  PickedDate: { date: Schema.NullOr(Schema.DateTimeUtc) },
  SetDatePickerOpen: { open: Schema.Boolean },
  SetCalendarMonth: { month: Schema.DateTimeUtc },
  PickedFiles: { names: Schema.Array(Schema.String) },
  RejectedFiles: { reason: Schema.String },
  ToggledSkeletonPreview: {},
});

/**
 * Section 7: Advanced Widgets (`DatePicker` with `effect/DateTime`, `OTPField` with
 * `Schema.Redacted`, `FileDrop`, `Avatar`, `Can` RBAC gate, `Alert`, and `Skeleton`).
 */
export const AdvancedWidgetsSection = Html.component({
  name: "AdvancedWidgetsSection",
  model: Schema.Struct({
    selectedDate: Schema.NullOr(Schema.DateTimeUtc),
    calendarMonth: Schema.DateTimeUtc,
    datePickerOpen: Schema.Boolean,
    pickedFileNames: Schema.Array(Schema.String),
    rejectedFileNotice: Schema.NullOr(Schema.String),
    showSkeleton: Schema.Boolean,
  }),
  message: AdvancedWidgetsMessage,
  reads: { session: SessionProvider },
}).make({
  init: () => ({
    selectedDate: SHOWCASE_DEFAULT_DATE,
    calendarMonth: SHOWCASE_DEFAULT_MONTH,
    datePickerOpen: false,
    pickedFileNames: [],
    rejectedFileNotice: null,
    showSkeleton: false,
  }),
  update: {
    PickedDate: ($, { date }) => $.evolve({ selectedDate: date }),
    SetDatePickerOpen: ($, { open }) => $.evolve({ datePickerOpen: open }),
    SetCalendarMonth: ($, { month }) => $.evolve({ calendarMonth: month }),
    PickedFiles: ($, { names }) => $.evolve({ pickedFileNames: names, rejectedFileNotice: null }),
    RejectedFiles: ($, { reason }) => $.evolve({ rejectedFileNotice: reason }),
    ToggledSkeletonPreview: ($) => $.evolve({ showSkeleton: !$.model.showSkeleton }),
  },
  view: (h, model) => {
    const activeUser = h.reads.session.user;
    const formattedDate =
      model.selectedDate !== null
        ? formatUtcDate(DateTime.formatIso(model.selectedDate))
        : "No date selected";

    return h.section
      .attr("aria-labelledby", "showcase-advanced-heading")
      .attr("data-testid", "showcase-advanced-section")
      .class(cardClass("rounded-3xl p-6 space-y-6"))
      .children(
        h.div
          .class("space-y-1 max-w-2xl")
          .children(
            h.h2
              .attr("id", "showcase-advanced-heading")
              .class("text-headline-md font-display text-foreground text-balance")
              .children("Advanced Effect Primitives & Identity Widgets"),
            h.p
              .class("text-body-sm text-on-surface-variant text-pretty")
              .children(
                "DateTime-backed DatePicker, Schema.Redacted OTPField, FileDrop validation, Avatar group, fail-closed Can RBAC gate, and Skeleton states.",
              ),
          ),
        h.div.class("grid gap-5 lg:grid-cols-2").children(
          h.div
            .class(
              "rounded-2xl border border-outline-variant/40 bg-surface-container-low p-5 space-y-4",
            )
            .children(
              h.div
                .class("flex flex-wrap items-center justify-between gap-2")
                .children(
                  h.div
                    .class("space-y-0.5")
                    .children(
                      h.h3
                        .class("text-title-md font-display text-foreground flex items-center gap-2")
                        .children(
                          Icon(h, CalendarIcon, { className: "size-4 text-primary" }),
                          "Date Picker",
                        ),
                      h.p
                        .class("text-xs text-on-surface-variant")
                        .children("effect/DateTime.Utc with top-layer Calendar & UTC parity."),
                    ),
                  Badge(h, { variant: "info" })
                    .attr("data-testid", "showcase-date-readout")
                    .children(formattedDate),
                ),
              DatePicker(h, {
                key: "showcase-date-picker",
                props: {
                  value: model.selectedDate,
                  open: model.datePickerOpen,
                  month: model.calendarMonth,
                  today: SHOWCASE_TODAY,
                  locale: "en-US",
                  side: "bottom",
                  align: "start",
                  sideOffset: 8,
                },
                onEmit: {
                  Picked: ({ date }) => AdvancedWidgetsMessage.PickedDate({ date }),
                  RequestedOpen: () => AdvancedWidgetsMessage.SetDatePickerOpen({ open: true }),
                  RequestedClose: () => AdvancedWidgetsMessage.SetDatePickerOpen({ open: false }),
                  RequestedMonth: ({ month }) => AdvancedWidgetsMessage.SetCalendarMonth({ month }),
                },
                view: (dp) =>
                  h.div.class("flex items-center gap-2").children(
                    dp
                      .input(h.input.class(datePickerInputClass()))
                      .attr("aria-label", "Target release date"),
                    Button(h, {
                      element: dp.trigger(h.button),
                      variant: "outline",
                      className: datePickerTriggerClass(),
                    }).children(Icon(h, CalendarIcon, { className: "size-4" }), "Choose Date"),
                    dp.positioner(h.div.class(datePickerPositionerClass())).children(
                      dp
                        .popup(
                          h.div
                            .class(datePickerPopupClass())
                            .attr("aria-label", "Release calendar"),
                        )
                        .children(
                          dp.root(h.div.class(calendarRootClass())).children(
                            h.div
                              .class(calendarHeaderClass())
                              .children(
                                dp
                                  .previous(
                                    h.button
                                      .class(calendarNavButtonClass())
                                      .attr("aria-label", "Previous month"),
                                  )
                                  .children(Icon(h, ChevronLeft, { className: "size-4" })),
                                dp.months[0]
                                  .heading(h.h4.class(calendarTitleClass()))
                                  .children(dp.months[0].title),
                                dp
                                  .next(
                                    h.button
                                      .class(calendarNavButtonClass())
                                      .attr("aria-label", "Next month"),
                                  )
                                  .children(Icon(h, ChevronRight, { className: "size-4" })),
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
                                ...dp.months[0].weeks.map((week, weekIdx) =>
                                  h.tr.key(`week-${weekIdx}`).children(
                                    ...week.map((date) => {
                                      const iso = DateTime.formatIsoDateUtc(date);
                                      return dp.months[0]
                                        .cell({ element: h.td.key(iso), date })
                                        .children(
                                          dp.months[0]
                                            .day({
                                              element: h.button
                                                .key(`day-${iso}`)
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
            ),
          OtpWidgetLeaf(h, { key: "otp-widget-leaf" }),
          h.div
            .class(
              "rounded-2xl border border-outline-variant/40 bg-surface-container-low p-5 space-y-4",
            )
            .children(
              h.div
                .class("space-y-0.5")
                .children(
                  h.h3
                    .class("text-title-md font-display text-foreground flex items-center gap-2")
                    .children(Icon(h, FileUp, { className: "size-4 text-primary" }), "File Drop"),
                  h.p
                    .class("text-xs text-on-surface-variant")
                    .children(
                      "Shared accept & maxSize (2 MiB) classifier for drag-and-drop and native file pickers.",
                    ),
                ),
              FileDrop(h, {
                key: "showcase-file-drop",
                props: {
                  accept: ["image/*", ".pdf", ".json"],
                  maxSize: ByteSize.mebibytes(2),
                  multiple: true,
                },
                onEmit: {
                  Picked: ({ files }) =>
                    AdvancedWidgetsMessage.PickedFiles({
                      names: files.map((file) => file.name),
                    }),
                  Rejected: ({ files, reason }) =>
                    AdvancedWidgetsMessage.RejectedFiles({
                      reason: files.map((file) => `${file.name} (${reason})`).join(", "),
                    }),
                },
                view: (fileDrop) =>
                  fileDrop.root(h.div.class(fileDropRootClass("py-6"))).children(
                    Icon(h, FileUp, { className: "size-6 text-primary" }),
                    h.p
                      .class("text-sm font-semibold text-foreground")
                      .children("Drop images, PDF, or JSON here"),
                    Button(h, {
                      element: fileDrop.trigger(h.button),
                      variant: "outline",
                      size: "sm",
                    }).children("Browse Files"),
                  ),
              }),
              model.pickedFileNames.length > 0
                ? h.p
                    .attr("data-testid", "showcase-picked-files")
                    .class("text-xs font-mono text-secondary")
                    .children(`Selected: ${model.pickedFileNames.join(", ")}`)
                : undefined,
              model.rejectedFileNotice !== null
                ? Alert(h, {
                    variant: "warning",
                    children: `Rejected: ${model.rejectedFileNotice}`,
                  })
                : undefined,
            ),
          h.div
            .class(
              "rounded-2xl border border-outline-variant/40 bg-surface-container-low p-5 space-y-4",
            )
            .children(
              h.div.class("flex flex-wrap items-center justify-between gap-2").children(
                h.h3
                  .class("text-title-md font-display text-foreground")
                  .children("Avatars, RBAC Gate & Skeleton"),
                Button(h, {
                  variant: "ghost",
                  size: "sm",
                  onPress: AdvancedWidgetsMessage.ToggledSkeletonPreview(),
                }).children(model.showSkeleton ? "Show Content" : "Preview Skeleton"),
              ),
              model.showSkeleton
                ? h.div
                    .attr("data-testid", "showcase-skeleton-preview")
                    .class("space-y-3")
                    .children(
                      h.div
                        .class("flex items-center gap-3")
                        .children(
                          Skeleton(h, "size-10 rounded-full"),
                          h.div
                            .class("space-y-2 flex-1")
                            .children(Skeleton(h, "h-4 w-40"), Skeleton(h, "h-3 w-28")),
                        ),
                      Skeleton(h, "h-16 w-full rounded-2xl"),
                    )
                : h.div.class("space-y-4").children(
                    h.div.class("flex flex-wrap items-center gap-3").children(
                      ...SHOWCASE_TEAM_MEMBERS.map((member) =>
                        h.div
                          .key(member.id)
                          .class(
                            "flex items-center gap-2.5 rounded-xl border border-outline-variant/40 bg-surface-container-lowest px-3 py-2",
                          )
                          .children(
                            Avatar(h, {
                              key: `avatar-${member.id}`,
                              props: {},
                              view: (avatar) =>
                                avatar
                                  .root(h.span.class(avatarRootClass("size-9")))
                                  .children(
                                    avatar
                                      .fallback(h.span.class(avatarFallbackClass()))
                                      ?.children(member.initials),
                                  ),
                            }),
                            h.div
                              .class("min-w-0")
                              .children(
                                h.p
                                  .class("text-xs font-bold text-foreground truncate")
                                  .children(member.name),
                                h.p
                                  .class("text-xs text-on-surface-variant truncate")
                                  .children(member.role),
                              ),
                          ),
                      ),
                    ),
                    Can(h, {
                      user: activeUser,
                      permission: { task: ["read:any"] },
                      children: Alert(h, {
                        variant: "success",
                        title: "Admin Scope Unlocked",
                        children: "Can({ task: ['read:any'] }) granted for current admin session.",
                      }),
                      fallback: Alert(h, {
                        variant: "info",
                        title: "Fail-Closed RBAC Guard",
                        children: h.span.class("inline-flex items-center gap-1.5").children(
                          Icon(h, activeUser !== null ? ShieldCheck : Lock, {
                            className: "size-3.5 shrink-0",
                          }),
                          activeUser !== null
                            ? `Signed in as ${activeUser.role ?? "user"} — admin-only read:any capability stays hidden.`
                            : "Guest session — Can fails closed until an admin signs in.",
                        ),
                      }),
                    }),
                  ),
            ),
        ),
      );
  },
});

import * as KitCalendar from "@effect/ui-kit/Calendar";
import * as KitDatePicker from "@effect/ui-kit/DatePicker";
import { cn, POPOVER_RESET } from "#shared/lib/cn";

export const DatePicker = KitDatePicker.DatePicker;
export const DatePickerProps = KitDatePicker.DatePickerProps;
export const DatePickerEvents = KitDatePicker.DatePickerEvents;
export type DatePickerChangeReason = KitDatePicker.DatePickerChangeReason;

export const Calendar = KitCalendar.Calendar;
export const CalendarProps = KitCalendar.CalendarProps;
export const CalendarEvents = KitCalendar.CalendarEvents;
export type CalendarWeekday = KitCalendar.CalendarWeekday;

export function datePickerInputClass(className?: string): string {
  return cn(
    "flex h-10 w-full rounded-xl border border-input bg-surface-container-lowest px-3.5 py-2 font-mono text-sm tabular-nums text-foreground shadow-(--inset-shadow-input)",
    "transition-[border-color,box-shadow,background-color] duration-150 motion-reduce:transition-none",
    "placeholder:text-on-surface-variant/75",
    "focus-visible:outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/25",
    "data-invalid:border-destructive data-disabled:cursor-not-allowed data-disabled:opacity-50",
    className,
  );
}

export function datePickerTriggerClass(className?: string): string {
  return cn("shrink-0 data-popup-open:bg-surface-container", className);
}

export function datePickerPositionerClass(className?: string): string {
  return cn(POPOVER_RESET, className);
}

export function datePickerPopupClass(className?: string): string {
  return cn(
    "w-76 rounded-2xl border border-outline-variant/60 bg-popover p-4 text-popover-foreground shadow-tactile outline-none overscroll-contain",
    "transition-[opacity,transform] duration-150 motion-reduce:transition-none",
    "data-starting-style:opacity-0 data-starting-style:scale-95 data-ending-style:opacity-0 data-ending-style:scale-95",
    className,
  );
}

export function calendarRootClass(className?: string): string {
  return cn("space-y-3 outline-none", className);
}

export function calendarHeaderClass(className?: string): string {
  return cn("flex items-center justify-between gap-2", className);
}

export function calendarTitleClass(className?: string): string {
  return cn("text-sm font-semibold font-display text-foreground", className);
}

export function calendarNavButtonClass(className?: string): string {
  return cn(
    "inline-flex size-8 cursor-pointer items-center justify-center rounded-lg border border-outline-variant/50 bg-surface-container-lowest text-foreground",
    "transition-[background-color,color] duration-100 motion-reduce:transition-none",
    "hover:bg-surface-container focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/35",
    "disabled:pointer-events-none disabled:opacity-40 data-disabled:pointer-events-none data-disabled:opacity-40",
    className,
  );
}

export function calendarGridClass(className?: string): string {
  return cn("w-full border-collapse", className);
}

export function calendarWeekdayClass(className?: string): string {
  return cn("pb-1.5 text-center text-label-sm uppercase text-on-surface-variant", className);
}

export function calendarDayClass(className?: string): string {
  return cn(
    "mx-auto flex size-9 cursor-pointer items-center justify-center rounded-xl text-sm font-medium tabular-nums text-foreground select-none",
    "transition-[background-color,color,box-shadow] duration-100 motion-reduce:transition-none",
    "hover:bg-surface-container focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/35",
    "data-today:border data-today:border-primary/60 data-today:font-bold",
    "data-selected:bg-primary data-selected:text-primary-foreground data-selected:font-bold data-selected:shadow-xs",
    "data-outside-month:text-on-surface-variant/45",
    "data-disabled:pointer-events-none data-disabled:opacity-35 data-unavailable:line-through data-unavailable:opacity-40",
    className,
  );
}

import * as DateTime from "effect/DateTime";
import * as Option from "effect/Option";

const utcDateFormatter = new Intl.DateTimeFormat("en-US", {
  timeZone: "UTC",
  month: "short",
  day: "numeric",
  year: "numeric",
});

const utcDateTimeFormatter = new Intl.DateTimeFormat("en-US", {
  timeZone: "UTC",
  month: "short",
  day: "numeric",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

export function parseUtc(input: DateTime.DateTime | string | number): Option.Option<DateTime.Utc> {
  if (DateTime.isDateTime(input)) {
    return Option.some(DateTime.toUtc(input));
  }
  return DateTime.make(input).pipe(Option.map(DateTime.toUtc));
}

/**
 * Formats an ISO timestamp, epoch millis, or `DateTime` deterministically in UTC
 * so SSR and client hydration produce byte-identical output across timezones.
 */
export function formatUtcDate(input: DateTime.DateTime | string | number): string {
  return Option.match(parseUtc(input), {
    onNone: () => String(input),
    onSome: (utc) => utcDateFormatter.format(DateTime.toDateUtc(utc)),
  });
}

/**
 * Formats an ISO timestamp, epoch millis, or `DateTime` deterministically in UTC
 * including 24-hour clock time (`"Jan 15, 2026, 23:45 UTC"`).
 */
export function formatUtcDateTime(input: DateTime.DateTime | string | number): string {
  return Option.match(parseUtc(input), {
    onNone: () => String(input),
    onSome: (utc) => `${utcDateTimeFormatter.format(DateTime.toDateUtc(utc))} UTC`,
  });
}

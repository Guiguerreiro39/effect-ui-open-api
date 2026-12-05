import { describe, expect, it } from "@effect/vitest";
import * as DateTime from "effect/DateTime";
import { formatUtcDate, formatUtcDateTime } from "#shared/lib/date";

describe("shared/lib/date", () => {
  it("formats ISO strings deterministically in UTC regardless of host timezone", () => {
    expect(formatUtcDate("2026-01-15T23:45:00.000Z")).toBe("Jan 15, 2026");
    expect(formatUtcDateTime("2026-01-15T23:45:00.000Z")).toBe("Jan 15, 2026, 23:45 UTC");
  });

  it("accepts effect/DateTime.Utc instances directly", () => {
    const dt = DateTime.makeUnsafe("2026-07-04T08:05:00.000Z");
    expect(formatUtcDate(dt)).toBe("Jul 4, 2026");
    expect(formatUtcDateTime(dt)).toBe("Jul 4, 2026, 08:05 UTC");
  });

  it("returns original input string safely when given an unparseable string", () => {
    expect(formatUtcDate("not-a-date")).toBe("not-a-date");
    expect(formatUtcDateTime("not-a-date")).toBe("not-a-date");
  });
});

import * as HtmlLocator from "@effect/ui/html/testing/HtmlLocator";
import * as HtmlPlay from "@effect/ui/html/testing/HtmlPlay";
import * as TestGlobalEvents from "@effect/ui/html/testing/TestGlobalEvents";
import * as Locator from "@effect/ui/testing/Locator";
import * as TestHost from "@effect/ui/testing/TestHost";
import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { ShowcasePageCases } from "#features/showcase/ui/showcase.cases";
import { ThemeStorage } from "#shared/lib/theme";
import { makeAppTestLayer } from "#test/fakes/app-layer";
import { TestHtmlHostLayer } from "#test/fakes/html-host";

function makeShowcaseTestLayer(options: Parameters<typeof makeAppTestLayer>[0] = {}) {
  return Layer.mergeAll(makeAppTestLayer({ url: "/showcase", ...options }), TestHtmlHostLayer);
}

describe("ShowcasePage interactive TEA flows (HtmlPlay)", () => {
  it.effect(
    "switches Theme Presets and color modes via Live Theme Studio and persists to ThemeStorage",
    () =>
      Effect.gen(function* () {
        const play = yield* HtmlPlay.fromCase(ShowcasePageCases.warmTactileGuest);

        yield* play
          .expect(Locator.testId("active-preset-badge"))
          .toHaveText(/Preset: warm-tactile/);
        yield* play.expect(Locator.testId("active-mode-badge")).toHaveText(/Mode: light \(light\)/);

        yield* play.click(HtmlLocator.role("button", { name: /Editorial Slate/i }));
        yield* play.click(HtmlLocator.role("button", { name: "Dark" }));

        yield* play
          .expect(Locator.testId("active-preset-badge"))
          .toHaveText(/Preset: editorial-slate/);
        yield* play.expect(Locator.testId("active-mode-badge")).toHaveText(/Mode: dark \(dark\)/);

        const storage = yield* ThemeStorage;
        const saved = yield* storage.read;
        expect(saved.preset).toBe("editorial-slate");
        expect(saved.mode).toBe("dark");
      }).pipe(
        Effect.scoped,
        Effect.provide(
          makeShowcaseTestLayer({
            auth: "unauthenticated",
            theme: { mode: "light", preset: "warm-tactile", systemDark: false },
          }),
        ),
      ),
  );

  it.effect(
    "validates ShowcaseFeedbackValidation form fields, simulates 422 issue routing, and submits cleanly without leaking redacted secrets",
    () =>
      Effect.gen(function* () {
        const play = yield* HtmlPlay.fromCase(ShowcasePageCases.warmTactileGuest);

        // Submit empty form -> inline field errors appear
        yield* play.click(HtmlLocator.role("button", { name: "Validate & Submit" }));
        yield* play.expect(Locator.text("Full name is required")).toExist();
        yield* play.expect(Locator.text("Work email is required")).toExist();

        // Simulate 422 server validation issues -> maps both field error and root FormErrorBanner
        yield* play.click(HtmlLocator.role("button", { name: "Simulate 422 Error" }));
        yield* play
          .expect(Locator.text("This work email is already provisioned in the studio"))
          .toExist();
        yield* play
          .expect(Locator.text("Simulated 422 ValidationError routed to field + banner"))
          .toExist();

        // Fill every field validly and submit
        yield* play.type(HtmlLocator.label("Full Name"), "Ada Lovelace");
        yield* play.type(HtmlLocator.label("Work Email"), "ada@studio.dev");

        // Open SelectField and pick Systems Architect
        yield* play.click(HtmlLocator.role("combobox", { name: /Primary Role/i }));
        yield* play.click(HtmlLocator.role("option", { name: "Systems Architect" }));

        yield* play.type(HtmlLocator.label("Access Key (Redacted)"), "super-secret-key-99");
        yield* play.type(
          HtmlLocator.label("Architecture Notes"),
          "Testing Effect UI Validation with Schema.Redacted.",
        );
        yield* play.click(
          HtmlLocator.role("checkbox", { name: /Enforce single-source OKLCH tokens/i }),
        );

        yield* play.click(HtmlLocator.role("button", { name: "Validate & Submit" }));
        yield* play
          .expect(Locator.testId("showcase-form-success"))
          .toHaveText(/Validated Ada Lovelace \(architect\) · ada@studio\.dev/);
        yield* play.expect(Locator.text("super-secret-key-99")).toBeAbsent();
      }).pipe(Effect.scoped, Effect.provide(makeShowcaseTestLayer({ auth: "unauthenticated" }))),
  );

  it.effect(
    "opens Cmd+K Command Palette via shortcut, filters inline Combobox, switches ThemePreset, and exercises overlays",
    () =>
      Effect.gen(function* () {
        const play = yield* HtmlPlay.fromCase(ShowcasePageCases.warmTactileGuest);

        // Open Command Palette via Cmd+K shortcut
        const prevented = yield* TestGlobalEvents.fire("document", "keydown", {
          key: "k",
          meta: true,
        });
        expect(prevented).toBe(true);
        yield* TestHost.settle;

        yield* play.expect(Locator.testId("showcase-command-palette")).toExist();
        yield* play.type(HtmlLocator.label("Command search"), "Neo");
        yield* play.click(HtmlLocator.role("option", { name: /Switch to Neo Brutalist/i }));

        yield* play.expect(Locator.testId("showcase-command-palette")).toBeAbsent();
        yield* play
          .expect(Locator.testId("active-preset-badge"))
          .toHaveText(/Preset: neo-brutalist/);
        yield* play
          .expect(Locator.testId("overlay-last-event"))
          .toHaveText(/Command: Switch to Neo Brutalist/);

        // Open Dialog & close it
        yield* play.click(HtmlLocator.role("button", { name: "Open Dialog" }));
        yield* play.expect(Locator.text("Studio Runtime Summary")).toExist();
        yield* play.click(HtmlLocator.role("button", { name: "Done" }));
        yield* play.expect(Locator.text("Studio Runtime Summary")).toBeAbsent();

        // Open AlertDialog & confirm destructive reset (triggers warning toast)
        yield* play.click(HtmlLocator.role("button", { name: "Alert Dialog" }));
        yield* play.expect(Locator.text("Clear local cache?")).toExist();
        yield* play.click(HtmlLocator.role("button", { name: "Confirm Reset" }));
        yield* play.expect(Locator.text("Cache Cleared")).toExist();

        // Switch Tabs to Architecture FAQ & toggle Accordion
        yield* play.click(HtmlLocator.role("tab", { name: "Architecture FAQ" }));
        yield* play
          .expect(Locator.text("Every component binds exclusively to Tailwind v4"))
          .toExist();
        yield* play.click(
          HtmlLocator.role("button", { name: /Why do overlays avoid z-50 portals/i }),
        );
        yield* play.expect(Locator.text("shared POPOVER_RESET utility classes")).toExist();
      }).pipe(Effect.scoped, Effect.provide(makeShowcaseTestLayer({ auth: "unauthenticated" }))),
  );

  it.effect(
    "interacts with SSR-native SVG chart metric switcher and synchronized Data Table rows",
    () =>
      Effect.gen(function* () {
        const play = yield* HtmlPlay.fromCase(ShowcasePageCases.warmTactileGuest);

        yield* play
          .expect(Locator.testId("chart-active-summary"))
          .toHaveText("Showcase (/showcase): 95 pts");

        // Switch metric to P95 Latency
        yield* play.click(HtmlLocator.role("button", { name: "P95 Latency" }));
        yield* play
          .expect(Locator.testId("chart-active-summary"))
          .toHaveText("Showcase (/showcase): 29 ms");

        // Select Tasks bar from chart route selector
        yield* play.click(
          HtmlLocator.role("button", { name: "Tasks" }).pipe(
            Locator.inside(HtmlLocator.role("group", { name: "Select chart route bar" })),
          ),
        );
        yield* play
          .expect(Locator.testId("chart-active-summary"))
          .toHaveText("Tasks (/tasks): 44 ms");
      }).pipe(Effect.scoped, Effect.provide(makeShowcaseTestLayer({ auth: "unauthenticated" }))),
  );

  it.effect(
    "operates DatePicker (effect/DateTime), OTPField (Schema.Redacted), Can RBAC admin gate, and Slider/Progress",
    () =>
      Effect.gen(function* () {
        const play = yield* HtmlPlay.fromCase(ShowcasePageCases.editorialSlateAdminDark);

        // Admin Can gate is unlocked
        yield* play.expect(Locator.text("Admin Scope Unlocked")).toExist();

        // Slider drives Progress readout
        yield* play.expect(Locator.testId("slider-readout")).toHaveText("68%");
        yield* play.keydown(
          HtmlLocator.role("slider", { name: "Worker pool allocation" }),
          "ArrowRight",
        );
        yield* play.expect(Locator.testId("slider-readout")).toHaveText("70%");

        // DatePicker updates UTC date badge
        yield* play.expect(Locator.testId("showcase-date-readout")).toHaveText("Jun 20, 2026");
        yield* play.click(HtmlLocator.role("button", { name: "Choose Date" }));
        yield* play.click(HtmlLocator.role("button", { name: /June 24, 2026/i }));
        yield* play.expect(Locator.testId("showcase-date-readout")).toHaveText("Jun 24, 2026");

        // OTPField fills all 6 digits cleanly
        yield* play.expect(Locator.testId("showcase-otp-status")).toHaveText("0/6 Digits");
        yield* play.type(HtmlLocator.role("textbox", { name: /1 of 6/ }), "1");
        yield* play.type(HtmlLocator.role("textbox", { name: /2 of 6/ }), "9");
        yield* play.type(HtmlLocator.role("textbox", { name: /3 of 6/ }), "4");
        yield* play.type(HtmlLocator.role("textbox", { name: /4 of 6/ }), "2");
        yield* play.type(HtmlLocator.role("textbox", { name: /5 of 6/ }), "0");
        yield* play.type(HtmlLocator.role("textbox", { name: /6 of 6/ }), "7");
        yield* play.expect(Locator.testId("showcase-otp-status")).toHaveText("6/6 Verified");
      }).pipe(
        Effect.scoped,
        Effect.provide(
          makeShowcaseTestLayer({
            auth: "admin",
            theme: { mode: "dark", preset: "editorial-slate", systemDark: false },
          }),
        ),
      ),
  );
});

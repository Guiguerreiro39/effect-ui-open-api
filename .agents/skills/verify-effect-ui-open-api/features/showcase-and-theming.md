# Showcase, Theming, & Workbench (`showcase-and-theming`)

Verifies the lazy-loaded public `/showcase` design-system gallery, runtime switching across all 3 `Theme Preset`s and color modes without FOUC, interactive `@effect/ui-kit` primitives, and isolated `/__workbench/` `Workbench Case` rendering across every preset.

## Sub-features

- `showcase-ssr-lazy`: `/showcase` serves HTTP `200` SSR HTML with `AppShell` and hydrates the lazy `ShowcasePage` chunk without errors.
- `theme-preset-switching`: `ThemeSwitcher` updates `document.documentElement[data-theme]` across `warm-tactile`, `editorial-slate`, and `neo-brutalist`, plus `light`/`dark`/`system` modes persisted in `localStorage`.
- `catalog-interactivity`: Tactile buttons, toggles, slider, chart metric selector, OTP (`Schema.Redacted`), overlays (`Dialog`, `Drawer`, `Popover`, `Command` `Cmd+K`), and form validation work interactively.
- `workbench-three-presets`: `/__workbench/` renders exported `Workbench Case`s (`AppShellCases`, `SignInFormCases`, `ProfileCardCases`, `TasksWorkspaceCases`, `FilesWorkspaceCases`, `ShowcasePageCases`) cleanly under all 3 `Theme Preset`s.

## How to get to it (user POV)

- Open `http://127.0.0.1:3000/showcase` directly (public route, no login required) or click **Showcase** in the top navigation bar.
- Open the header theme menu via the button labeled `Theme settings`.
- In Stage A dev mode, open `http://127.0.0.1:3000/__workbench/` to inspect isolated `Workbench Case`s.

## Driving it with Stage A (Browser + DevTools MCP) & Stage B

Preconditions: Stage A running on `:3000` with MCP on `:4774`.

- **SSR & hydration**: Fetch `curl -fsS http://127.0.0.1:3000/showcase | grep -q "Design System Showcase"`. Navigate browser to `/showcase`, then call MCP `list_instances` and assert `ThemeProvider` and `ShowcasePage` are mounted with `count_entries` showing `Failed === 0`.
- **Theme preset & mode cycle**: Click button `Theme settings`. Select `Editorial Slate`, assert `<html data-theme="editorial-slate">`. Repeat for `Neo-Brutalist` (`data-theme="neo-brutalist"`), `Warm Tactile` (`data-theme="warm-tactile"`), and `Dark` (`html.dark`). Reload page and assert persisted theme applies immediately before hydration (zero FOUC).
- **Interactive showcase controls**:
  - Trigger a tactile action button and assert `[data-testid="tactile-last-action"]` updates.
  - Adjust `[aria-label="Worker pool allocation"]` and assert `[data-testid="slider-readout"]` reflects the new value.
  - Enter a 6-digit code in `[aria-label="Studio verification code"]` and assert `[data-testid="showcase-otp-status"]` updates; call MCP `get_entry` on the latest `OtpWidgetLeaf` update and assert the secret field renders as `{ "~redacted": true }`.
  - Press `Meta+K` (or `Control+K`) to open the `Command` palette and press `Escape` to dismiss.
- **Workbench 3-preset sweep (Stage A)**: Open `http://127.0.0.1:3000/__workbench/`. Visit `ShowcasePageCases`, `AppShellCases`, `TasksWorkspaceCases`, and `FilesWorkspaceCases` across `warm-tactile`, `editorial-slate`, and `neo-brutalist` (setting `document.documentElement.setAttribute("data-theme", preset)`), confirming `find_instances` resolves mounted `@effect/ui` components and zero layout clipping or console errors occur. Save screenshots to `.verification/showcase-*.png`.
- **Stage B parity**: Against `node dist/server/index.js` on `:3000`, verify `GET /showcase` returns `200`, `<!doctype html>`, and `cache-control: private, no-store`, and confirm `/__workbench/` is not served as a dev workbench (returns app `404` HTML).

## Gotchas

- `ShowcasePage` is wrapped in `Component.lazy`; wait for the lazy chunk to resolve (or use MCP `list_instances`) before interacting with deep sections.
- `FormsValidationSection` and `OtpWidgetLeaf` hold `Schema.Redacted` fields, so `@effect/ui` intentionally defers their hydration to the client; seeing the `@effect/ui` redacted-deferral log on SSR is expected and not an error.

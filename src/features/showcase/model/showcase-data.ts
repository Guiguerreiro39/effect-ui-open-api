import * as Validation from "@effect/ui/Validation";
import * as Schema from "effect/Schema";
import type { ThemeMode, ThemePreset } from "#shared/lib/theme";

export const ShowcaseRoleSchema = Schema.Literals([
  "architect",
  "designer",
  "engineer",
  "operator",
]);
export type ShowcaseRole = typeof ShowcaseRoleSchema.Type;

export const SHOWCASE_ROLE_ITEMS: ReadonlyArray<{
  readonly value: ShowcaseRole;
  readonly label: string;
}> = [
  { value: "architect", label: "Systems Architect" },
  { value: "designer", label: "Design Engineer" },
  { value: "engineer", label: "Product Engineer" },
  { value: "operator", label: "Platform Operator" },
];

export const ShowcaseFeedbackValidation = Validation.make(
  {
    fullName: {
      required: "Full name is required",
      rules: [Validation.Rule.minLength(2, "Enter at least 2 characters")],
    },
    email: {
      required: "Work email is required",
      rules: [Validation.Rule.email("Enter a valid email address")],
    },
    role: {
      required: "Select a studio role",
    },
    accessKey: {
      value: Schema.Redacted(Schema.String),
      required: "Studio access key is required",
      rules: [
        Validation.Rule.fromSchema(
          Schema.Redacted(Schema.String.check(Schema.isMinLength(8))),
          "Access key must be at least 8 characters",
        ),
      ],
    },
    notes: {
      required: "Include a brief implementation note",
      rules: [Validation.Rule.minLength(10, "Provide at least 10 characters")],
    },
    acceptPolicy: {
      value: Schema.Boolean,
      isEmpty: (checked) => !checked,
      required: "Confirm the token-hygiene contract before submitting",
    },
    liveTelemetry: {
      value: Schema.Boolean,
    },
  },
  { mode: "onBlur" },
);

export const ShowcaseFeedbackPayloadSchema = Schema.Struct({
  fullName: Schema.String,
  email: Schema.String,
  role: ShowcaseRoleSchema,
  notes: Schema.String,
  acceptPolicy: Schema.Boolean,
  liveTelemetry: Schema.Boolean,
});
export type ShowcaseFeedbackPayload = typeof ShowcaseFeedbackPayloadSchema.Type;

export interface TokenSwatch {
  readonly token: string;
  readonly label: string;
  readonly bgClass: string;
  readonly textClass: string;
  readonly borderClass?: string | undefined;
}

export const SURFACE_SWATCHES: ReadonlyArray<TokenSwatch> = [
  {
    token: "--surface-container-lowest",
    label: "Lowest",
    bgClass: "bg-surface-container-lowest",
    textClass: "text-on-surface",
    borderClass: "border-outline-variant/60",
  },
  {
    token: "--surface-container-low",
    label: "Low",
    bgClass: "bg-surface-container-low",
    textClass: "text-on-surface",
    borderClass: "border-outline-variant/50",
  },
  {
    token: "--surface-container",
    label: "Container",
    bgClass: "bg-surface-container",
    textClass: "text-on-surface",
    borderClass: "border-outline-variant/50",
  },
  {
    token: "--surface-container-high",
    label: "High",
    bgClass: "bg-surface-container-high",
    textClass: "text-on-surface",
    borderClass: "border-outline-variant/50",
  },
  {
    token: "--surface-container-highest",
    label: "Highest",
    bgClass: "bg-surface-container-highest",
    textClass: "text-on-surface",
    borderClass: "border-outline-variant/50",
  },
  {
    token: "--inverse-surface",
    label: "Inverse",
    bgClass: "bg-inverse-surface",
    textClass: "text-inverse-on-surface",
    borderClass: "border-transparent",
  },
];

export const BRAND_SWATCHES: ReadonlyArray<TokenSwatch> = [
  {
    token: "--primary",
    label: "Primary",
    bgClass: "bg-primary",
    textClass: "text-primary-foreground",
  },
  {
    token: "--primary-container",
    label: "Primary Container",
    bgClass: "bg-primary-container",
    textClass: "text-on-primary-container",
  },
  {
    token: "--secondary",
    label: "Secondary",
    bgClass: "bg-secondary",
    textClass: "text-secondary-foreground",
  },
  {
    token: "--secondary-container",
    label: "Secondary Container",
    bgClass: "bg-secondary-container",
    textClass: "text-on-secondary-container",
  },
  {
    token: "--tertiary",
    label: "Tertiary",
    bgClass: "bg-tertiary",
    textClass: "text-tertiary-foreground",
  },
  {
    token: "--tertiary-fixed",
    label: "Tertiary Fixed",
    bgClass: "bg-tertiary-fixed",
    textClass: "text-on-tertiary-container",
  },
];

export interface StatusSwatch {
  readonly kind: "success" | "info" | "warning" | "destructive";
  readonly label: string;
  readonly token: string;
  readonly containerClass: string;
  readonly solidClass: string;
}

export const STATUS_SWATCHES: ReadonlyArray<StatusSwatch> = [
  {
    kind: "success",
    label: "Success",
    token: "--success-container",
    containerClass: "bg-success-container text-on-success-container border-success/30",
    solidClass: "bg-success text-success-foreground",
  },
  {
    kind: "info",
    label: "Info",
    token: "--info-container",
    containerClass: "bg-info-container text-on-info-container border-info/30",
    solidClass: "bg-info text-info-foreground",
  },
  {
    kind: "warning",
    label: "Warning",
    token: "--warning-container",
    containerClass: "bg-warning-container text-on-warning-container border-warning/30",
    solidClass: "bg-warning text-warning-foreground",
  },
  {
    kind: "destructive",
    label: "Destructive",
    token: "--destructive-container",
    containerClass: "bg-destructive-container text-on-destructive-container border-destructive/30",
    solidClass: "bg-destructive text-destructive-foreground",
  },
];

export const CHART_SWATCHES: ReadonlyArray<{
  readonly token: string;
  readonly label: string;
  readonly bgClass: string;
}> = [
  { token: "--chart-1", label: "Chart 1", bgClass: "bg-chart-1" },
  { token: "--chart-2", label: "Chart 2", bgClass: "bg-chart-2" },
  { token: "--chart-3", label: "Chart 3", bgClass: "bg-chart-3" },
  { token: "--chart-4", label: "Chart 4", bgClass: "bg-chart-4" },
  { token: "--chart-5", label: "Chart 5", bgClass: "bg-chart-5" },
];

export interface TypographySpecimen {
  readonly utility: string;
  readonly sample: string;
  readonly meta: string;
  readonly className: string;
}

export const TYPOGRAPHY_SPECIMENS: ReadonlyArray<TypographySpecimen> = [
  {
    utility: "text-display-lg",
    sample: "Warm Tactile Studio",
    meta: "48px / 700 / -0.02em",
    className: "text-display-lg font-display text-foreground",
  },
  {
    utility: "text-headline-lg",
    sample: "Zero-React Effect UI Runtime",
    meta: "32px / 700 / 40px",
    className: "text-headline-lg font-display text-foreground",
  },
  {
    utility: "text-headline-md",
    sample: "Single-Source OKLCH Tokens",
    meta: "24px / 600 / 32px",
    className: "text-headline-md font-display text-foreground",
  },
  {
    utility: "text-body-lg",
    sample: "Readable body cadence designed for long engineering sessions.",
    meta: "18px / 500 / 28px",
    className: "text-body-lg text-on-surface",
  },
  {
    utility: "text-body-sm",
    sample: "Secondary descriptions stay crisp across light and dark presets.",
    meta: "14px / 400 / 20px",
    className: "text-body-sm text-on-surface-variant",
  },
  {
    utility: "text-label-sm",
    sample: "UPPERCASE METADATA & TABLE HEADERS",
    meta: "12px / 700 / +0.05em",
    className: "text-label-sm uppercase text-on-surface-variant",
  },
];

export interface ShowcaseCommandItem {
  readonly value: string;
  readonly label: string;
  readonly group: string;
  readonly shortcut?: string | undefined;
  readonly preset?: ThemePreset | undefined;
  readonly mode?: ThemeMode | undefined;
  readonly toastType?: "success" | "info" | "warning" | "error" | undefined;
}

export const SHOWCASE_COMMAND_ITEMS: ReadonlyArray<ShowcaseCommandItem> = [
  {
    value: "preset:warm-tactile",
    label: "Switch to Warm Tactile Studio",
    group: "Theme Presets",
    shortcut: "1",
    preset: "warm-tactile",
  },
  {
    value: "preset:editorial-slate",
    label: "Switch to Editorial Slate",
    group: "Theme Presets",
    shortcut: "2",
    preset: "editorial-slate",
  },
  {
    value: "preset:neo-brutalist",
    label: "Switch to Neo Brutalist",
    group: "Theme Presets",
    shortcut: "3",
    preset: "neo-brutalist",
  },
  {
    value: "mode:light",
    label: "Set Appearance to Light Mode",
    group: "Appearance",
    mode: "light",
  },
  {
    value: "mode:dark",
    label: "Set Appearance to Dark Mode",
    group: "Appearance",
    mode: "dark",
  },
  {
    value: "mode:system",
    label: "Follow System Appearance",
    group: "Appearance",
    mode: "system",
  },
  {
    value: "toast:success",
    label: "Dispatch Success Toast",
    group: "Quick Actions",
    toastType: "success",
  },
  {
    value: "toast:info",
    label: "Dispatch Info Toast",
    group: "Quick Actions",
    toastType: "info",
  },
];

export interface ShowcaseFaqItem {
  readonly id: string;
  readonly question: string;
  readonly answer: string;
}

export const SHOWCASE_FAQ_ITEMS: ReadonlyArray<ShowcaseFaqItem> = [
  {
    id: "single-source",
    question: "How does a single theme.css change restyle all 42 modules?",
    answer:
      "Every component binds exclusively to Tailwind v4 semantic utilities mapped in @theme inline. Switching data-theme or .dark swaps Layer 1 OKLCH variables, font families, border-radius seeds, and tactile shadow vectors simultaneously with zero component overrides.",
  },
  {
    id: "top-layer",
    question: "Why do overlays avoid z-50 portals in Effect UI?",
    answer:
      "Menus, Selects, Popovers, Tooltips, DatePickers, Command dialogs, and Toasts render in the browser's native top layer via manual popovers with shared POPOVER_RESET utility classes, eliminating stacking-context bugs.",
  },
  {
    id: "redacted",
    question: "How are passwords and OTP codes kept out of SSR state and DevTools?",
    answer:
      "Secret fields use Effect's Schema.Redacted(Schema.String) inside leaf components. Effect UI omits redacted values from serialized hydration state and emits safe redacted placeholders in DevTools message logs.",
  },
];

export const ChartMetricSchema = Schema.Literals(["throughput", "latency", "hydration"]);
export type ChartMetric = typeof ChartMetricSchema.Type;

export interface ShowcaseChartDatum {
  readonly id: string;
  readonly route: string;
  readonly label: string;
  readonly throughput: number;
  readonly latency: number;
  readonly hydration: number;
  readonly status: "healthy" | "optimal" | "guarded";
  readonly fillClass: string;
  readonly strokeClass: string;
  readonly dotBgClass: string;
  readonly bundleKb: string;
}

export const SHOWCASE_CHART_DATA: ReadonlyArray<ShowcaseChartDatum> = [
  {
    id: "home",
    route: "/",
    label: "Home",
    throughput: 92,
    latency: 38,
    hydration: 98,
    status: "optimal",
    fillClass: "fill-chart-1",
    strokeClass: "stroke-chart-1",
    dotBgClass: "bg-chart-1",
    bundleKb: "18.4 KB",
  },
  {
    id: "tasks",
    route: "/tasks",
    label: "Tasks",
    throughput: 86,
    latency: 44,
    hydration: 95,
    status: "healthy",
    fillClass: "fill-chart-2",
    strokeClass: "stroke-chart-2",
    dotBgClass: "bg-chart-2",
    bundleKb: "24.1 KB",
  },
  {
    id: "files",
    route: "/files",
    label: "Files",
    throughput: 74,
    latency: 61,
    hydration: 93,
    status: "healthy",
    fillClass: "fill-chart-3",
    strokeClass: "stroke-chart-3",
    dotBgClass: "bg-chart-3",
    bundleKb: "22.8 KB",
  },
  {
    id: "showcase",
    route: "/showcase",
    label: "Showcase",
    throughput: 95,
    latency: 29,
    hydration: 99,
    status: "optimal",
    fillClass: "fill-chart-4",
    strokeClass: "stroke-chart-4",
    dotBgClass: "bg-chart-4",
    bundleKb: "Lazy chunk",
  },
  {
    id: "login",
    route: "/login",
    label: "Login",
    throughput: 81,
    latency: 34,
    hydration: 97,
    status: "guarded",
    fillClass: "fill-chart-5",
    strokeClass: "stroke-chart-5",
    dotBgClass: "bg-chart-5",
    bundleKb: "14.2 KB",
  },
];

export const CHART_METRIC_META: Record<
  ChartMetric,
  { readonly label: string; readonly unit: string; readonly description: string }
> = {
  throughput: {
    label: "Throughput Score",
    unit: "pts",
    description: "Normalized concurrent SSR render score per route (0–100).",
  },
  latency: {
    label: "P95 Latency",
    unit: "ms",
    description: "Server-to-hydrated interactive latency budget in milliseconds.",
  },
  hydration: {
    label: "DOM Adoption",
    unit: "%",
    description: "Percentage of server-rendered DOM nodes adopted in place.",
  },
};

export function chartValueFor(datum: ShowcaseChartDatum, metric: ChartMetric): number {
  switch (metric) {
    case "throughput":
      return datum.throughput;
    case "latency":
      return datum.latency;
    case "hydration":
      return datum.hydration;
  }
}

export const SHOWCASE_TODAY_ISO = "2026-06-15T00:00:00Z";
export const SHOWCASE_DEFAULT_DATE_ISO = "2026-06-20T00:00:00Z";
export const SHOWCASE_DEFAULT_MONTH_ISO = "2026-06-01T00:00:00Z";

export interface ShowcaseMember {
  readonly id: string;
  readonly name: string;
  readonly role: string;
  readonly initials: string;
}

export const SHOWCASE_TEAM_MEMBERS: ReadonlyArray<ShowcaseMember> = [
  { id: "ada", name: "Ada Lovelace", role: "Runtime Lead", initials: "AL" },
  { id: "grace", name: "Grace Hopper", role: "Compiler Architect", initials: "GH" },
  { id: "alan", name: "Alan Turing", role: "Type Systems", initials: "AT" },
];

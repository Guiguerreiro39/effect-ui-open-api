import { cn } from "#shared/lib/cn";

export function cardClass(className?: string): string {
  return cn(
    "rounded-2xl border border-outline-variant/40 bg-card text-card-foreground shadow-tactile",
    className,
  );
}

export function cardHeaderClass(className?: string): string {
  return cn("flex flex-col gap-1.5 p-6 pb-4", className);
}

export function cardTitleClass(className?: string): string {
  return cn("text-headline-md font-display text-foreground text-balance", className);
}

export function cardDescriptionClass(className?: string): string {
  return cn("text-body-sm text-on-surface-variant text-pretty", className);
}

export function cardContentClass(className?: string): string {
  return cn("p-6 pt-0", className);
}

export function cardFooterClass(className?: string): string {
  return cn("flex items-center gap-3 p-6 pt-0", className);
}

import { cn } from "#shared/lib/cn";

export function labelClass(className?: string): string {
  return cn(
    "inline-flex items-center gap-1 text-sm font-semibold leading-none text-foreground select-none",
    "data-invalid:text-destructive data-disabled:cursor-not-allowed data-disabled:opacity-60",
    className,
  );
}

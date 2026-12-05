import { cn } from "#shared/lib/cn";

export function tableContainerClass(className?: string): string {
  return cn(
    "relative w-full overflow-x-auto rounded-2xl border border-outline-variant/40 bg-card text-card-foreground shadow-tactile",
    className,
  );
}

export function tableClass(className?: string): string {
  return cn("w-full caption-bottom border-collapse text-body-sm", className);
}

export function tableHeaderClass(className?: string): string {
  return cn("bg-surface-container-high/70 border-b border-outline-variant/40", className);
}

export function tableBodyClass(className?: string): string {
  return cn("divide-y divide-outline-variant/30", className);
}

export function tableRowClass(className?: string): string {
  return cn(
    "transition-[background-color] duration-150 motion-reduce:transition-none hover:bg-surface-container-low/75",
    className,
  );
}

export function tableHeadClass(className?: string): string {
  return cn(
    "h-11 px-4 text-left align-middle text-label-sm uppercase tracking-wider text-on-surface-variant whitespace-nowrap",
    className,
  );
}

export function tableCellClass(className?: string): string {
  return cn("px-4 py-3.5 align-middle text-foreground", className);
}

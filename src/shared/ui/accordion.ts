import * as KitAccordion from "@effect/ui-kit/Accordion";
import { cn } from "#shared/lib/cn";

export const Accordion = KitAccordion.Accordion;
export const AccordionItem = KitAccordion.AccordionItem;
export const AccordionProps = KitAccordion.AccordionProps;
export const AccordionItemProps = KitAccordion.AccordionItemProps;
export const AccordionEvents = KitAccordion.AccordionEvents;
export const AccordionItemEvents = KitAccordion.AccordionItemEvents;

export function accordionRootClass(className?: string): string {
  return cn(
    "divide-y divide-outline-variant/40 rounded-2xl border border-outline-variant/40 bg-card text-card-foreground shadow-tactile overflow-hidden",
    className,
  );
}

export function accordionItemClass(className?: string): string {
  return cn("bg-card data-disabled:opacity-50", className);
}

export function accordionHeaderClass(className?: string): string {
  return cn("flex", className);
}

export function accordionTriggerClass(className?: string): string {
  return cn(
    "group flex flex-1 cursor-pointer items-center justify-between gap-3 px-5 py-4 text-left text-sm font-semibold text-foreground select-none",
    "transition-[background-color,color] duration-150 motion-reduce:transition-none",
    "hover:bg-surface-container-low/80 focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-inset focus-visible:ring-ring/35",
    "data-open:text-primary data-disabled:pointer-events-none data-disabled:opacity-50",
    className,
  );
}

export function accordionPanelClass(className?: string): string {
  return cn(
    "h-(--accordion-panel-height) overflow-hidden text-body-sm text-on-surface-variant",
    "transition-[height,opacity] duration-200 motion-reduce:transition-none",
    "data-starting-style:h-0 data-starting-style:opacity-0 data-ending-style:h-0 data-ending-style:opacity-0",
    className,
  );
}

export function accordionContentClass(className?: string): string {
  return cn("px-5 pb-4 pt-0.5 leading-relaxed text-pretty", className);
}

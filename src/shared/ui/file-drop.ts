import * as KitFileDrop from "@effect/ui-kit/FileDrop";
import { cn } from "#shared/lib/cn";

export const FileDrop = KitFileDrop.FileDrop;
export const FileDropEvents = KitFileDrop.FileDropEvents;
export const FileDropProps = KitFileDrop.FileDropProps;
export const FileDropRejectReason = KitFileDrop.FileDropRejectReason;
export type FileDropRejectReason = KitFileDrop.FileDropRejectReason;

/**
 * Styled dropzone surface following `DESIGN.md` dropzone tokens and `@effect/ui-kit`
 * boolean presence selectors (`data-drag-over:`, `data-disabled:`).
 */
export function fileDropRootClass(className?: string): string {
  return cn(
    "group relative flex flex-col items-center justify-center gap-3 rounded-2xl border-2 border-dashed border-outline-variant/60 bg-surface-container-low px-6 py-8 text-center",
    "transition-[border-color,background-color,box-shadow] duration-150 motion-reduce:transition-none",
    "hover:border-primary hover:bg-surface-container",
    "data-drag-over:border-primary data-drag-over:bg-primary-fixed/25 data-drag-over:shadow-tactile",
    "data-disabled:pointer-events-none data-disabled:opacity-60",
    className,
  );
}

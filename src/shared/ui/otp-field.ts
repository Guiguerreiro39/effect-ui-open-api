import * as KitOTPField from "@effect/ui-kit/OTPField";
import { cn } from "#shared/lib/cn";

export const OTPField = KitOTPField.OTPField;
export const OTPFieldProps = KitOTPField.OTPFieldProps;
export const OTPFieldEvents = KitOTPField.OTPFieldEvents;
export type OTPFieldValidationType = KitOTPField.OTPFieldValidationType;
export type OTPFieldInputMode = KitOTPField.OTPFieldInputMode;

export function otpFieldRootClass(className?: string): string {
  return cn("inline-flex items-center gap-2 data-disabled:opacity-50", className);
}

export function otpFieldSlotClass(className?: string): string {
  return cn(
    "size-11 rounded-xl border border-input bg-surface-container-lowest text-center font-mono text-base font-bold tabular-nums text-foreground shadow-(--inset-shadow-input)",
    "transition-[border-color,box-shadow,background-color] duration-150 motion-reduce:transition-none",
    "focus-visible:outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/30",
    "data-filled:border-primary/70 data-complete:border-secondary data-complete:bg-secondary-container/35",
    "data-disabled:cursor-not-allowed data-disabled:opacity-50",
    className,
  );
}

export function otpFieldSeparatorClass(className?: string): string {
  return cn("text-on-surface-variant font-mono text-sm select-none", className);
}

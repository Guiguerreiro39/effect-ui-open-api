import * as KitAvatar from "@effect/ui-kit/Avatar";
import { cn } from "#shared/lib/cn";

export const Avatar = KitAvatar.Avatar;
export type AvatarProps = KitAvatar.AvatarProps;

export function avatarRootClass(className?: string): string {
  return cn(
    "relative inline-flex size-8 shrink-0 items-center justify-center overflow-hidden rounded-full border border-outline-variant/60 bg-primary-fixed text-primary font-display text-xs font-bold select-none",
    className,
  );
}

export function avatarImageClass(className?: string): string {
  return cn("size-full object-cover", className);
}

export function avatarFallbackClass(className?: string): string {
  return cn("inline-flex size-full items-center justify-center uppercase", className);
}

export function getInitials(name: string | null | undefined, fallback = "U"): string {
  if (typeof name !== "string") {
    return fallback;
  }
  const parts = name
    .trim()
    .split(/\s+/)
    .filter((segment) => segment.length > 0);
  if (parts.length === 0) {
    return fallback;
  }
  const first = parts[0]?.[0] ?? "";
  const second = parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? "") : (parts[0]?.[1] ?? "");
  return `${first}${second}`.toUpperCase() || fallback;
}

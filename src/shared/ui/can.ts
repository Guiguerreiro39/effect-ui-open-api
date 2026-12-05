import type * as View from "@effect/ui/View";
import {
  canAccessResource,
  hasPermission,
  type RbacPermissionMap,
  type RbacUser,
  type ScopedResource,
  type ScopedResourceAction,
} from "#shared/auth/rbac";

export interface CanSessionSource {
  readonly reads: {
    readonly session: {
      readonly user?: RbacUser | null | undefined;
      readonly session?: { readonly user: RbacUser } | null | undefined;
    };
  };
}

export type CanPolicyCheck =
  | {
      readonly permission: RbacPermissionMap;
      readonly resource?: undefined;
    }
  | {
      readonly [R in ScopedResource]: {
        readonly resource: R;
        readonly action: ScopedResourceAction<R>;
        readonly ownerId?: string | null | undefined;
        readonly permission?: undefined;
      };
    }[ScopedResource];

export type CanOptions<Msg, R = never> = CanPolicyCheck & {
  readonly user?: RbacUser | null | undefined;
  readonly children: View.Input<Msg, R> | (() => View.Input<Msg, R>);
  readonly fallback?: View.Input<Msg, R> | (() => View.Input<Msg, R>) | undefined;
};

function resolveViewInput<Msg, R>(
  input: View.Input<Msg, R> | (() => View.Input<Msg, R>) | undefined,
): View.Input<Msg, R> | undefined {
  if (typeof input === "function") {
    return input();
  }
  return input;
}

function resolveCanUser(
  h: CanSessionSource,
  override: RbacUser | null | undefined,
  hasOverride: boolean,
): RbacUser | null {
  if (hasOverride) {
    return override ?? null;
  }
  return h.reads.session.user ?? h.reads.session.session?.user ?? null;
}

/**
 * Pure stateless RBAC view helper (`ADR-0003`).
 * Consumes `h.reads.session.user` from `SessionProvider` without introducing a stateful
 * `Html.component` boundary, preserving parent `Msg`/`R` inference inside lists, tables,
 * and action bars. Fails closed on missing, null, or unknown roles.
 */
export function Can<Msg, R = never>(
  h: CanSessionSource,
  options: CanOptions<Msg, R>,
): View.Input<Msg, R> | undefined {
  const user = resolveCanUser(h, options.user, "user" in options);

  const allowed =
    options.permission !== undefined
      ? hasPermission(user, options.permission)
      : canAccessResource(
          user,
          { resource: options.resource, ownerId: options.ownerId },
          options.action as never,
        );

  return allowed ? resolveViewInput(options.children) : resolveViewInput(options.fallback);
}

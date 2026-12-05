import * as Validation from "@effect/ui/Validation";
import * as Redacted from "effect/Redacted";
import * as Schema from "effect/Schema";

export const SignInValidation = Validation.make(
  {
    email: {
      required: "Email is required",
      rules: [Validation.Rule.email("Enter a valid email address")],
    },
    password: {
      value: Schema.Redacted(Schema.String),
      required: "Password is required",
    },
  },
  { mode: "onBlur" },
);

export const SignUpValidation = Validation.make(
  {
    name: {
      required: "Full name is required",
      rules: [Validation.Rule.minLength(2, "Name must be at least 2 characters")],
    },
    email: {
      required: "Email is required",
      rules: [Validation.Rule.email("Enter a valid email address")],
    },
    password: {
      value: Schema.Redacted(Schema.String),
      required: "Password is required",
      rules: [
        [
          (password) => Redacted.value(password).length >= 8,
          "Password must be at least 8 characters",
        ],
      ],
    },
  },
  { mode: "onBlur" },
);

export const ProfileValidation = Validation.make(
  {
    name: {
      required: "Display name is required",
      rules: [
        [(value) => value.trim().length >= 1, "Display name is required"],
        [
          (value) => [...value.trim()].length <= 200,
          "Display name must be 200 characters or fewer",
        ],
      ],
    },
    image: {
      rules: [
        [
          (value) => value.trim().length === 0 || [...value.trim()].length <= 2048,
          "Avatar URL must be 2048 characters or fewer",
        ],
      ],
    },
  },
  { mode: "onBlur" },
);

export interface NormalizedProfilePayload {
  readonly name: string;
  readonly image: string | null;
}

/**
 * Normalizes `ProfileCard` form values for `PATCH /api/v1/me` (`ADR-0010`):
 * trims `name` and maps blank or whitespace-only `image` strings to `null`
 * so the API's `minLength: 1 | null` schema never rejects cleared avatars with `422`.
 */
export function normalizeProfilePayload(values: {
  readonly name: string;
  readonly image: string;
}): NormalizedProfilePayload {
  const trimmedImage = values.image.trim();
  return {
    name: values.name.trim(),
    image: trimmedImage.length > 0 ? trimmedImage : null,
  };
}

/**
 * Normalizes a Better Auth user role string to `hono-open-api`'s two canonical roles
 * (`"admin" | "user"`, never `"viewer"`).
 */
export function normalizeDisplayRole(role: string | null | undefined): "admin" | "user" {
  return role === "admin" ? "admin" : "user";
}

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

/**
 * Normalizes a Better Auth user role string to `hono-open-api`'s two canonical roles
 * (`"admin" | "user"`, never `"viewer"`).
 */
export function normalizeDisplayRole(role: string | null | undefined): "admin" | "user" {
  return role === "admin" ? "admin" : "user";
}

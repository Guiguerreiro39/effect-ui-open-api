import * as Validation from "@effect/ui/Validation";

/**
 * Host-agnostic form validation for creating a task (`ADR-0005`, `ADR-0010`):
 * matches `hono-open-api`'s `CreateTaskSchema` (`name`: trimmed 1..500 code points).
 */
export const CreateTaskValidation = Validation.make(
  {
    name: {
      required: "Task name is required",
      rules: [
        [(value) => value.trim().length >= 1, "Task name is required"],
        [(value) => [...value.trim()].length <= 500, "Task name must be 500 characters or fewer"],
      ],
    },
  },
  { mode: "onBlur" },
);

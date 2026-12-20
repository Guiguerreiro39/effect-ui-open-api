import { defineConfig } from "vitest/config";

const SERVER_TEST_FILES = [
  "src/app/server.contract.test.ts",
  "src/test/verify-harness.server.test.ts",
];

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: "unit",
          environment: "node",
          testTimeout: 30_000,
          sequence: {
            concurrent: true,
          },
          setupFiles: ["./src/test/setup.ts"],
          include: ["src/**/*.test.ts"],
          exclude: [...SERVER_TEST_FILES, "**/node_modules/**", "**/dist/**"],
        },
      },
      {
        test: {
          name: "server",
          environment: "node",
          testTimeout: 30_000,
          setupFiles: ["./src/test/setup.ts"],
          include: SERVER_TEST_FILES,
        },
      },
    ],
  },
});

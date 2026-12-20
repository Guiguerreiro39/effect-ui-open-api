import tailwindcss from "@tailwindcss/vite";
import { defineConfig, type PluginOption, type UserConfig } from "vite";

function parseOptionalPort(raw: string | undefined): number | undefined {
  if (raw === undefined || raw.trim() === "") {
    return undefined;
  }
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 65535) {
    return undefined;
  }
  return parsed;
}

export default defineConfig(async ({ command, isSsrBuild }) => {
  const plugins: Array<PluginOption> = [tailwindcss()];

  if (command === "serve") {
    const [{ plugin: htmlServer }, DevToolsVite] = await Promise.all([
      import("@effect/ui/html/HtmlServerVite"),
      import("@effect/ui-devtools/node/DevToolsVite"),
    ]);
    const devtoolsPort = parseOptionalPort(process.env.DEVTOOLS_PORT);

    plugins.push(
      htmlServer({
        entry: "/src/app/entry-dev.ts",
      }),
      DevToolsVite.plugin({
        ...(devtoolsPort !== undefined ? { port: devtoolsPort } : {}),
        dispatch: true,
        fields: ["requestId", "taskId", "uploadId"],
        workbench: {
          cases: "/src/**/*.cases.ts",
          setup: "/src/styles/index.css",
        },
      }),
    );
  }

  const config: UserConfig = {
    server: {
      port: 3000,
    },
    build: {
      outDir: isSsrBuild ? "dist/server" : "dist/client",
      sourcemap: "hidden",
      ...(isSsrBuild
        ? {
            rolldownOptions: {
              output: {
                entryFileNames: "index.js",
              },
            },
          }
        : {}),
    },
    ssr: {
      noExternal: [/^@effect\/ui/],
    },
    plugins,
  };

  return config;
});

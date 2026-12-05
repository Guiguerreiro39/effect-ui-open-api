import tailwindcss from "@tailwindcss/vite";
import { defineConfig, type PluginOption, type UserConfig } from "vite";

export default defineConfig(async ({ command, isSsrBuild }) => {
  const plugins: Array<PluginOption> = [tailwindcss()];

  if (command === "serve") {
    const [{ plugin: htmlServer }, DevToolsVite] = await Promise.all([
      import("@effect/ui/html/HtmlServerVite"),
      import("@effect/ui-devtools/node/DevToolsVite"),
    ]);

    plugins.push(
      htmlServer({
        entry: "/src/app/entry-dev.ts",
      }),
      DevToolsVite.plugin({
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

#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const sha = process.argv[2];

if (!sha || !/^[0-9a-f]{7}$/i.test(sha)) {
  console.error("Usage: pnpm upgrade:effect-ui <7-char-hex-sha>");
  console.error("Example: pnpm upgrade:effect-ui 6679263");
  process.exit(1);
}

const normalizedSha = sha.toLowerCase();
const packageJsonPath = resolve(process.cwd(), "package.json");
const pkg = JSON.parse(readFileSync(packageJsonPath, "utf8"));

const baseUrl = "https://pkg.pr.new/Effect-TS/ui";

const dependencyUpdates = [
  ["dependencies", "@effect/ui"],
  ["dependencies", "@effect/ui-kit"],
  ["devDependencies", "@effect/ui-devtools"],
];

for (const [section, name] of dependencyUpdates) {
  if (!pkg[section] || !(name in pkg[section])) {
    console.error(`Expected ${name} in package.json.${section}`);
    process.exit(1);
  }
  pkg[section][name] = `${baseUrl}/${name}@${normalizedSha}`;
}

writeFileSync(packageJsonPath, `${JSON.stringify(pkg, null, 2)}\n`, "utf8");
console.log(`Pinned @effect/ui, @effect/ui-kit, and @effect/ui-devtools to ${normalizedSha}.`);

execFileSync("pnpm", ["install"], { stdio: "inherit" });

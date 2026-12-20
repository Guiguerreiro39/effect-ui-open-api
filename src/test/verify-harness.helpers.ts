import { spawn } from "node:child_process";
import { resolve } from "node:path";

export const ROOT = process.cwd();
export const VERIFY_SCRIPT = resolve(ROOT, ".agents/skills/verify-effect-ui-open-api/verify.sh");

export function isProcessGroupAlive(pgid: number): boolean {
  try {
    process.kill(-pgid, 0);
    return true;
  } catch {
    return false;
  }
}

export async function runVerifyAsync(
  args: ReadonlyArray<string>,
  env: NodeJS.ProcessEnv,
): Promise<{ readonly status: number | null; readonly stdout: string; readonly stderr: string }> {
  return await new Promise((resolvePromise, rejectPromise) => {
    const child = spawn("/bin/bash", [VERIFY_SCRIPT, ...args], { env });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => {
      stdout += String(chunk);
    });
    child.stderr.on("data", (chunk) => {
      stderr += String(chunk);
    });
    child.once("error", rejectPromise);
    child.once("close", (status) => {
      resolvePromise({ status, stdout, stderr });
    });
  });
}

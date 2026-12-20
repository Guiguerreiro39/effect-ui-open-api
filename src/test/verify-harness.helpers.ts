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

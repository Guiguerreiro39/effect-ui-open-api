# Agent Instructions

## Agent skills

### Issue tracker

Issues and specs live as GitHub Issues in `Guiguerreiro39/effect-ui-open-api` (via `gh`). See `docs/agents/issue-tracker.md`.

### Triage labels

Canonical 1:1 triage labels (`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`). See `docs/agents/triage-labels.md`.

### Domain docs

Single-context layout (`GLOSSARY.md` + `docs/adr/` at repo root). See `docs/agents/domain.md`.

### Coding standards

Human-judgement TEA / Effect UI review checklist (route/param identity transitions, deferred-mutation undo stores, modal/keyboard stacking, listbox pointer focus, and Effect stream/command cancellation) used during `code-review` and `/interrogate`. See `CODING_STANDARDS.md`.

### Node & offline Corepack fallback

Node 24 is pinned via `.node-version` and pnpm is pinned via `packageManager` in `package.json`. In offline sandboxes or isolated git worktrees where Corepack cannot reach the registry to download `pnpm`, bypass network lookups by using the pre-installed `pnpm` binary directly (or running with `COREPACK_ENABLE_NETWORK=0` / cached `COREPACK_HOME` and `pnpm install --offline --frozen-lockfile`).

### Worktrees

Manage linked git worktrees with `scripts/worktree.sh` (`add <branch> [base] [slug]`, `detach <slug> [base]`, `rm [-f|--force] <slug>...`). Worktrees are created under `.worktrees/<slug>` with `node_modules` symlinked from the main repository root (and `rm` unlinks only the symlink before removing the worktree).

### Runtime verification

Before opening a PR or claiming a feature works, run `.agents/skills/verify-effect-ui-open-api/SKILL.md` (two-stage Stage A `vite dev` + DevTools MCP + `Story.fromLog` replay and Stage B `dist/server/index.js` black-box parity against live `hono-open-api` on `:9999`).

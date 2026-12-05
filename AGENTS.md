# Agent Instructions

## Agent skills

### Issue tracker

Issues and specs live as GitHub Issues in `Guiguerreiro39/effect-ui-open-api` (via `gh`). See `docs/agents/issue-tracker.md`.

### Triage labels

Canonical 1:1 triage labels (`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`). See `docs/agents/triage-labels.md`.

### Domain docs

Single-context layout (`GLOSSARY.md` + `docs/adr/` at repo root). See `docs/agents/domain.md`.

### Runtime verification

Before opening a PR or claiming a feature works, run `.agents/skills/verify-effect-ui-open-api/SKILL.md` (two-stage Stage A `vite dev` + DevTools MCP + `Story.fromLog` replay and Stage B `dist/server/index.js` black-box parity against live `hono-open-api` on `:9999`).

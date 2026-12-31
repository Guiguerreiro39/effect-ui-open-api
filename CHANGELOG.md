# Changelog

## [0.1.1](https://github.com/Guiguerreiro39/effect-ui-open-api/compare/v0.1.0...v0.1.1) (2026-12-31)


### Features

* add 5-stage docker, ci/release automation, devtools replay, and verification skill ([#29](https://github.com/Guiguerreiro39/effect-ui-open-api/issues/29)) ([1cf7f9a](https://github.com/Guiguerreiro39/effect-ui-open-api/commit/1cf7f9a17a80d74a96eaeec682758da21f9c8eb6))
* add Bash 3.2 runtime Verification Harness, amend ADRs, and update glossary ([38e8c1c](https://github.com/Guiguerreiro39/effect-ui-open-api/commit/38e8c1c32b15b0ddf1332ed75211a920303c335a))
* add fail-closed RBAC (Authorization & Can) and authenticated Dashboard / with ProfileCard ([#24](https://github.com/Guiguerreiro39/effect-ui-open-api/issues/24)) ([05945c8](https://github.com/Guiguerreiro39/effect-ui-open-api/commit/05945c8a42f5b4a846a0ca92a51bd3b074d0c50f))
* add hasNavigationModifier helper and static UI keyboard hygiene check ([#39](https://github.com/Guiguerreiro39/effect-ui-open-api/issues/39)) ([a2c525b](https://github.com/Guiguerreiro39/effect-ui-open-api/commit/a2c525b7c37b2c6660fcb009d4f06a6abce3d53f))
* add OpenAPI ApiClient, error taxonomy, traced ApiHttpClient, TestHttpClient, and HttpServer reverse proxy ([#22](https://github.com/Guiguerreiro39/effect-ui-open-api/issues/22)) ([ae50f45](https://github.com/Guiguerreiro39/effect-ui-open-api/commit/ae50f4515a7c1b291b78c0ee99651f1b261560e1))
* add port-free Contract Dump sync, opt-in Coolify deploy, and guides ([357fc54](https://github.com/Guiguerreiro39/effect-ui-open-api/commit/357fc5400545a3d83e139003489bfe07bb60ac44))
* add pure Effect AuthClient, SessionProvider, SSR route guards, Field Primitives, and login/sign-up/sign-out flows ([#23](https://github.com/Guiguerreiro39/effect-ui-open-api/issues/23)) ([ed9e13c](https://github.com/Guiguerreiro39/effect-ui-open-api/commit/ed9e13ced52460c388e50529c6fd506a102cf0d1))
* add realtime Tasks slice with unified SSE Live Query, pure TEA optimistic ledger, and RBAC Resource Scope ([#25](https://github.com/Guiguerreiro39/effect-ui-open-api/issues/25)) ([3557ad9](https://github.com/Guiguerreiro39/effect-ui-open-api/commit/3557ad90f92db244a5d63d86250b5dc1f0cbc489))
* add scripts/worktree.sh helper with symlinked node_modules ([#39](https://github.com/Guiguerreiro39/effect-ui-open-api/issues/39)) ([a0b1f07](https://github.com/Guiguerreiro39/effect-ui-open-api/commit/a0b1f072871c394f2532248ebbabdfe6b471b206))
* complete 42-module @effect/ui-kit catalog, lazy modular ShowcasePage, and static theme hygiene ([#28](https://github.com/Guiguerreiro39/effect-ui-open-api/issues/28)) ([1c17d2d](https://github.com/Guiguerreiro39/effect-ui-open-api/commit/1c17d2d4dad65ce4b5ab7f28b70e4b0ada9e69a5))
* harden lefthook pre-push stdin, worktree helper, keyboard modifier hygiene, and Coolify deploy ([#39](https://github.com/Guiguerreiro39/effect-ui-open-api/issues/39)) ([064b059](https://github.com/Guiguerreiro39/effect-ui-open-api/commit/064b059a989f6b190ad46c78bcc478ae4c123aac))
* implement Effect UI OpenAPI Starter ([#20](https://github.com/Guiguerreiro39/effect-ui-open-api/issues/20)) ([ee8ab6e](https://github.com/Guiguerreiro39/effect-ui-open-api/commit/ee8ab6ea9a95c883c939cdf3efe6aeebed52d27a))
* implement stream-native Files slice with direct/presigned uploads, paired downloads, and AlertDialog delete ([#26](https://github.com/Guiguerreiro39/effect-ui-open-api/issues/26)) ([f7a73fb](https://github.com/Guiguerreiro39/effect-ui-open-api/commit/f7a73fb763e785207e5d2a4dbdcfe61ec71954b0))
* implement two-tier Effect observability, OtlpProxy, ErrorReporter discipline, and lazy Sentry/Datadog adapters ([#27](https://github.com/Guiguerreiro39/effect-ui-open-api/issues/27)) ([9c74793](https://github.com/Guiguerreiro39/effect-ui-open-api/commit/9c74793a5bdbe75f33879e9b89a77fa792cdc482))
* merge ticket [#35](https://github.com/Guiguerreiro39/effect-ui-open-api/issues/35) tailwind scan pinning, vitest split, and static hygiene ([5903ba8](https://github.com/Guiguerreiro39/effect-ui-open-api/commit/5903ba8a5e5172e24dc8bb1204991b8ceb635d72))
* port Kora CI guardrails, Tailwind scan pinning, split Vitest, hygiene suites, keyboard utils, Coolify deploy, and Verification Harness ([#32](https://github.com/Guiguerreiro39/effect-ui-open-api/issues/32)) ([68e4f0b](https://github.com/Guiguerreiro39/effect-ui-open-api/commit/68e4f0b7662acf886f24431c70708b86530cefd0))
* **shared:** add zero-react DOM keyboard and modal-stacking utilities ([f208b10](https://github.com/Guiguerreiro39/effect-ui-open-api/commit/f208b10483514421656b75ec81599754d06eba4b))
* stand up zero-React Effect UI walking skeleton, tokens, ThemeProvider, AppShell, guardrails, and SSR boot ([#21](https://github.com/Guiguerreiro39/effect-ui-open-api/issues/21)) ([0595c26](https://github.com/Guiguerreiro39/effect-ui-open-api/commit/0595c26c29d37c543574dd76e012df6c72f1d7c3))


### Bug Fixes

* harden keyboard modal/editable checks, fail-closed MCP probes, and test hygiene ([429843f](https://github.com/Guiguerreiro39/effect-ui-open-api/commit/429843fab4325c3270ea740366e4dce0529a410a))
* harden lefthook pre-push stdin and Coolify deploy workflow ([#39](https://github.com/Guiguerreiro39/effect-ui-open-api/issues/39)) ([b16a9e9](https://github.com/Guiguerreiro39/effect-ui-open-api/commit/b16a9e99b1474fbfd8fc8ed7e96661254ffe5c05))
* harden worktree rm safety, ui-hygiene guard checks, and YAML test parsing ([#39](https://github.com/Guiguerreiro39/effect-ui-open-api/issues/39)) ([245b45e](https://github.com/Guiguerreiro39/effect-ui-open-api/commit/245b45e4e7df6aaeb39992a40f8d4db10a91c823))
* keep FilesWorkspace messages wire-serializable for Story.fromLog replay ([d81fe1e](https://github.com/Guiguerreiro39/effect-ui-open-api/commit/d81fe1eb706f98888275ecadb445f04dee4ccca7))
* resolve 15 interrogate audit findings across observability, errors, uploads, tasks, and proxy ([ba086fe](https://github.com/Guiguerreiro39/effect-ui-open-api/commit/ba086fe60f72c44e94643cf8c81729287e3add3b))


### Documentation

* add consolidated GLOSSARY.md and ADR-0001–ADR-0011 architecture blueprint ([2748d25](https://github.com/Guiguerreiro39/effect-ui-open-api/commit/2748d2523250d03c275213f24283642e05c418dd))
* add consolidated GLOSSARY.md and ADR-0001–ADR-0011 architecture blueprint ([05d8745](https://github.com/Guiguerreiro39/effect-ui-open-api/commit/05d8745129c5039b34d8d199950de46936deac05))


### CI/CD & Governance

* enforce strict Biome warnings, pin Node 24, and add coding standards docs ([ea97fbc](https://github.com/Guiguerreiro39/effect-ui-open-api/commit/ea97fbca5f45a1818ff4575aff92436de7f8d838))

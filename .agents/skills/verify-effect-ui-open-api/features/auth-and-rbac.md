# Authentication & Fail-Closed RBAC (`auth-and-rbac`)

Verifies Better Auth sign-in/sign-out flows, pre-render SSR `302` redirects and cookie forwarding, `AuthSessionQuery` caching, `LoggedInShell` isolation, declarative `Can` RBAC permissions, `401` vs `403` handling, and `Schema.Redacted` hygiene.

## Sub-features

- `ssr-auth-redirect`: Unauthenticated requests to protected routes (`/`, `/tasks`, `/files`) return HTTP `302` to `/login?redirect=<encoded-path>` with `cache-control: no-store`.
- `login-and-ssr-forwarding`: Submitting valid credentials signs in via `/api/auth/sign-in/email`, sets cookies, redirects to the sanitized `redirect` target, and survives a hard reload with authenticated SSR HTML and zero `session.token` leakage.
- `session-caching`: Navigating between `/`, `/tasks`, and `/files` reuses `AuthSessionQuery` (`staleTime: "5 minutes"`) without redundant `/api/auth/get-session` requests.
- `rbac-can-enforcement`: Standard `user` role sees only own-scope capabilities; `admin` role sees `:any` controls (`Resource Scope` `All` switcher and cross-owner actions).
- `unauthorized-vs-forbidden`: `401` triggers `UnauthorizedHandler` session expiration and redirects to `/login`; `403` stays on the current page and renders an in-place permission alert/toast.
- `redacted-password-hygiene`: Sign-in/sign-up passwords never appear in plaintext in `@effect/ui-devtools` Wire frames.

## How to get to it (user POV)

- Visit `http://127.0.0.1:3000/tasks` unauthenticated to trigger redirect to `/login?redirect=%2Ftasks`.
- Sign in on `/login`, inspect profile details on `/` (`ProfileCard`), open the header menu (`Account menu for <name>`), and switch between `user` and `admin` accounts via sign-out and sign-in.

## Driving it with Stage A (Browser + DevTools MCP) & Stage B

Preconditions: Stage A on `:3000`, live `hono-open-api` on `:9999` with a `user` account and an `admin` account.

- **Pre-render `302` guard**: Run `curl -sS -D - -o /dev/null http://127.0.0.1:3000/tasks` and assert `HTTP/1.1 302`, `location: /login?redirect=%2Ftasks`, and `cache-control: no-store`. Also assert unsafe redirects (`?redirect=%2F%2Fevil.example`) sanitize to `/` after sign-in.
- **Sign-in & `Schema.Redacted` proof**: In a clean browser session on `/login?redirect=%2Ftasks`, enter user email and password and submit. Call MCP `wait({ since, instance })` on `SignInForm`, then inspect its `Update` frames with `get_entry` and assert password values appear strictly as `{ "~redacted": true }`.
- **Authenticated SSR reload & zero token leak**: Hard-reload `/`, inspect the raw HTML response (`document.getElementById("state")?.textContent`), and assert `[data-testid="profile-display-name"]` renders server-side while `"token"` does not appear in serialized state. Call MCP `list_sessions` and verify the SSR session recorded zero `Failed` entries.
- **Session caching**: Click navigation links from `/` → `/tasks` → `/files` and verify in browser Network panel that `/api/auth/get-session` is not refetched on each route transition.
- **RBAC `user` vs `admin`**:
  - As `user`: check `[data-testid="profile-role-badge"]` and `[data-testid="user-role-badge"]` display `user`; confirm `[data-testid="resource-scope-switcher"]` (`All` scope) is hidden on `/tasks` and `[data-testid="files-scope-all"]` is hidden on `/files`.
  - Sign out via `Account menu for <name>` → **Sign Out**, then sign in as `admin`: confirm `[data-testid="profile-role-badge"]` shows `admin` and `All` scope switchers appear on `/tasks` and `/files`.
- **401 vs 403**: Clear the session cookie (or wait for expiry) and trigger a protected mutation → assert redirect to `/login` and purged user queries. As `user`, attempt an admin-only action returning `403` → assert user remains on the page with an in-place permission error.
- **Stage B parity**: Repeat `curl` unauthenticated `302` check and an authenticated browser login + hard reload against `node dist/server/index.js` on `:3000`.

## Gotchas

- `SessionProvider` keys `LoggedInShell` by `session.user.id`; always sign out cleanly before switching accounts so browser cookies match the intended role.
- If `hono-open-api` returns `503`/unreachable on `/api/auth/get-session` during a protected route SSR request, the server intentionally returns HTTP `503` (never a false `302` to `/login`).

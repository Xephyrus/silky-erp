# 7. Web UI: Tailwind v4 + shadcn/ui

> [Dev notes index](../DEV_NOTES_EN.md) · [中文](../dev-notes/07-web-ui.md)

---

- Theme/components in `packages/ui`; `apps/web` imports CSS via relative path + PostCSS/`@tailwindcss/postcss`.
- Dual `components.json` (`apps/web` + `packages/ui`): run `pnpm dlx shadcn@latest add <component>` from `apps/web`.
- Official Cursor skill checked in: `.cursor/skills/shadcn/` (also `.agents/skills/shadcn/`).
- **React 19.3 event types**: `@types/react` deprecates `FormEvent` (it does not map to a real DOM event). Use `SubmitEvent` for form `onSubmit` handlers (`import { type SubmitEvent } from 'react'`); use `ChangeEvent` / `InputEvent` / `SyntheticEvent` when those fit better. Panels and the login page already use `SubmitEvent`.

### Sidebar scrolling

`AppShell` uses `h-dvh` + `overflow-hidden` to stay within the viewport. The sidebar and main content each own a scroll container: the sidebar uses `overflow-y-auto`, while main uses `overflow-y-auto` + `scrollbar-gutter: stable`. Do not delegate page scrolling to the document or use `position: fixed` without preserving the two-column layout. Keep `.page` / `.panel` at `min-width: 0` to prevent wide content from causing horizontal overflow and changing the scroll area.

### Light / dark themes

- `apps/web/src/components/theme-provider.tsx` owns theme state, persists `silky-erp-theme` in `localStorage`, and toggles `.dark` on `<html>`. The login page and console share `ThemeToggle`; do not implement separate theme state per page.
- Define paired semantic CSS variables (`--background`, `--foreground`, `--card`, `--sidebar`, etc.) in `packages/ui/src/styles/globals.css`. Prefer semantic tokens such as `bg-background` and `text-foreground` in components; hard-coded light backgrounds will not follow dark mode.
- Theme changes use the View Transition API for a circular reveal from the click point. Child transitions are disabled while the snapshot is captured so cards, buttons, and text do not change color at different rates. Unsupported browsers and reduced-motion preferences switch immediately. Do not restore global per-element theme color transitions.
- Circular-reveal constraints (read `UI_GUIDELINES_EN.md` “Theme toggle animation” before changing): use `%` clip origins (not `px` alone on VT pseudos — high DPR shifts left); probe-compensate top URL-bar vs SCB height (never hard-code by browser brand); animate `root` only and set the theme control to `view-transition-name: none` (avoids dual sun/moon layers); ignore repeat clicks while busy and clear probe/keyframes. Do not hide the toggle or defer the icon swap to work around the original visual contract.
- Native scrollbars use semantic colors that follow the theme; do not introduce JavaScript virtual scrolling just to style them.
- The App Router reads the saved preference on the client after initial render. To eliminate a brief flash on refresh, design a server-readable preference (for example a cookie); do not access `localStorage` during server rendering.

### Stable initial loading and layout

- The fixed viewport shell keeps document height stable; long pages scroll inside the main content area. When investigating, compare `document.documentElement.scrollHeight`, `main.clientHeight`, and `main.scrollHeight`; normal content growth is not a viewport jump.
- Use stable skeletons/status placeholders so sections do not repeatedly appear/disappear as independent requests resolve. Keep status-banner height reserved, and use `min-width: 0` on pages and panels to prevent horizontal overflow.
- Do not make purchase/sales refresh callbacks depend on form defaults populated by the response; changing those defaults can recreate callbacks and trigger duplicate request batches. Use functional state updates. Load inventory's initial independent requests in parallel and coordinate their completion before revealing the full content.

### Check API and database readiness before login

`/api/v1/health` only proves the health route responds; it does not prove that the database is connected, initialized, or seeded. Do not use the first login request as a way to wake/probe the backend or database.

- Backend `/api/v1/health/ready` runs `SELECT 1`. The web app polls this readiness endpoint before sending `/auth/login`; if the bounded wait expires, surface a clear error instead of swallowing the login error or presenting it as invalid credentials.
- API and Web run as separate processes in local development. For first-login failures, check API startup logs, `/health`, and `/health/ready`, then inspect the login request status/response in the browser Network panel. With Neon/Postgres, distinguish a cold start or unavailable connection from bad credentials.
- When changing readiness behavior, verify both API and Web typechecks, the readiness endpoint response, and that the frontend waits and gives a clear timeout message when the API is not ready.

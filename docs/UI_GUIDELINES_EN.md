# Silky ERP UI Guidelines

> [中文](./UI_GUIDELINES.md) · English

Admin ERP UI — prioritize clarity, density control, and brand consistency over marketing-page theatrics.

## Brand

- Product name: **Silky ERP**
- Short name in nav / titles: **Silky**
- Tone: calm, precise, enterprise application frame (white + grey chrome + blue), not playful
- Graphic language: fluid geometry, abstract **S** (see `apps/web/public/silky-logo.png`)
- Visual contract: root [`DESIGN.md`](../DESIGN.md) (SAP-inspired); read before UI changes

| Item             | Spec                                                                                                    |
| ---------------- | ------------------------------------------------------------------------------------------------------- |
| Page (light)     | White `#ffffff`                                                                                         |
| Chrome / sidebar | `#f5f6f7`                                                                                               |
| Primary CTA      | SAP blue `#0057d2` (dark theme `#3b82f6` + white label)                                                 |
| Hover / deep     | `#0040b0`                                                                                               |
| Borders          | Practical hairline (light `#d0d5da`; dark `#2c3a49`)                                                    |
| Radius           | Controls `8px`; **no** pills on buttons/nav                                                             |
| Type             | UI: prefer **PingFang SC** (system CJK); Latin fallback Source Sans 3; SKU / numbers: **IBM Plex Mono** |

## Visual system

- Implement tokens in `@silky/ui` / global CSS variables; both light and dark themes are supported.
- Light is the default. Use semantic tokens in components instead of redefining theme colors locally.
- Avoid default “AI slop” looks: purple-on-white gradients, cream+terracotta poster layouts, broadsheet newspaper grids, glow stacks, emoji decoration.
- Restrained palette: white canvas, grey chrome, flat bands; SAP blue as the single action color; no pill controls.

## Layout

- The console uses a fixed-viewport shell: module navigation, a top bar (theme, user, logout), and main content. Navigation and main content scroll independently.
- **Responsive breakpoints (Tailwind defaults — no custom 800px cuts)**:
  - **`lg` (1024px) — shell**: `≥ lg` keeps the fixed 240px sidebar dual-pane; `< lg` hides the fixed aside and uses an `@silky/ui` **Sheet** drawer + header hamburger. Close the drawer on route change and overlay click. JS uses `matchMedia('(min-width: 1024px)')` (`useMediaQuery` / `SHELL_MEDIA_QUERY`), same source as `lg:` / `max-lg:`.
  - **`md` (768px) — content density**: `< md` tightens padding, stacks `.page-header`, hides email text in the header, and softens filter `min-w-*`; `≥ md` restores comfortable density. Content utilities use only `md:` / `max-md:`.
- Do not hardcode an always-on dual-pane shell. Desktop aside and mobile Sheet **reuse** the same `filterConsoleNav` tree (`ConsoleNavPanel`) so permission filtering applies in both.
- Domains such as inventory, finance, HR, manufacturing, purchase, and sales use **App Router sub-routes** (e.g. `/inventory/masters`, `/finance/aging`) with a collapsible sidebar group per domain. Parent paths (e.g. `/inventory`) redirect to the first **permission-allowed** child. Overview, organization/RBAC, and approvals stay single-page.
- Sidebar and route gates bind to backend RBAC codes via `anyOf` on `CONSOLE_NAV` (e.g. `purchase_order:read`). `filterConsoleNav` hides unauthorized items; `ConsoleAccessGate` blocks deep links. Session `permissions` come from the JWT / `/auth/me`; `resource:manage` covers actions on that resource (same as API `PermissionsGuard`).
- Keep a stable scrollbar gutter in the main content. Pages and panels must be shrinkable to prevent horizontal overflow from shifting the layout. `main` uses `p-3 md:p-5 lg:p-6`.
- Lists: filter bar + table + row actions. Prefer tables over card grids for transactional data; **no** second “list as cards” UI on narrow screens — wide tables keep `overflow-x-auto`, and sticky columns (if any) turn off under `max-md`.
- Dialogs keep `max-w-[calc(100%-2rem)]` and footer `flex-col-reverse sm:flex-row`; complex matrices (e.g. RBAC) must remain horizontally scrollable.
- Forms: single-column primary fields; group related fields; destructive actions separated.
- One job per view: list, detail, or create/edit — avoid mixing unrelated workflows on one screen.
- **Console maintainability**: complex consoles (finance/HR/manufacturing/inventory/purchase/sales) use a thin route shell plus multiple `*-panel.tsx` (or sibling components) per tab/flow; delete dead UI before extracting — do not re-grow mega single files. Domain API clients live under `src/lib/api/`. See [CODING_STANDARDS_EN.md](./CODING_STANDARDS_EN.md) (“Maintainability”).
- **Out of scope**: separate mobile H5 / Vant / UA redirects, or non-Tailwind custom breakpoints.

## Components

- Built on **Tailwind CSS v4 + shadcn/ui** (`base-nova`); component source lives in `@silky/ui` (`packages/ui/src/components`).
- shadcn/ui is the admin app's only component system. Prefer existing shadcn components from `@silky/ui` when adding or updating UI; do not create duplicate custom controls or introduce a second component library for the same purpose.
- Build forms with `FieldGroup` / `Field` / `FieldLabel` and `Input`, `Select`, `Textarea`, etc.; use `Table` for data tables; use `Alert`, `Badge`, and `Skeleton` for feedback and loading; use `Dialog` / `AlertDialog` to confirm actions. Use native tags only for semantic structure or capabilities not covered by the installed components.
- Check `packages/ui/src/components` and its exports first, then consult shadcn CLI docs for the current Base UI API. If a component is missing, run `pnpm dlx shadcn@latest add <name>` from `apps/web`; the two `components.json` files route UI components into `packages/ui`.
- Preserve business fields, validation, accessible labels, and interaction semantics. Replace presentation only; do not bypass the shadcn wrappers by copying a second set of primitives.
- Prefer Tailwind scale utilities over rewriteable arbitrary values (e.g. `min-w-[220px]` → `min-w-55`); see [CODING_STANDARDS_EN.md](./CODING_STANDARDS_EN.md) “Tailwind class names”.
- Add components from `apps/web` with `pnpm dlx shadcn@latest add <name>` (dual `components.json` routes UI into `packages/ui`).
- Compatibility Button: `import { Button } from '@silky/ui'` still accepts `primary|secondary|ghost|destructive` (mapped to shadcn `default|outline|ghost|destructive`).
- Semantic color: `--primary` = SAP blue (sky in dark); theme in `packages/ui/src/styles/globals.css`.
- Theme toggle (View Transition circular reveal): see “Theme toggle animation” below for the contract and mobile pitfalls.
- Keep native scrolling with theme-aware scrollbar colors; do not introduce custom JavaScript scrolling behavior.
- Agent skill: in-repo [`.cursor/skills/shadcn`](../.cursor/skills/shadcn/SKILL.md) (upstream [shadcn-ui/ui](https://github.com/shadcn-ui/ui)).
- Cards only when they wrap a clear interactive unit; default list/detail is not a card wall.
- Empty states: short explanation + one CTA.
- Loading: use table skeletons and stable status placeholders; coordinate initial requests to avoid repeatedly showing/hiding page sections as APIs resolve. Avoid full-page spinners except initial auth bootstrap.

### Theme toggle animation

Implementation: `ThemeProvider` / `ThemeToggle` (`apps/web`) + `silky-theme-reveal` in `packages/ui/src/styles/globals.css`.

**Design (do not change the visual contract)**

- Page-level View Transition **circular reveal** from the theme control centre; light→dark / dark→light keep the existing old/new roles (expand vs reverse shrink).
- Do not add per-component theme color transitions; disable component transitions under `html.theme-snapshot`; respect `prefers-reduced-motion`; switch instantly when View Transition is unavailable.
- Do not paper over engine bugs by hiding the theme control or deferring the sun/moon swap during the reveal — that diverges from the original design.

**Implementation constraints (real devices)**

- **Use percentages for the clip origin; do not rely on `px` alone on VT pseudos**: Chrome (~148+, including Android) often resolves `clip-path` `px` as device pixels, so centre/radius shrink by ~DPR and a right-side control looks mid-left. Inject baked `%` `@keyframes` when needed (VT pseudos often do not inherit CSS variables from `html`).
- **Compensate for top URL-bar height, not by browser brand**: View Transition uses the Snapshot Containing Block (may include the top chrome); `getBoundingClientRect` / click coords are layout-viewport-relative. With a top bar (Chrome, many CN browsers) the circle sits too high; with a bottom bar (e.g. Quark) layout and snapshot tops align — no downward shift. Measure via a layout `(0,0)` probe’s VT group translate, or `snapshotHeight − layoutHeight` only when that gap is top chrome; Quark / WeChat WebView with SCB ≈ layout keep inset 0.
- **Animate `root` only**: default `animation: none` on `::view-transition-new/old(*)`; attach the circle only to `(root)`. Theme control uses `view-transition-name: none` so moon/sun do not become separate layers (black + white dual glyphs).
- Header icon buttons (theme / locale): avoid `active:translate-y-px` (reads as jitter on `bg-muted`); use a foreground wash for ghost press feedback.
- **Re-entry and cleanup**: ignore repeat clicks while a reveal is in flight; on finish or unmount remove the origin probe, injected keyframes, and `theme-snapshot`.

## Typography & density

- UI: Source Sans 3; codes/SKUs: IBM Plex Mono — avoid Inter/Roboto/Arial defaults.
- Comfortable density by default; compact mode optional for power users.
- Numbers right-aligned in tables; currencies and quantities formatted consistently.

## Feedback

- Toast for success / non-blocking errors.
- Inline field errors on forms.
- Confirm dialogs for irreversible stock / order actions.

## Dialog overlay dismiss

Source of truth: `@silky/ui` → `DIALOG_MASK` (EasyPost-aligned). `Dialog` accepts `mask="form" | "view"`, mapped to Base UI `disablePointerDismissal`.

| Kind            | Usage                                                 | Behavior                                                    |
| --------------- | ----------------------------------------------------- | ----------------------------------------------------------- |
| Form / editable | `<Dialog mask="form">` / `DIALOG_MASK.form`           | **Do not** close on overlay click — use close / cancel only |
| View / preview  | `<Dialog mask="view">` (default) / `DIALOG_MASK.view` | Overlay click **may** close                                 |

- Mixed dialogs (detail + form): switch by mode, or treat the whole dialog as form.
- Esc / header close / footer cancel still work; only overlay mis-clicks are blocked.

## i18n

- Shared UI/API copy via `@silky/i18n` (Chinese default; shell/login/common errors bilingual; migrate domain panels by module).
- Code identifiers remain English per naming conventions.

## Accessibility

- Keyboard operable nav and dialogs.
- Sufficient contrast on text and critical status colors (success / warning / danger).
- Do not rely on color alone for stock status.

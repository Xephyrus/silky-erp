# Silky ERP UI Guidelines

Admin ERP UI — prioritize clarity, density control, and brand consistency over marketing-page theatrics.

## Brand

- Product name: **Silky ERP**
- Short name in nav / titles: **Silky**
- Tone: calm, precise, industrial-soft (silk + operations), not playful

## Visual system

- Implement tokens in `@silky/ui` / global CSS variables.
- Base: light theme first (ERP operators work in bright offices). Dark theme may follow later.
- Avoid default “AI slop” looks: purple-on-white gradients, cream+terracotta poster layouts, broadsheet newspaper grids, glow stacks, emoji decoration.
- Prefer a restrained palette: deep ink text, soft neutral surfaces, one brand accent (e.g. muted teal / slate-blue — finalize in tokens).

## Layout

- App shell: left nav (module groups) + top bar (org switcher, user, search) + main content.
- Lists: filter bar + table + row actions. Prefer tables over card grids for transactional data.
- Forms: single-column primary fields; group related fields; destructive actions separated.
- One job per view: list, detail, or create/edit — avoid mixing unrelated workflows on one screen.

## Components

- Build on Tailwind + accessible primitives (shadcn-style) inside `@silky/ui`.
- Cards only when they wrap a clear interactive unit; default list/detail is not a card wall.
- Buttons: primary / secondary / ghost / destructive. Primary once per focused action area.
- Empty states: short explanation + one CTA.
- Loading: skeleton for tables; avoid full-page spinners except initial auth bootstrap.

## Typography & density

- Use a purposeful UI font pair (e.g. source for UI sans + mono for codes/SKUs) — not Inter/Roboto/Arial defaults if avoidable.
- Comfortable density by default; compact mode optional for power users.
- Numbers right-aligned in tables; currencies and quantities formatted consistently.

## Feedback

- Toast for success / non-blocking errors.
- Inline field errors on forms.
- Confirm dialogs for irreversible stock / order actions.

## i18n

- UI strings prepared for i18n (Chinese primary for phase 1 UX copy).
- Code identifiers remain English per naming conventions.

## Accessibility

- Keyboard operable nav and dialogs.
- Sufficient contrast on text and critical status colors (success / warning / danger).
- Do not rely on color alone for stock status.

# Silky ERP — Dev notes

> [中文](./DEV_NOTES.md) · English

Confirmed technical decisions, Phase 1 API memo, pitfalls, and dependency security handling. Dates follow what actually landed in the repo (~2026-03 / ongoing).

Chapters live under [`dev-notes-en/`](./dev-notes-en/); this page is the index. Authoritative docs (Chinese default; English as sibling `*_EN.md`): `ARCHITECTURE.md`, `CODING_STANDARDS.md`, `NAMING_CONVENTIONS.md`, `UI_GUIDELINES.md`, `SECRETS.md`, `DEPLOYMENT.md`.

---

## Contents

| Ch | Topic |
| --- | --- |
| [1. Product & architecture baseline](./dev-notes-en/01-baseline.md) | Path 1B, stack, multi-tenant, dual DB, i18n |
| [2. Local run essentials](./dev-notes-en/02-local-run.md) | SWC, ESM, env, Neon, domain service split, smoke |
| [3. API memo](./dev-notes-en/03-api-memo.md) | Phase 1 API tables (further split by domain) |
| [4. Dependency security pins](./dev-notes-en/04-dependency-pins.md) | overrides, security floors |
| [5. Registry & install](./dev-notes-en/05-registry-install.md) | registry / install pitfalls |
| [6. Docker / CI](./dev-notes-en/06-docker-ci.md) | nginx pin, compose, CI builds |
| [7. Web / UI](./dev-notes-en/07-web-ui.md) | console splits, theme, design notes |
| [8. Release checklist](./dev-notes-en/08-release-checklist.md) | pre-release checks |
| [9. Path cheatsheet](./dev-notes-en/09-path-cheatsheet.md) | common paths |

### Chapter 3 by domain

- [Auth / org / RBAC / dashboard](./dev-notes-en/03-api-memo/auth-org.md)
- [Inventory / masters / QI / serials](./dev-notes-en/03-api-memo/inventory.md)
- [Manufacturing / BOM / WO / subcontract / MRP](./dev-notes-en/03-api-memo/manufacturing.md)
- [Purchase / vendors / AP](./dev-notes-en/03-api-memo/purchase.md)
- [Sales / customers / AR](./dev-notes-en/03-api-memo/sales.md)
- [Finance / GL / bank](./dev-notes-en/03-api-memo/finance.md)
- [HR / attendance / payroll](./dev-notes-en/03-api-memo/hr.md)

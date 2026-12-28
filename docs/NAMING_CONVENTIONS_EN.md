# Silky ERP Naming Conventions

> [中文](./NAMING_CONVENTIONS.md) · English

## Packages & apps

| Kind      | Pattern           | Example                |
| --------- | ----------------- | ---------------------- |
| npm scope | `@silky/*`        | `@silky/contracts`     |
| apps      | `apps/<name>`     | `apps/api`, `apps/web` |
| packages  | `packages/<name>` | `packages/database`    |

## TypeScript

| Kind               | Convention                                        | Example                               |
| ------------------ | ------------------------------------------------- | ------------------------------------- |
| Files (general)    | `kebab-case.ts`                                   | `stock-level.service.ts`              |
| React components   | `PascalCase.tsx`                                  | `PurchaseOrderTable.tsx`              |
| Nest classes       | `PascalCase` + suffix                             | `CreateItemCommand`, `ItemController` |
| Interfaces / types | `PascalCase`, no `I` prefix                       | `PurchaseOrder`, `CreateItemDto`      |
| Enums              | `PascalCase` enum, `SCREAMING_SNAKE` members      | `StockMovementType.INBOUND`           |
| Constants          | `SCREAMING_SNAKE` or `camelCase` for module-local | `DEFAULT_PAGE_SIZE`                   |
| Env vars           | `SCREAMING_SNAKE`                                 | `DB_TYPE`, `DATABASE_URL`             |

## Domain language (phase 1)

Use consistent English identifiers in code; Chinese only in UI copy / i18n.

| Concept                | Code name       |
| ---------------------- | --------------- |
| Tenant / company scope | `tenant`        |
| Organization unit      | `organization`  |
| Permission grant       | `permission`    |
| Role                   | `role`          |
| SKU / product          | `item`          |
| Warehouse              | `warehouse`     |
| On-hand quantity       | `stockLevel`    |
| Inventory movement     | `stockMovement` |
| Vendor                 | `vendor`        |
| Purchase order         | `purchaseOrder` |
| Customer               | `customer`      |
| Sales order            | `salesOrder`    |

## REST paths

- Prefix: `/api/v1`
- Plural nouns: `/api/v1/items`, `/api/v1/purchase-orders`
- Nested only when ownership is clear: `/api/v1/warehouses/:id/stock-levels`
- Actions as sub-resources when not CRUD: `/api/v1/purchase-orders/:id/receive`

## Database

- Tables: `snake_case` plural (`purchase_orders`, `stock_levels`)
- Columns: `snake_case` (`tenant_id`, `created_at`)
- Primary key: `id` (uuid string)
- Soft delete: `deleted_at` nullable
- Tenant FK: always `tenant_id` on tenant-bound tables
- Portable column types for sql.js + Postgres: prefer `varchar(36)` for ids, `dateTimeType()` helper for timestamps (`datetime` vs `timestamptz`), `decimal` for quantities/money

## CSS / UI

- Tailwind utility-first in app code.
- Design tokens as CSS variables: `--silky-color-brand`, `--silky-radius-md`.
- Component export names match file names (`Button` → `button.tsx` under `@silky/ui`).

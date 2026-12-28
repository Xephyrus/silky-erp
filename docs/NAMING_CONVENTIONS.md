# Silky ERP 命名约定

> 中文（默认） · [English](./NAMING_CONVENTIONS_EN.md)

## 包与应用

| 类型      | 模式              | 示例                   |
| --------- | ----------------- | ---------------------- |
| npm scope | `@silky/*`        | `@silky/contracts`     |
| 应用      | `apps/<name>`     | `apps/api`、`apps/web` |
| 包        | `packages/<name>` | `packages/database`    |

## TypeScript

| 类型        | 约定                                        | 示例                                  |
| ----------- | ------------------------------------------- | ------------------------------------- |
| 一般文件    | `kebab-case.ts`                             | `stock-level.service.ts`              |
| React 组件  | `PascalCase.tsx`                            | `PurchaseOrderTable.tsx`              |
| Nest 类     | `PascalCase` + 后缀                         | `CreateItemCommand`、`ItemController` |
| 接口 / 类型 | `PascalCase`，不加 `I` 前缀                 | `PurchaseOrder`、`CreateItemDto`      |
| 枚举        | 枚举名 `PascalCase`，成员 `SCREAMING_SNAKE` | `StockMovementType.INBOUND`           |
| 常量        | `SCREAMING_SNAKE`，或模块内 `camelCase`     | `DEFAULT_PAGE_SIZE`                   |
| 环境变量    | `SCREAMING_SNAKE`                           | `DB_TYPE`、`DATABASE_URL`             |

## 领域用语（Phase 1）

代码标识符统一用英文；中文仅用于 UI 文案 / i18n。

| 概念            | 代码名          |
| --------------- | --------------- |
| 租户 / 公司范围 | `tenant`        |
| 组织单元        | `organization`  |
| 权限授予        | `permission`    |
| 角色            | `role`          |
| SKU / 物料      | `item`          |
| 仓库            | `warehouse`     |
| 在手数量        | `stockLevel`    |
| 库存流水        | `stockMovement` |
| 供应商          | `vendor`        |
| 采购单          | `purchaseOrder` |
| 客户            | `customer`      |
| 销售单          | `salesOrder`    |

## REST 路径

- 前缀：`/api/v1`
- 复数名词：`/api/v1/items`、`/api/v1/purchase-orders`
- 仅在归属清晰时嵌套：`/api/v1/warehouses/:id/stock-levels`
- 非 CRUD 动作用子资源：`/api/v1/purchase-orders/:id/receive`

## 数据库

- 表：`snake_case` 复数（`purchase_orders`、`stock_levels`）
- 列：`snake_case`（`tenant_id`、`created_at`）
- 主键：`id`（uuid 字符串）
- 软删：可空 `deleted_at`
- 租户外键：租户绑定表一律 `tenant_id`
- sql.js + Postgres 可移植列：id 用 `varchar(36)`，时间用 `dateTimeType()`（`datetime` vs `timestamptz`），数量/金额用 `decimal`

## CSS / UI

- 应用内 Tailwind 优先。
- 设计 token 用 CSS 变量：`--silky-color-brand`、`--silky-radius-md`。
- 组件导出名与文件名对应（`Button` → `@silky/ui` 下 `button.tsx`）。

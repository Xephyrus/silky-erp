# 3. API memo (Phase 1)

> [Dev notes index](../DEV_NOTES_EN.md) · [中文](../dev-notes/03-api-memo.md)

---

Split by domain (single table was too large). Paths relative to `/api/v1`; JWT required unless marked `@Public()`.

### Request-body validation

Login, organization writes, price-list writes, and sales-return writes use `class-validator` DTOs to check field types, required values, price-list line UUIDs / non-negative unit prices, and return line quantity / non-negative unit price before service calls. **TypeScript interfaces are erased at runtime**, so `@Body()` must use DTO classes (see `modules/*/dto`) or the global `ValidationPipe` silently skips validation. Services still enforce trimmed non-empty values, tenant scope, references, and business rules.

- [Auth / org / RBAC / dashboard](./03-api-memo/auth-org.md)（10）
- [Inventory / masters / QI / serials](./03-api-memo/inventory.md)（13）
- [Manufacturing / BOM / WO / subcontract / MRP](./03-api-memo/manufacturing.md)（8）
- [Purchase / vendors / AP](./03-api-memo/purchase.md)（11）
- [Sales / customers / AR](./03-api-memo/sales.md)（14）
- [Finance / GL / bank](./03-api-memo/finance.md)（7）
- [HR / attendance / payroll](./03-api-memo/hr.md)（10）

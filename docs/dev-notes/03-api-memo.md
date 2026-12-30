# 3. 业务接口备忘（Phase 1）

> [开发笔记目录](../DEV_NOTES.md) · [English](../dev-notes-en/03-api-memo.md)

---

按业务域拆分（原单表过大）。路径相对 `/api/v1`；需 JWT，除非标注 `@Public()`。

- [认证 / 组织 / RBAC / 看板](./03-api-memo/auth-org.md)（10）
- [库存 / 主数据 / 质检 / 序列号](./03-api-memo/inventory.md)（13）
- [制造 / BOM / 工单 / 委外 / MRP](./03-api-memo/manufacturing.md)（8）
- [采购 / 供应商 / AP](./03-api-memo/purchase.md)（14）
- [销售 / 客户 / AR](./03-api-memo/sales.md)（16）
- [财务 / 总账 / 银行](./03-api-memo/finance.md)（7）
- [人事 / 考勤 / 薪资](./03-api-memo/hr.md)（10）

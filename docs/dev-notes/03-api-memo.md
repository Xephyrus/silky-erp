# 3. 业务接口备忘（Phase 1）

> [开发笔记目录](../DEV_NOTES.md) · [English](../dev-notes-en/03-api-memo.md)

---

按业务域拆分（原单表过大）。路径相对 `/api/v1`；需 JWT，除非标注 `@Public()`。

### 请求体校验

登录、组织写入、价目表写入及销售退货写入使用 `class-validator` DTO 校验；字段类型、必填值、价目表行的 UUID / 非负单价、退货行数量/非负单价在进入服务前检查。**TypeScript interface 在运行时会被擦除**，`@Body()` 不能只声明为接口，否则全局 `ValidationPipe` 会跳过校验；新增写接口请使用 `modules/*/dto` 中的 DTO 类。服务层仍负责 trim 后非空、租户范围、引用关系和业务约束。

- [认证 / 组织 / RBAC / 看板](./03-api-memo/auth-org.md)（10）
- [库存 / 主数据 / 质检 / 序列号](./03-api-memo/inventory.md)（13）
- [制造 / BOM / 工单 / 委外 / MRP](./03-api-memo/manufacturing.md)（8）
- [采购 / 供应商 / AP](./03-api-memo/purchase.md)（14）
- [销售 / 客户 / AR](./03-api-memo/sales.md)（16）
- [财务 / 总账 / 银行](./03-api-memo/finance.md)（7）
- [人事 / 考勤 / 薪资](./03-api-memo/hr.md)（10）

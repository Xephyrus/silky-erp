# Silky ERP — 开发笔记

> 中文（默认） · [English](./DEV_NOTES_EN.md)

记录已确认的技术决策、Phase 1 业务接口备忘、踩坑与依赖安全处理，供后续迭代对照。日期以仓库内实际落地为准（约 2026-03 / 持续更新）。

正文已按章节拆到 [`dev-notes/`](./dev-notes/)；本页为目录。权威文档（中文默认，英文见同名 `*_EN.md`）：`ARCHITECTURE.md`、`CODING_STANDARDS.md`、`NAMING_CONVENTIONS.md`、`UI_GUIDELINES.md`、`SECRETS.md`、`DEPLOYMENT.md`。

---

## 目录

| 章 | 内容 |
| --- | --- |
| [1. 产品与架构基线](./dev-notes/01-baseline.md) | 路径 1B、栈选型、多租户、双库、i18n |
| [2. 本地运行要点](./dev-notes/02-local-run.md) | SWC、ESM、环境变量、Neon、域服务拆分、冒烟 |
| [3. 业务接口备忘](./dev-notes/03-api-memo.md) | Phase 1 API 表（再按业务域拆页） |
| [4. 依赖安全钉扎](./dev-notes/04-dependency-pins.md) | overrides、安全下限 |
| [5. 国内镜像与安装](./dev-notes/05-registry-install.md) | registry / 安装踩坑 |
| [6. Docker / CI](./dev-notes/06-docker-ci.md) | nginx 钉扎、compose、CI 构建 |
| [7. Web / UI](./dev-notes/07-web-ui.md) | 控制台拆分、主题、设计约定 |
| [8. 发版检查清单](./dev-notes/08-release-checklist.md) | 发版前核对项 |
| [9. 相关路径速查](./dev-notes/09-path-cheatsheet.md) | 常用路径表 |

### 第 3 章按域

- [认证 / 组织 / RBAC / 看板](./dev-notes/03-api-memo/auth-org.md)
- [库存 / 主数据 / 质检 / 序列号](./dev-notes/03-api-memo/inventory.md)
- [制造 / BOM / 工单 / 委外 / MRP](./dev-notes/03-api-memo/manufacturing.md)
- [采购 / 供应商 / AP](./dev-notes/03-api-memo/purchase.md)
- [销售 / 客户 / AR](./dev-notes/03-api-memo/sales.md)
- [财务 / 总账 / 银行](./dev-notes/03-api-memo/finance.md)
- [人事 / 考勤 / 薪资](./dev-notes/03-api-memo/hr.md)

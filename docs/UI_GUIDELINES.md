# Silky ERP UI 指南

> 中文（默认） · [English](./UI_GUIDELINES_EN.md)

管理端 ERP UI — 优先清晰、密度可控与品牌一致，避免营销页式花活。

## 品牌

- 产品名：**Silky ERP**
- 导航 / 标题短名：**Silky**
- 气质：冷静、精确、工业柔和（丝 + 运营），不俏皮

## 视觉系统

- Token 落在 `@silky/ui` / 全局 CSS 变量。
- 先做浅色主题（操作员多在亮办公室）。暗色可后续再加。
- 避免「AI 默认脸」：紫白渐变、奶油+陶土海报风、报业细线排版、多层光晕、emoji 堆砌。
- 克制配色：深墨文字、柔和中性底、一个品牌强调色（如 muted teal / slate-blue，以 token 为准）。

## 布局

- 壳：左侧导航（模块分组）+ 顶栏（组织切换、用户、搜索）+ 主内容。
- 列表：筛选栏 + 表格 + 行操作。交易数据优先表，少用卡片墙。
- 表单：主字段单列；相关字段分组；破坏性操作单独放置。
- 一屏一事：列表、详情或创建/编辑 — 避免无关流程混在一页。

## 组件

- 基于 **Tailwind CSS v4 + shadcn/ui**（`base-nova`），组件源码落在 `@silky/ui`（`packages/ui/src/components`）。
- Tailwind 类名用标准刻度，避免可改写的任意值（如 `min-w-[220px]` → `min-w-55`）；详见 [CODING_STANDARDS.md](./CODING_STANDARDS.md)「Tailwind 类名」。
- 新增组件：在 `apps/web` 下执行 `pnpm dlx shadcn@latest add <name>`（双份 `components.json` 会把 UI 写入 `packages/ui`）。
- 兼容 Button：`import { Button } from '@silky/ui'` 仍支持 `primary|secondary|ghost|destructive`（映射到 shadcn `default|outline|ghost|destructive`）。
- 语义色：`--primary` = Silky teal `#1f6f7a`；主题在 `packages/ui/src/styles/globals.css`。
- Agent skill：仓库内 [`.cursor/skills/shadcn`](../.cursor/skills/shadcn/SKILL.md)（官方 [shadcn-ui/ui](https://github.com/shadcn-ui/ui)）。
- 卡片仅包裹清晰交互单元；默认列表/详情不是卡片墙。
- 空状态：短说明 + 一个 CTA。
- 加载：表格用骨架；除首次鉴权外少用整页 spinner。

## 字体与密度

- 有目的的 UI 字体搭配（如 UI 无衬线 + 编码/SKU 用等宽）— 尽量避免 Inter/Roboto/Arial 默认脸。
- 默认舒适密度；可选紧凑模式给重度用户。
- 表格数字右对齐；币种与数量格式统一。

## 反馈

- 成功 / 非阻塞错误用 Toast。
- 表单字段内联错误。
- 不可逆库存 / 订单操作需确认对话框。

## 国际化

- UI 文案为 i18n 预留（Phase 1 UX 文案以中文为主）。
- 代码标识符仍用英文（见命名约定）。

## 无障碍

- 导航与对话框可键盘操作。
- 文字与关键状态色（成功 / 警告 / 危险）对比度足够。
- 库存状态不要只靠颜色区分。

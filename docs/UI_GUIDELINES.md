# Silky ERP UI 指南

> 中文（默认） · [English](./UI_GUIDELINES_EN.md)

管理端 ERP UI — 优先清晰、密度可控与品牌一致，避免营销页式花活。

## 品牌

- 产品名：**Silky ERP**
- 导航 / 标题短名：**Silky**
- 气质：冷静、精确、企业应用框（白底 + 灰 chrome + 蓝主色），不俏皮
- 图形语言：流线几何、抽象 **S**（见 `apps/web/public/silky-logo.png`）
- 视觉契约：根目录 [`DESIGN.md`](../DESIGN.md)（SAP-inspired）；改 UI 前先读并遵循

| 项目          | 规范                                                                                             |
| ------------- | ------------------------------------------------------------------------------------------------ |
| 页面底（浅）  | White `#ffffff`                                                                                  |
| Chrome / 侧栏 | `#f5f6f7`                                                                                        |
| 主 CTA        | SAP blue `#0057d2`（深色主题用 `#3b82f6` + 白字）                                                |
| Hover / deep  | `#0040b0`                                                                                        |
| 边框          | 实用 hairline（浅 `#d0d5da`；深 `#2c3a49`）                                                      |
| 圆角          | 控件 `8px`；**禁止** button/nav 使用 pill                                                        |
| 品牌字体      | UI：优先 **苹方 PingFang SC**（系统字体）；拉丁回退 Source Sans 3；SKU / 数字：**IBM Plex Mono** |

## 视觉系统

- Token 落在 `@silky/ui` / 全局 CSS 变量；浅色和深色主题均已支持。
- 默认使用浅色主题；组件用语义 token 适配暗色，不要在业务组件里重复定义主题色。
- 避免「AI 默认脸」：紫白渐变、奶油+陶土海报风、报业细线排版、多层光晕、emoji 堆砌。
- 克制配色：白底、灰 chrome、扁平色带；主色仅用 SAP 蓝；控件不用 pill。

## 布局

- 后台使用固定视口壳：模块导航 + 顶栏（主题、用户、退出）+ 主内容；导航与主内容区分别滚动。
- **响应式断点（Tailwind 默认，禁止自定义 800px 等）**：
  - **`lg`（1024px）— 壳层**：`≥ lg` 为固定 240px 侧栏双栏；`< lg` 隐藏固定侧栏，改用 `@silky/ui` **Sheet** 抽屉 + 顶栏汉堡；路由变化与遮罩点击关闭抽屉。JS 用 `matchMedia('(min-width: 1024px)')`（见 `useMediaQuery` / `SHELL_MEDIA_QUERY`），与 `lg:` / `max-lg:` 同源。
  - **`md`（768px）— 内容密度**：`< md` 收紧 padding、`.page-header` 纵向堆叠、顶栏隐藏邮箱文案、筛选 `min-w-*` 降级；`≥ md` 恢复舒适密度。内容类只用 `md:` / `max-md:`。
- 不要写死「永远双栏」布局；桌面侧栏与移动 Sheet **复用同一套** `filterConsoleNav` 导航（`ConsoleNavPanel`），权限过滤在两处均生效。
- 库存 / 财务 / 人事 / 制造 / 采购 / 销售等业务域用 **App Router 子路由**（如 `/inventory/masters`、`/finance/aging`），侧栏为可折叠分组；父路径（如 `/inventory`）重定向到该用户**有权限**的首个子页。概览、组织权限、审批仍为单页。
- 侧栏与路由门禁绑定后端 RBAC 权限码：`CONSOLE_NAV` 各条目的 `anyOf`（如 `purchase_order:read`）；`filterConsoleNav` 隐藏无权限项，`ConsoleAccessGate` 拦截深链。会话 `permissions` 来自 JWT / `/auth/me`；`resource:manage` 覆盖该资源动作（与 API `PermissionsGuard` 一致）。
- 主内容区保持稳定的滚动条槽位；页面和面板需允许收缩，避免内容横向溢出改变布局。`main` 用 `p-3 md:p-5 lg:p-6`。
- 列表：筛选栏 + 表格 + 行操作。交易数据优先表，少用卡片墙；**不做**窄屏「列表卡片」第二套 UI，宽表继续 `overflow-x-auto`；若有 sticky 列，在 `max-md` 关闭固定。
- Dialog 沿用 `max-w-[calc(100%-2rem)]` 与 footer `flex-col-reverse sm:flex-row`；复杂矩阵（如 RBAC）保证可横向滚。
- 表单：主字段单列；相关字段分组；破坏性操作单独放置。
- 一屏一事：列表、详情或创建/编辑 — 避免无关流程混在一页。
- **控制台可维护性**：复杂业务台（财务/人事/制造/库存/采销）用薄路由壳 + 多个 `*-panel.tsx`（或同级子组件）按标签/流程拆分；先删死代码再抽面板，勿回潮成巨型单文件。API 客户端按域放 `src/lib/api/`。细则见 [CODING_STANDARDS.md](./CODING_STANDARDS.md)「可维护性」。
- **明确不做**：独立 H5 / Vant / UA 跳转、自定义非 Tailwind 断点。

## 组件

- 基于 **Tailwind CSS v4 + shadcn/ui**（`base-nova`），组件源码落在 `@silky/ui`（`packages/ui/src/components`）。
- shadcn/ui 是管理端唯一的 UI 组件体系。新增或修改页面时，优先使用 `@silky/ui` 已有 shadcn 组件；不要为相同用途再造自定义控件或引入第二套组件库。
- 表单使用 `FieldGroup` / `Field` / `FieldLabel` 与 `Input`、`Select`、`Textarea` 等组件；表格使用 `Table` 组件；反馈使用 `Alert`、`Badge`、`Skeleton`，确认操作使用 `Dialog` / `AlertDialog`。原生标签仅用于语义结构或当前组件库没有对应能力的场景。
- 先检查 `packages/ui/src/components` 和导出，再使用 shadcn CLI 文档确认当前 Base UI API；缺少组件时从 `apps/web` 执行 `pnpm dlx shadcn@latest add <name>`，由双份 `components.json` 路由到 `packages/ui`。
- 保持业务字段、校验、无障碍标签和交互语义；只替换展示层，不绕过 shadcn 组件封装直接复制另一套 primitive。
- Tailwind 类名用标准刻度，避免可改写的任意值（如 `min-w-[220px]` → `min-w-55`）；详见 [CODING_STANDARDS.md](./CODING_STANDARDS.md)「Tailwind 类名」。
- 新增组件：在 `apps/web` 下执行 `pnpm dlx shadcn@latest add <name>`（双份 `components.json` 会把 UI 写入 `packages/ui`）。
- 兼容 Button：`import { Button } from '@silky/ui'` 仍支持 `primary|secondary|ghost|destructive`（映射到 shadcn `default|outline|ghost|destructive`）。
- 语义色：`--primary` = SAP blue（深色用 sky）；主题在 `packages/ui/src/styles/globals.css`。
- 主题切换（View Transition 圆形扩散）约定与真机坑见下节「主题切换动画」。
- 滚动条使用原生滚动行为和主题语义色，不引入自绘滚动逻辑；主题变量变化应同步更新滚动条颜色。
- Agent skill：仓库内 [`.cursor/skills/shadcn`](../.cursor/skills/shadcn/SKILL.md)（官方 [shadcn-ui/ui](https://github.com/shadcn-ui/ui)）。
- 卡片仅包裹清晰交互单元；默认列表/详情不是卡片墙。
- 空状态：短说明 + 一个 CTA。
- 加载：表格用骨架；保留状态占位并协调首屏请求，避免接口分批返回导致页面结构反复显隐；除首次鉴权外少用整页 spinner。

### 主题切换动画

实现：`ThemeProvider` / `ThemeToggle`（`apps/web`）+ `packages/ui/src/styles/globals.css` 中 `silky-theme-reveal`。

**设计（勿改视觉契约）**

- 整页 View Transition **圆形扩散**，从主题按钮中心展开；明→暗 / 暗→明沿用现有 old/new 角色（扩散 vs 反向收缩）。
- 不要给各业务组件单独加主题色 transition；`html.theme-snapshot` 期间禁用组件 transition；尊重 `prefers-reduced-motion`；无 View Transition API 时瞬时切换。
- 不要用「动画期间隐藏主题按钮 / 推迟换图标」等方式掩盖引擎 bug——那会偏离原设计。

**实现约束（真机）**

- **圆心用百分比，勿在 VT 伪元素上依赖 `px`**：Chrome（约 148+，含 Android）会把 `clip-path` 里的 `px` 按设备像素解析，高 DPR 下圆心/半径约缩小一半，右侧按钮看起来像从中间偏左冒出。可注入烘焙了 `%` 的 `@keyframes`（VT 伪元素常不继承 `html` 上的 CSS 变量）。
- **按「上方地址栏占用高度」补偿，勿按浏览器品牌一刀切**：View Transition 使用 Snapshot Containing Block（可含顶栏区域），`getBoundingClientRect` / 点击坐标是布局视口。顶栏在上方（Chrome、多数国产）时圆心会偏上；底栏在下方（如夸克）时布局与快照顶对齐，无需下移。用布局 `(0,0)` 探针的 VT group translate，或「快照高度 − 布局高度」仅在顶栏占用时作 inset；夸克 / 微信 WebView 等快照≈布局则 inset 为 0。
- **只动画 `root`**：`::view-transition-new/old(*)` 默认 `animation: none`，圆圈只挂在 `(root)`。主题按钮设 `view-transition-name: none`，避免月亮/太阳各自成层、一黑一白叠在一起。
- 顶栏图标按钮（含主题/语言）：避免 `active:translate-y-px` 位移反馈（在 `bg-muted` 顶栏上像抖动）；图标 ghost 用前景 wash 作按下态。
- **连点与清理**：扩散进行中忽略重复点击；结束或卸载时清掉原点探针、注入的 keyframes、`theme-snapshot`，避免残留。

## 字体与密度

- UI 优先苹方（`PingFang SC` → 冬青黑体 / 微软雅黑）；Windows 拉丁优先 Segoe UI，再回退 Source Sans 3；编码/SKU 用 IBM Plex Mono — 避免 Inter/Roboto/Arial 默认脸。
- 勿对全局套 Tailwind `antialiased`（灰度抗锯齿会让中文发虚）；保持系统 ClearType / 亚像素渲染。
- 标签与控件垂直间距默认 `0.625rem`（`Field` / `.field` / 堆叠 `label`）；勿再把 label→input 压成 `gap-1`。
- 默认舒适密度；可选紧凑模式给重度用户。
- 表格数字右对齐；币种与数量格式统一。

## 反馈

- 成功 / 非阻塞错误用 Toast。
- 表单字段内联错误。
- 不可逆库存 / 订单操作需确认对话框。

## 弹窗遮罩关闭

真源：`@silky/ui` → `DIALOG_MASK`（对齐 EasyPost 约定）。`Dialog` 支持 `mask="form" | "view"`，映射 Base UI `disablePointerDismissal`。

| 类型            | 用法                                                | 行为                                  |
| --------------- | --------------------------------------------------- | ------------------------------------- |
| 含表单 / 可编辑 | `<Dialog mask="form">` / `DIALOG_MASK.form`         | **不可**点遮罩关闭，只能关按钮 / 取消 |
| 纯展示 / 预览   | `<Dialog mask="view">`（默认） / `DIALOG_MASK.view` | **可以**点遮罩关闭                    |

- 混合弹窗（详情兼表单）：按当前模式切换，或整窗按「有表单」处理。
- Esc / 右上角关闭 / Footer 取消仍可关闭；仅禁止点遮罩误关。

## 国际化

- UI/API 共享文案走 `@silky/i18n`（默认中文；壳层/登录/通用错误已双语；业务面板分模块迁移）。
- 代码标识符仍用英文（见命名约定）。

## 无障碍

- 导航与对话框可键盘操作。
- 文字与关键状态色（成功 / 警告 / 危险）对比度足够。
- 库存状态不要只靠颜色区分。

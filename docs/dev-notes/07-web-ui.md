# 7. Web UI：Tailwind v4 + shadcn/ui

> [开发笔记目录](../DEV_NOTES.md) · [English](../dev-notes-en/07-web-ui.md)

---

- 主题与组件源码在 `packages/ui`（`src/styles/globals.css`、`src/components/*`）；`apps/web` 通过相对路径 `@import` 该 CSS，并配置 PostCSS/`@tailwindcss/postcss`。
- 双份 `components.json`（`apps/web` + `packages/ui`）走 monorepo 安装：在 `apps/web` 执行 `pnpm dlx shadcn@latest add <component>`。
- 官方 Cursor skill 已入库：`.cursor/skills/shadcn/`（同步自 [shadcn-ui/ui](https://github.com/shadcn-ui/ui)）。另有一份在 `.agents/skills/shadcn/`。
- tsconfig 的 `@silky/ui/*` → `packages/ui/src/*` 会覆盖 package exports；CSS 请用相对路径或保证 `src/styles.css` / `src/globals.css` 转发文件存在。
- **React 19.3 事件类型**：`@types/react` 已弃用 `FormEvent`（类型上并不对应真实 DOM 事件）。表单 `onSubmit` 处理器请用 `SubmitEvent`（`import { type SubmitEvent } from 'react'`）；按场景也可改用 `ChangeEvent` / `InputEvent` / `SyntheticEvent`。面板与登录页已统一为 `SubmitEvent`。

### 后台滚动与侧边栏固定

`AppShell` 外壳使用 `h-dvh` + `overflow-hidden` 固定在视口内；侧栏和主内容区各自拥有滚动容器，侧栏用 `overflow-y-auto`，主区用 `overflow-y-auto` + `scrollbar-gutter: stable`。不要把页面滚动交给 document，也不要只用 `position: fixed` 而不处理两列占位。`.page` / `.panel` 需保持 `min-width: 0`，避免宽内容造成横向溢出和滚动区域变化。

**响应式**：壳层断点为 Tailwind `lg`（1024）— `max-lg` 隐藏固定侧栏，改用 Sheet 抽屉；内容密度为 `md`（768）。JS 侧用 `apps/web/src/hooks/use-media-query.ts` 的 `SHELL_MEDIA_QUERY`，与 `lg:` 同源。导航 UI 抽在 `ConsoleNavPanel`，桌面 `aside` 与移动 Sheet 复用；路由变化与断点切换时关闭抽屉。主区 padding：`p-3 md:p-5 lg:p-6`。不要写死永远双栏的 `grid-cols-[240px_…]`（须带 `lg:`），也不要另起自定义 800px 断点或手机卡片列表第二套 UI。

### 浅色 / 深色主题

- 主题由 `apps/web/src/components/theme-provider.tsx` 统一维护，`silky-erp-theme` 写入 `localStorage`，并在 `<html>` 上切换 `.dark`。登录页与后台共用 `ThemeToggle`，不要各自实现独立状态。
- 颜色应在 `packages/ui/src/styles/globals.css` 的语义 CSS 变量（`--background`、`--foreground`、`--card`、`--sidebar` 等）中成对定义；组件优先使用 `bg-background`、`text-foreground` 等语义 token，避免写死浅色背景，否则暗色主题会出现局部不跟随。
- 当前切换使用 View Transition API 做点击位置圆形扩散，并禁用快照期间的子元素 transition，避免卡片、按钮和文字各自变色不同步；不支持该 API 或系统要求减少动态效果时直接切换。不要恢复全局逐元素主题色 transition。
- 圆形扩散实现约束（改动前先读 `UI_GUIDELINES.md`「主题切换动画」）：clip-path 圆心用 `%`（勿在 VT 伪元素上依赖 `px`，高 DPR 会偏左）；用探针补偿顶部地址栏与 SCB 的高度差（勿按浏览器品牌硬编码）；只动画 `root`，主题按钮 `view-transition-name: none`（防日月双图标叠层）；扩散中忽略连点并清理探针/keyframes。不要用隐藏切换钮、延后换图标等方式绕开原视觉契约。
- 原生滚动条使用语义色并随主题变化；不要为了定制外观引入 JavaScript 虚拟滚动。
- App Router 首屏在客户端读取主题偏好；若需要消除刷新时短暂闪烁，应另行设计服务端可读的主题偏好（例如 cookie），不要在服务端渲染阶段访问 `localStorage`。

### 后台首屏加载与布局稳定

- 固定视口 shell 保证 document 高度不随页面内容变化；长内容在主内容滚动区内滚动。检查时分别观察 `document.documentElement.scrollHeight`、`main.clientHeight` 和 `main.scrollHeight`，不要把内容区正常变长误判为视口跳动。
- 首屏使用稳定 skeleton / 状态占位，避免首批请求先后返回时整块区域反复显隐；固定状态提示的占位高度。给页面和面板设置 `min-width: 0`，避免横向溢出挤压布局。
- 采购 / 销售等刷新回调不要依赖请求返回后才填充的表单默认值，否则默认值更新会改变 callback 身份并触发整组重复请求。使用函数式状态更新；库存等多请求页面应并行加载，并在初次数据加载状态协调完成后显示内容。

### 登录前先确认 API 与数据库就绪（避免首次登录失败）

只检查 `/api/v1/health` 只能证明健康路由可响应，不代表数据库已连通、初始化和 seed 已完成。登录请求不应以首次提交作为“唤醒”后台/数据库的探测手段。

- 后端 `/api/v1/health/ready` 执行数据库 `SELECT 1`；前端登录前轮询该就绪端点，成功后再发送 `/auth/login`，有界等待超时则向用户明确报错，不要吞掉登录错误或伪装成认证失败。
- 本地开发中 API 与 Web 是分别启动的；排查首登失败时先看 API 启动日志、`/health`、`/health/ready`，再检查浏览器 Network 面板中的登录请求状态和响应。若 API 使用 Neon/Postgres，也要区分数据库冷启动/连接未就绪与用户名密码错误。
- 增改 readiness 行为时同时验证：API 类型检查、Web 类型检查、就绪端点返回，以及 API 未就绪时前端会等待并在超时后给出明确提示。

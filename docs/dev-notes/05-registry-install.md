# 5. 注册表与安装

> [开发笔记目录](../DEV_NOTES.md) · [English](../dev-notes-en/05-registry-install.md)

---

- 本机可能使用 `registry.npmmirror.com`（见 `pnpm config get registry`）。
- **安全审计**始终加：`--registry https://registry.npmjs.org`。
- `allowBuilds` 中关闭了 `better-sqlite3` 原生编译（Windows 无 VS C++ 时易失败）；本地 SQLite 走 **sql.js**。

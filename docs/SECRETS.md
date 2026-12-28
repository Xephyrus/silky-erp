# 密钥与环境变量

> 中文（默认） · [English](./SECRETS_EN.md)

## 规则

1. 真实凭据只放在本地 `.env` / `.env.docker`、CI Secret 或密钥管理服务。
2. 提交 `.env.example` / `.env.docker.example` 时**仅用占位符**。
3. 切勿把生产 / Neon 密码贴进聊天、Issue、提交或截图。
4. 一旦暴露，在提供商控制台**立即轮换**。

## 双库模式

| `DB_TYPE`        | 用途                           | 必需变量                      |
| ---------------- | ------------------------------ | ----------------------------- |
| `sqlite`（默认） | sql.js 本地快启（无需 VS C++） | `SQLITE_PATH`                 |
| `postgres`       | Neon / 团队共享库              | `DATABASE_URL`，可选 `DB_SSL` |

切换模式只需改环境变量，无需改代码。

## Neon 检查清单

1. 在 Neon 控制台创建角色/密码。
2. 将 URL 写入本地 `.env` 的 `DATABASE_URL`。
3. 设置 `DB_TYPE=postgres`。
4. 提交前确认 `.env` 已被 gitignore。

# Secrets & environment

> [中文](./SECRETS.md) · English

## Rules

1. Real credentials live only in local `.env` / `.env.docker`, CI secret stores, or a secrets manager.
2. Commit `.env.example` / `.env.docker.example` with **placeholders only**.
3. Never paste production / Neon passwords into chat, issues, commits, or screenshots.
4. If a credential was exposed, **rotate it immediately** in the provider console.

## Dual database modes

| `DB_TYPE`          | Purpose                                         | Required vars                     |
| ------------------ | ----------------------------------------------- | --------------------------------- |
| `sqlite` (default) | Fast local boot via sql.js (no VS C++ required) | `SQLITE_PATH`                     |
| `postgres`         | Neon / shared team DB                           | `DATABASE_URL`, optional `DB_SSL` |

Switching modes does not require code changes — only env.

## Neon checklist

1. Create a role/password in Neon console.
2. Put the URL into local `.env` as `DATABASE_URL`.
3. Set `DB_TYPE=postgres`.
4. Confirm `.env` is gitignored before any commit.

---
name: Admin panel authentication
description: How the /admin routes and UI are gated behind a shared secret
---

The `/api/admin/*` backend routes and the `/admin` frontend page are gated by a single shared secret (`ADMIN_SECRET` env var), sent as the `x-admin-secret` header. The middleware fails closed: if `ADMIN_SECRET` is unset, all admin requests are rejected (403), not allowed through.

**Why:** Admin reports/db-status/reset/seed endpoints previously had zero auth (flagged in code review as broken access control) — anyone could view/moderate reports or wipe the database.

**How to apply:** When adding new `/api/admin/*` endpoints, no extra per-route auth is needed — they inherit the middleware automatically. On the frontend, `Admin.tsx` stores the secret in `sessionStorage` and shows a lock-screen gate until it's entered; `apiRequest` takes an optional 4th `extraHeaders` param used to attach `x-admin-secret` to admin calls. If `ADMIN_SECRET` is never set by the user, the admin panel is effectively unusable by design (fail closed) — this is expected, not a bug.

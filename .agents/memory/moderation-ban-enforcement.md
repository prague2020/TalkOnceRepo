---
name: Moderation & ban enforcement
description: How account bans are enforced across the API for Apple Guideline 2.1 content moderation compliance
---

Account suspension (ban) must be enforced at the API-gateway level, not just at login, or a
user who is already logged in (client holds `x-user-id`/local auth state) can keep using the
app indefinitely after being banned.

**Why:** Apple 2.1 review requires that reported/abusive users can actually be blocked from
using the service, not just prevented from a future login.

**How to apply:** A single Express middleware mounted on `/api` (excluding `/admin`, `/health`,
`/auth/*`) resolves the `x-user-id` header to a real user and rejects with 403 if `isBanned` is
true. This covers all authenticated/anonymous-mapped routes in one place rather than adding ban
checks to every route handler individually. When adding a new top-level moderation/account-state
flag in the future (e.g. suspended, shadow-banned), extend this same middleware rather than
sprinkling checks across routes.

Also note: don't assume a boolean flag name is on the table you expect just because it appears
in schema.ts — `isBanned` already existed on `groupMembers` (per-group kick) before being added
to `users` (account-wide suspension); these are different concerns on different tables.

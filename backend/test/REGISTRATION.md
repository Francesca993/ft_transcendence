# Registration

`POST /api/auth/register` accepts `email`, `password` and `displayName`.
Email is trimmed and lowercased; display name is trimmed. Passwords are preserved
exactly and must contain 15–128 characters. Email is limited to 254 characters
and display name to 1–80. Unknown fields, including roles, are rejected.

Success returns HTTP 201 and the user's id, email, display name, avatar URL,
system role, preferred language and creation date. Passwords and hashes are
never returned. Duplicate email returns 409 with `EMAIL_ALREADY_EXISTS`;
invalid input returns 400 with the existing `VALIDATION_ERROR` format.
New users receive `avatarUrl: "default.png"` (a non-null filename).
Registration creates a USER account; it does not log the user in or set cookies.

Passwords use Node's asynchronous scrypt with a random 16-byte salt and
N=131072, r=8, p=1. The database stores algorithm, parameters, salt and hash
in a self-contained string. Login verification is a separate future task.
Reference: https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html

From the repository root, run:

```bash
bash scripts/test-registration.sh
```

The runner builds the backend, starts a separate temporary PostgreSQL database,
applies repository migrations and runs HTTP tests against the real Nest app.
It removes its own test containers and data on exit. It does not expose a
database port or use development volumes. Docker must be running.

The same suite runs as the `registration` job in GitHub CI and through
`scripts/ci.sh registration` (also included in `scripts/ci.sh all`).

The tests cover persistence and password hashing, duplicate and concurrent
registrations, validation and attempted role/hash injection. For direct Vitest
execution, provide `TEST_DATABASE_URL` pointing to an already migrated database
whose name ends in `_test`. Tests remove only their own uniquely prefixed users.

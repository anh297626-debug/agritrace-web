# Security Specification — AgriTrace AI Multi-Provider Auth

## 1. Data Invariants
1. Default-deny catch-all: every path outside `/users/{userId}/private/profile` is denied for both reads and writes.
2. PII Isolation: user email, displayName, and photoURL live strictly at `/users/{userId}/private/profile`, readable and writable only by the owning authenticated UID (`request.auth.uid == userId`).
3. No `list` operations are allowed on `/users` or `/users/{userId}/private` to prevent user enumeration.
4. On `create`, `uid` must equal `request.auth.uid`, required keys must exist (`uid`, `displayName`, `provider`, `createdAt`, `updatedAt`), only allowed keys may exist, `createdAt == request.time`, and `updatedAt == request.time`.
5. On `update`, `uid` and `createdAt` are immutable, `updatedAt == request.time`, and only allowlisted profile fields (`displayName`, `email`, `provider`, `photoURL`, `updatedAt`) may change.
6. Document IDs are hardened via `isValidId()` (`^[a-zA-Z0-9_\-]+$`, `size() <= 128`).
7. All strings enforce strict `.size()` limits matching `firebase-blueprint.json`.

## 2. Dirty Dozen Adversarial Payloads
1. **Unauthenticated read**: `GET /users/abc/private/profile` without auth -> DENIED.
2. **Cross-user read**: `GET /users/victim/private/profile` as `attacker` -> DENIED.
3. **Collection listing / scraping**: `LIST /users/abc/private` -> DENIED.
4. **Identity spoofing on create**: `CREATE /users/alice/private/profile` with `{ uid: "bob" }` as `alice` -> DENIED.
5. **Shadow field injection**: `CREATE` with extra field `isAdmin: true` -> DENIED (`hasOnly`).
6. **Privilege escalation on update**: `UPDATE` adding `role: "admin"` -> DENIED (`affectedKeys().hasOnly`).
7. **Immutable UID tamper**: `UPDATE` changing `uid` -> DENIED.
8. **Immutable createdAt tamper**: `UPDATE` changing `createdAt` -> DENIED.
9. **Spoofed timestamp**: `CREATE` with client timestamp instead of `request.time` -> DENIED.
10. **ID poisoning**: `CREATE /users/a$b/private/profile` or >128 char ID -> DENIED (`isValidId`).
11. **Value poisoning**: `CREATE` with 5000-char `displayName` or `provider: "hacker"` -> DENIED.
12. **Wrong sub-doc path**: `CREATE /users/alice/private/other` -> DENIED (`docId == 'profile'`).

# Cybernaut Minutos — Workspace Rules

## Architecture & Stack
- Monorepo using npm workspaces: `packages/shared`, `apps/api`, `apps/web`.
- PostgreSQL is the single source of truth for relational business data via Prisma (`prisma/schema.prisma`).
- Backend: Node.js + Express + TypeScript (`/api/v1`) + Socket.IO.
- Frontend: React + TypeScript + Tailwind CSS.
- Uploaded files (salary slips, employee documents, task attachments) must use private storage (`STORAGE_DRIVER=local` in `./storage` for dev, or S3-compatible object storage) and short-lived HMAC-signed authorized download links—never public static URLs or large binary DB columns.

## Non-Negotiable Engineering & Security Rules
1. Enforce authentication, RBAC permissions, organization scope, and resource ownership/membership on every backend endpoint. Deny by default.
2. Hash passwords with Argon2id (or bcrypt with strong work factor). Keep auth tokens in `HttpOnly`, `SameSite=Lax` cookies—never `localStorage`. Protect mutating endpoints against CSRF.
3. Validate all requests server-side using shared Zod schemas from `@cybernaut/shared`.
4. Store all timestamps in UTC and format to the user's timezone in the UI.
5. Use `Decimal`/`NUMERIC` types for monetary values—never floats.
6. Audit sensitive actions (role changes, salary access/upload, leave approval/rejection, attendance corrections, employee edits, security/system events). Super Admins cannot bypass auditability.
7. Never commit `.env`, secrets, or plaintext passwords. Keep `.env.example` up to date.
8. Do not implement unapproved GPS tracking, biometric integrations, automated payroll calculations, or intern certificate generation.

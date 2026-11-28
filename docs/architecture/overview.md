# Cybernaut Minutos — Architecture Overview

## 1. Monorepo Architecture
Cybernaut Minutos is structured as an npm workspaces monorepo:
- `packages/shared`: Shared TypeScript types, RBAC role & permission constants, status transition workflows, and Zod validation schemas (`@cybernaut/shared`).
- `apps/api`: Node.js + Express + TypeScript REST API (`/api/v1`), Socket.IO real-time server, Prisma ORM client, and static SPA delivery (`@cybernaut/api`).
- `apps/web`: React + TypeScript + Tailwind CSS role-based single-page application (`@cybernaut/web`).
- `prisma/`: PostgreSQL schema (`schema.prisma`), repeatable SQL migrations, and idempotent seed script (`seed.ts`).

## 2. Database Design (PostgreSQL)
PostgreSQL is the single source of truth for all relational business records:
- Primary keys use UUIDs across all tables.
- Timestamps are persisted in UTC (`timestamptz`) and formatted into the user's timezone in the UI.
- Monetary values (`salary_structures`, `salary_records`) use PostgreSQL `NUMERIC(12, 2)` / Prisma `Decimal`.
- Flexible structured metadata (e.g., `employee_profiles.skills`, `audit_logs.metadata`, `system_settings.value`) uses `JSONB`.

## 3. Authentication, Sessions & RBAC
- Passwords are hashed with Argon2id.
- Browser authentication uses `HttpOnly`, `SameSite=Lax` cookies (`cm_access`, `cm_refresh`) rather than `localStorage`.
- Mutating requests are protected by double-submit CSRF validation (`cm_csrf` cookie + `X-CSRF-Token` header).
- Refresh tokens are opaque high-entropy tokens stored as SHA-256 hashes in `sessions`, rotated on refresh, and revoked immediately on logout, password reset, or reuse detection.
- Optional RFC 6238 TOTP MFA is supported with AES-256-GCM encrypted secrets.
- Every protected endpoint enforces authentication, granular RBAC permission checks (deny by default), organization scoping, and resource ownership/project membership.

## 4. Private File Storage & Real-Time Updates
- Uploaded files (salary slips, employee documents, task attachments) are stored outside public web roots (`STORAGE_DRIVER=local` in `./storage` for dev, or S3-compatible object storage).
- Downloads require authentication and a short-lived HMAC-signed download token bound to the requesting user ID and resource.
- Socket.IO authenticates connections via the `cm_access` cookie and enforces room membership for user notifications and project discussion threads.

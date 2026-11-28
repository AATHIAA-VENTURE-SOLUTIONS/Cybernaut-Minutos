# Cybernaut Minutos API Reference (`/api/v1`)

All protected routes require a valid session (`cm_access` HttpOnly cookie or Bearer token) and enforce server-side RBAC + organization/resource scoping. Mutating cookie-authenticated requests require `X-CSRF-Token`.

## Health
- `GET /api/v1/health` — Verifies API and PostgreSQL connectivity.

## Auth (`/api/v1/auth`)
- `GET /csrf` — Issues a CSRF token cookie.
- `POST /login` — Authenticates email/password (+ optional TOTP `mfaCode`), sets HttpOnly cookies.
- `POST /refresh` — Rotates refresh token and detects token reuse.
- `POST /logout` — Revokes active session and clears cookies.
- `POST /forgot-password` — Issues single-use password reset token hash.
- `POST /reset-password` — Resets password and revokes all active sessions.
- `POST /change-password` — Updates authenticated user password.
- `GET /me` — Returns current user, roles, permissions, employee profile, and feature flags.
- `POST /mfa/setup`, `POST /mfa/enable`, `POST /mfa/disable` — Manages TOTP MFA.

## Users, Roles & Governance
- `GET/POST /api/v1/users`, `GET/PATCH /api/v1/users/:id`, `PATCH /api/v1/users/:id/roles`
- `GET /api/v1/roles`, `GET /api/v1/roles/permissions`, `PATCH /api/v1/roles/:id/permissions`
- `GET/POST /api/v1/organizations`, `PATCH /api/v1/organizations/:id`
- `GET/POST /api/v1/departments`, `PATCH /api/v1/departments/:id`
- `GET/POST /api/v1/designations`, `PATCH /api/v1/designations/:id`
- `GET/POST /api/v1/events`, `PATCH /api/v1/events/:id`
- `GET/PUT /api/v1/settings`
- `GET /api/v1/audit-logs`, `GET /api/v1/security-events`

## People & Internships (`/api/v1/employees`)
- `GET/PATCH /me` — Self-service personal profile updates.
- `GET/POST /`, `GET/PATCH /:id` — Directory (HR/Admin full org; Manager scoped to team).
- `GET/POST /:id/documents`, `GET /documents/:docId/download-token`
- `GET/POST /internships/feedback`, `GET/POST /internships/learning`

## Projects & Tasks
- `GET/POST /api/v1/projects`, `GET/PATCH /api/v1/projects/:id`, `POST/DELETE /api/v1/projects/:id/members`
- `POST/PATCH /api/v1/projects/:id/milestones`
- `GET/POST /api/v1/tasks`, `GET/PATCH /api/v1/tasks/:id`
- `POST /api/v1/tasks/:id/submit`, `POST /api/v1/tasks/:id/review`
- `POST /api/v1/tasks/:id/comments`, `POST /api/v1/tasks/:id/attachments`, `GET /api/v1/tasks/attachments/:attachmentId/download-token`

## Attendance, Leave & Payroll
- `GET /api/v1/attendance`, `POST /attendance/check-in`, `POST /attendance/check-out`
- `GET/POST /api/v1/attendance/corrections`, `POST /attendance/corrections/:id/review`
- `GET/POST /api/v1/leave-requests`, `POST /leave-requests/:id/approve`, `POST /leave-requests/:id/reject`, `POST /leave-requests/:id/cancel`
- `GET/POST /api/v1/leave-requests/types`, `GET/PUT /api/v1/leave-requests/balances`
- `GET /api/v1/salary-slips/me` — Own salary slips & structure only.
- `GET/POST /api/v1/salary-slips`, `GET /api/v1/salary-slips/:id/download-token` — Restricted HR payroll upload & short-lived download tokens.
- `GET/PUT /api/v1/structures`, `GET/POST /api/v1/records`

## Communication, Support, Notifications, Reports & Files
- `GET/POST /api/v1/announcements`, `PATCH /api/v1/announcements/:id`
- `GET/POST /api/v1/discussions`, `POST /api/v1/discussions/:id/posts`
- `GET/POST /api/v1/support-tickets`, `PATCH /api/v1/support-tickets/:id`, `POST /api/v1/support-tickets/:id/comments`
- `GET /api/v1/notifications`, `POST /notifications/:id/read`, `POST /notifications/read-all`, `GET/PATCH /notifications/preferences`
- `GET /api/v1/reports/dashboard`, `/reports/projects`, `/reports/tasks`, `/reports/attendance`, `/reports/leave`, `/reports/employees` (`?format=csv` for CSV export)
- `GET /api/v1/files/download?token=...` — Authenticated, user-bound, short-lived private file streaming.

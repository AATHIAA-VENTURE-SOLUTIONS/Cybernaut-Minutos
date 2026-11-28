# ADR-001: Stack, Security Controls, and Scope Boundaries

## Context
The Cybernaut Minutos blueprint defines a centralized Project Management Suite for six roles (`SUPER_ADMIN`, `ADMIN`, `HR`, `MANAGER`, `EMPLOYEE`, `INTERN`) covering people management, projects, tasks, attendance, leave, restricted salary slips, announcements, discussions, support tickets, reports, and governance.

## Decisions
1. **Single Relational Database (PostgreSQL + Prisma)**: All transactional and relational entities live in PostgreSQL. No secondary document store is introduced; limited metadata uses PostgreSQL `JSONB`.
2. **Cookie-Based Session + Refresh Rotation + CSRF**: Access and refresh tokens stay in `HttpOnly`, `SameSite=Lax` cookies. Mutating requests validate a matching `X-CSRF-Token` header.
3. **Private Storage with Signed Tokens**: Salary slips, employee documents, and task attachments never use public URLs or large binary database columns.
4. **Immutable Audit Trail**: Role changes, user lifecycle updates, salary operations, employee edits/documents, leave approvals/rejections, attendance corrections, support escalations, and system setting updates always record an `audit_logs` entry. Super Administrators cannot bypass or disable auditability.
5. **Unconfirmed Features Excluded (Section 15)**:
   - Attendance uses manual check-in/out and HR-reviewed corrections; GPS tracking and biometric integrations are intentionally excluded.
   - Payroll stores salary structures, salary records, and HR-uploaded salary slips; automated payroll calculation engines are intentionally excluded.
   - Internships track mentor feedback, assigned work, and optional learning resources; automated certificate generation is intentionally excluded.

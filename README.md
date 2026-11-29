# Cybernaut Minutos

Centralized, role-based Project Management & Workforce Operations Suite built with PostgreSQL, Prisma, Express + TypeScript, Socket.IO, React, and Tailwind CSS.

## Roles Implemented
1. **Super Administrator (`SUPER_ADMIN`)** — Platform governance, organizations, administrator accounts, roles & permissions, security events, immutable audit logs, system settings, global reports, support escalation.
2. **Administrator (`ADMIN`)** — Organization & department setup, designations, employee/intern account lifecycle, projects, company events, announcements, support queue, organization reports.
3. **Human Resources (`HR`)** — Employee records, onboarding, private employee documents, attendance review & corrections, leave types/balances/approvals, restricted salary structures & salary slips, HR announcements, HR reports.
4. **Manager (`MANAGER`)** — Assigned projects, milestones, team allocation, task assignment & review, project discussions, team workload view, intern mentor feedback, manager reports.
5. **Employee (`EMPLOYEE`)** — Own profile, assigned projects/tasks, task submission & comments/attachments, check-in/out attendance, leave requests, own salary slips (when enabled), announcements, support tickets.
6. **Intern (`INTERN`)** — Own profile, assigned internship projects/tasks, progress updates, mentor feedback, optional learning resources, attendance, leave requests, discussions, announcements, support.

## Quick Start (Local Development)

### 1. Install Dependencies
```bash
npm install
```

### 2. Configure Environment
Copy `.env.example` to `.env` and fill in your local PostgreSQL connection string, strong random secrets (`JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `FILE_SIGNING_SECRET`, `MFA_ENCRYPTION_KEY`), and `SEED_DEMO_PASSWORD`:
```bash
cp .env.example .env
```
By default `PORT=3369`, serving both the React UI and `/api/v1` REST + Socket.IO API on `http://localhost:3369`.

### 3. Start PostgreSQL
- **Option A — Docker Compose (Recommended):**
  ```bash
  docker compose up -d postgres
  ```
- **Option B — Built-in Local PostgreSQL Runner (no Docker required):**
  ```bash
  npm run db:local
  ```

### 4. Run Migrations & Seed Data
```bash
npm run db:generate
npm run db:migrate
npm run db:seed
```

Seeded local development users (set `SEED_DEMO_PASSWORD` in your local `.env` before running `npm run db:seed`; **never use demo credentials in production**):

| Role | Name | Employee ID | Login Email | Password |
| :--- | :--- | :--- | :--- | :--- |
| Super Administrator | Aarav Mehta | `CYB-001` | `superadmin@cybernaut.local` | `Cybernaut@2026!` (from `.env`) |
| Administrator | Priya Nair | `CYB-002` | `admin@cybernaut.local` | `Cybernaut@2026!` (from `.env`) |
| Human Resources | Kavya Sharma | `CYB-003` | `hr@cybernaut.local` | `Cybernaut@2026!` (from `.env`) |
| Manager | Rohan Kulkarni | `CYB-004` | `manager@cybernaut.local` | `Cybernaut@2026!` (from `.env`) |
| Employee | Diya Krishnan | `CYB-005` | `employee@cybernaut.local` | `Cybernaut@2026!` (from `.env`) |
| Intern | Vikram Patel | `INT-101` | `intern@cybernaut.local` | `Cybernaut@2026!` (from `.env`) |

### 5. Build & Run
```bash
npm run build
npm start
```
Open `http://localhost:3369`.

For hot-reloading development (API on `3369` + Vite dev server on `5173` proxying `/api` and `/socket.io`):
```bash
npm run dev
```

## Deploy to Render
The repository includes [`render.yaml`](render.yaml) for one-click Blueprint deployment (Render PostgreSQL + unified Node.js Web Service running `npm run build:render` and `npm run start:render`). See [Render Deployment Guide](docs/deployment/render.md) for step-by-step instructions.

## Verification Commands
```bash
npm run lint
npm run typecheck
npm test
npm run build
```

## Documentation
- [Render Deployment Guide](docs/deployment/render.md) (`render.yaml` Blueprint)
- [Architecture Overview](docs/architecture/overview.md)
- [ADR-001: Stack & Security Decisions](docs/decisions/ADR-001-stack-and-security.md)
- [API Endpoint Reference](docs/api/endpoints.md)

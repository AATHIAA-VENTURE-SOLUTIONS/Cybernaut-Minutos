# Deploying Cybernaut Minutos to Render

This repository includes a Render Blueprint (`render.yaml`) that provisions:
1. **`cybernaut-minutos-db`**: Managed PostgreSQL database.
2. **`cybernaut-minutos`**: Unified Node.js Web Service serving the React frontend, `/api/v1` REST API, and Socket.IO over HTTPS.

## Option A — Blueprint Deploy (Recommended)

1. Push your repository to GitHub (already configured in `origin`).
2. Log in to [Render](https://dashboard.render.com/) and click **New + -> Blueprint**.
3. Connect the `AATHIAA-VENTURE-SOLUTIONS/Cybernaut-Minutos` repository.
4. Render automatically reads `render.yaml`. When prompted for the unsynced environment variables:
   - `BOOTSTRAP_ADMIN_EMAIL`: Email address for the initial Super Administrator account (for example, `admin@yourdomain.com`).
   - `BOOTSTRAP_ADMIN_PASSWORD`: Strong initial password (minimum 8 characters; uppercase, lowercase, number, and symbol).
5. Click **Apply**. Render will:
   - Install dependencies (`npm install --include=dev`), generate Prisma Client, and build `shared`, `web`, and `api` (`npm run build:render`).
   - Apply PostgreSQL migrations (`prisma migrate deploy`), bootstrap all six RBAC roles/permissions and your initial Super Administrator (`node apps/api/dist/bootstrap.js`), and start the server (`npm start`).
   - Verify `/api/v1/health` returns HTTP `200`.

## Option B — Manual Web Service + PostgreSQL Setup

If creating services manually in Render instead of using the Blueprint:
- **PostgreSQL Database**: Create a Render PostgreSQL instance and copy its **Internal Database URL**.
- **Web Service**:
  - **Runtime**: Node
  - **Build Command**: `npm run build:render`
  - **Start Command**: `npm run start:render`
  - **Health Check Path**: `/api/v1/health`
  - **Environment Variables**:
    - `NODE_ENV=production`
    - `COOKIE_SECURE=true`
    - `DATABASE_URL=<Render Internal Database URL>`
    - `APP_ORIGIN=https://<your-service>.onrender.com`
    - `CORS_ORIGINS=https://<your-service>.onrender.com`
    - Either `APP_SECRET` (one random string >= 32 chars, used to derive domain-separated keys) **or** all four individual secrets: `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `FILE_SIGNING_SECRET`, `MFA_ENCRYPTION_KEY` (each >= 32 random chars)
    - `BOOTSTRAP_ADMIN_EMAIL` and `BOOTSTRAP_ADMIN_PASSWORD`

## Troubleshooting: `Invalid environment variables` on Render
If Render fails at startup with missing `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `FILE_SIGNING_SECRET`, or `MFA_ENCRYPTION_KEY`, the service was created as a manual **Web Service** instead of a **Blueprint** (`render.yaml`). Either:
1. Deploy via **New + -> Blueprint** in Render so `render.yaml` auto-generates those secrets and creates the PostgreSQL database automatically, **or**
2. Open your existing Render Web Service -> **Environment** tab and add `APP_SECRET` (any random 32+ character string, e.g. generated with `openssl rand -hex 32`) along with `DATABASE_URL`, `BOOTSTRAP_ADMIN_EMAIL`, and `BOOTSTRAP_ADMIN_PASSWORD`, then click **Save, rebuild, and deploy**.

## Notes for Production Persistence
- On Render's **Free** tier, local filesystem storage (`./storage`) resets when the container restarts or redeploys. For persistent salary slips, employee documents, and task attachments in production, attach a Render Persistent Disk mounted at `./storage` (or configure an S3-compatible object store).
- Once your initial Super Administrator account is created and signed in, create your organization's `ADMIN`, `HR`, `MANAGER`, `EMPLOYEE`, and `INTERN` accounts from the **Users** screen.

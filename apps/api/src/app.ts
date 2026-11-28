import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import { env } from './config/env.js';
import { prisma } from './utils/prisma.js';
import { csrfProtection } from './middleware/csrf.js';
import { errorHandler } from './middleware/errorHandler.js';
import { authRouter } from './modules/auth/auth.routes.js';
import { usersRouter } from './modules/users/users.routes.js';
import { rolesRouter } from './modules/roles/roles.routes.js';
import { organizationRouter } from './modules/organization/organization.routes.js';
import { employeesRouter } from './modules/employees/employees.routes.js';
import { projectsRouter } from './modules/projects/projects.routes.js';
import { tasksRouter } from './modules/tasks/tasks.routes.js';
import { attendanceRouter } from './modules/attendance/attendance.routes.js';
import { leaveRouter } from './modules/leave/leave.routes.js';
import { payrollRouter } from './modules/payroll/payroll.routes.js';
import { announcementsRouter } from './modules/announcements/announcements.routes.js';
import { discussionsRouter } from './modules/discussions/discussions.routes.js';
import { supportRouter } from './modules/support/support.routes.js';
import { notificationsRouter } from './modules/notifications/notifications.routes.js';
import { reportsRouter } from './modules/reports/reports.routes.js';
import { auditRouter } from './modules/audit/audit.routes.js';
import { filesRouter } from './modules/files/files.routes.js';

export function createApp() {
  const app = express();

  app.set('trust proxy', 1);

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: ["'self'", 'data:'],
          connectSrc: ["'self'", 'ws:', 'wss:'],
          frameAncestors: ["'none'"],
        },
      },
    }),
  );

  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin || env.corsOrigins.includes(origin)) {
          callback(null, true);
        } else {
          callback(new Error('Not allowed by CORS'));
        }
      },
      credentials: true,
    }),
  );

  app.use(cookieParser());
  app.use(express.json({ limit: '1mb' }));
  app.use(csrfProtection);

  // Health probe
  app.get('/api/v1/health', async (_req, res) => {
    await prisma.$queryRaw`SELECT 1`;
    res.json({
      status: 'ok',
      service: 'cybernaut-minutos-api',
      timestampUtc: new Date().toISOString(),
    });
  });

  // Versioned REST API (/api/v1)
  const api = express.Router();
  api.use('/auth', authRouter);
  api.use('/users', usersRouter);
  api.use('/roles', rolesRouter);
  api.use('/', organizationRouter);
  api.use('/employees', employeesRouter);
  api.use('/projects', projectsRouter);
  api.use('/tasks', tasksRouter);
  api.use('/attendance', attendanceRouter);
  api.use('/leave-requests', leaveRouter);
  api.use('/leave', leaveRouter);
  api.use('/', payrollRouter);
  api.use('/announcements', announcementsRouter);
  api.use('/discussions', discussionsRouter);
  api.use('/support-tickets', supportRouter);
  api.use('/notifications', notificationsRouter);
  api.use('/reports', reportsRouter);
  api.use('/', auditRouter);
  api.use('/files', filesRouter);

  app.use('/api/v1', api);

  // 404 for unknown API paths
  app.use('/api/{*splat}', (_req, res) => {
    res.status(404).json({
      error: { code: 'NOT_FOUND', message: 'API endpoint not found.' },
    });
  });

  // Serve built React frontend when available (e.g., unified localhost:3369)
  const candidateWebDist = [
    path.resolve(process.cwd(), 'apps/web/dist'),
    path.resolve(process.cwd(), '../web/dist'),
  ];
  const webDist = candidateWebDist.find((dir) => fs.existsSync(path.join(dir, 'index.html')));

  if (webDist && env.NODE_ENV !== 'test') {
    app.use(express.static(webDist));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.join(webDist, 'index.html'));
    });
  }

  app.use(errorHandler);
  return app;
}

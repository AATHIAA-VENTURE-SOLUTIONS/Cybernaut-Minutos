import http from 'node:http';
import { Server as SocketIOServer } from 'socket.io';
import { createApp } from './app.js';
import { env } from './config/env.js';
import { ACCESS_COOKIE_NAME, resolveAuthFromToken } from './middleware/auth.js';
import { attachSocketServer } from './services/notifications.js';
import { ensureBootstrapped } from './bootstrap.js';
import { prisma } from './utils/prisma.js';

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  if (!cookieHeader) return {};
  const result: Record<string, string> = {};
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = decodeURIComponent(part.slice(idx + 1).trim());
    result[key] = val;
  }
  return result;
}

const app = createApp();
const server = http.createServer(app);

const io = new SocketIOServer(server, {
  cors: {
    origin: env.corsOrigins,
    credentials: true,
  },
});

io.use(async (socket, next) => {
  try {
    const cookies = parseCookies(socket.handshake.headers.cookie);
    const token = cookies[ACCESS_COOKIE_NAME];
    if (!token) return next(new Error('Authentication required'));
    const auth = await resolveAuthFromToken(token);
    socket.data.auth = auth;
    next();
  } catch {
    next(new Error('Unauthorized socket connection'));
  }
});

io.on('connection', (socket) => {
  const auth = socket.data.auth as Awaited<ReturnType<typeof resolveAuthFromToken>>;
  socket.join(`user:${auth.userId}`);
  socket.join(`org:${auth.organizationId}`);

  socket.on('project:join', async (projectId: string) => {
    if (typeof projectId !== 'string' || !projectId) return;
    const project = await prisma.project.findUnique({
      where: { id: projectId },
      include: { members: { select: { employeeId: true } } },
    });
    if (!project || project.organizationId !== auth.organizationId) return;

    const isAllowed =
      auth.permissions.has('projects:read_all') ||
      (auth.employeeId &&
        (project.managerId === auth.employeeId ||
          project.members.some((m) => m.employeeId === auth.employeeId)));

    if (isAllowed) {
      socket.join(`project:${projectId}`);
    }
  });
});

attachSocketServer(io);

async function start() {
  if (env.NODE_ENV !== 'test') {
    await ensureBootstrapped();
  }
  server.listen(env.PORT, '0.0.0.0', () => {
    console.log(`[api] Cybernaut Minutos listening on port ${env.PORT} (http://localhost:${env.PORT})`);
  });
}

start().catch((err) => {
  console.error('[api] Failed to start server:', err);
  process.exit(1);
});

async function shutdown() {
  console.log('[api] Shutting down...');
  server.close();
  await prisma.$disconnect();
  process.exit(0);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

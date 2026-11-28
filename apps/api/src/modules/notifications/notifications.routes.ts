import { Router } from 'express';
import { updateNotificationPreferencesSchema } from '@cybernaut/shared';
import { prisma } from '../../utils/prisma.js';
import { requireAuth, requirePermission } from '../../middleware/auth.js';
import { validateBody } from '../../middleware/validate.js';
import { notFound } from '../../utils/errors.js';

export const notificationsRouter = Router();

notificationsRouter.use(requireAuth);

notificationsRouter.get('/', requirePermission('notifications:read_self'), async (req, res) => {
  const items = await prisma.notification.findMany({
    where: { userId: req.auth!.userId },
    orderBy: { createdAt: 'desc' },
    take: 50,
  });
  const unreadCount = items.filter((n) => !n.readAt).length;
  res.json({ items, unreadCount });
});

notificationsRouter.post('/:id/read', requirePermission('notifications:write_self'), async (req, res) => {
  const id = String(req.params.id);
  const existing = await prisma.notification.findFirst({
    where: { id, userId: req.auth!.userId },
  });
  if (!existing) throw notFound('Notification not found.');

  const updated = await prisma.notification.update({
    where: { id },
    data: { readAt: existing.readAt ?? new Date() },
  });
  res.json(updated);
});

notificationsRouter.post('/read-all', requirePermission('notifications:write_self'), async (req, res) => {
  await prisma.notification.updateMany({
    where: { userId: req.auth!.userId, readAt: null },
    data: { readAt: new Date() },
  });
  res.json({ ok: true });
});

notificationsRouter.get('/preferences', requirePermission('notifications:read_self'), async (req, res) => {
  const prefs = await prisma.notificationPreference.upsert({
    where: { userId: req.auth!.userId },
    update: {},
    create: { userId: req.auth!.userId },
  });
  res.json(prefs);
});

notificationsRouter.patch(
  '/preferences',
  requirePermission('notifications:write_self'),
  validateBody(updateNotificationPreferencesSchema),
  async (req, res) => {
    const prefs = await prisma.notificationPreference.upsert({
      where: { userId: req.auth!.userId },
      update: req.body,
      create: { userId: req.auth!.userId, ...req.body },
    });
    res.json(prefs);
  },
);

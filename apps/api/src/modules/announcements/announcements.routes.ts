import { Router } from 'express';
import { createAnnouncementSchema, RoleCode, updateAnnouncementSchema } from '@cybernaut/shared';
import { prisma } from '../../utils/prisma.js';
import {
  getScopedOrganizationId,
  hasPermission,
  hasRole,
  requireAuth,
  requirePermission,
} from '../../middleware/auth.js';
import { validateBody } from '../../middleware/validate.js';
import { forbidden, notFound } from '../../utils/errors.js';
import { recordAuditLog } from '../../services/audit.js';
import { createNotification } from '../../services/notifications.js';

export const announcementsRouter = Router();

announcementsRouter.use(requireAuth);

announcementsRouter.get('/', requirePermission('announcements:read'), async (req, res) => {
  const orgId = getScopedOrganizationId(req);
  const canManage = hasPermission(req, 'announcements:write');
  const includeArchived = canManage && req.query.includeArchived === 'true';

  const emp = req.auth!.employeeId
    ? await prisma.employee.findUnique({
        where: { id: req.auth!.employeeId },
        select: { departmentId: true },
      })
    : null;

  const userRoles = await prisma.role.findMany({
    where: { code: { in: req.auth!.roles } },
    select: { id: true },
  });
  const roleIds = userRoles.map((r) => r.id);

  const now = new Date();
  const items = await prisma.announcement.findMany({
    where: {
      organizationId: orgId,
      ...(!includeArchived ? { isArchived: false, publishAt: { lte: now } } : {}),
      ...(!canManage
        ? {
            AND: [
              { OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] },
              {
                audiences: {
                  some: {
                    OR: [
                      { targetAll: true },
                      ...(roleIds.length ? [{ roleId: { in: roleIds } }] : []),
                      ...(emp?.departmentId ? [{ departmentId: emp.departmentId }] : []),
                    ],
                  },
                },
              },
            ],
          }
        : {}),
    },
    orderBy: [{ publishAt: 'desc' }, { createdAt: 'desc' }],
    include: {
      author: { select: { id: true, fullName: true } },
      audiences: {
        include: {
          role: { select: { code: true, name: true } },
          department: { select: { id: true, name: true, code: true } },
        },
      },
    },
  });

  res.json({ items });
});

announcementsRouter.post(
  '/',
  requirePermission('announcements:write'),
  validateBody(createAnnouncementSchema),
  async (req, res) => {
    const orgId = getScopedOrganizationId(req);
    const body = req.body as {
      title: string;
      content: string;
      priority: 'NORMAL' | 'IMPORTANT' | 'URGENT';
      publishAt?: string;
      expiresAt?: string | null;
      targetAll: boolean;
      targetRoleCodes?: RoleCode[];
      targetDepartmentIds?: string[];
    };

    const roleRows = body.targetRoleCodes?.length
      ? await prisma.role.findMany({ where: { code: { in: body.targetRoleCodes } } })
      : [];

    const audienceCreates: Array<{ targetAll: boolean; roleId?: string; departmentId?: string }> = [];
    if (body.targetAll || (!roleRows.length && !body.targetDepartmentIds?.length)) {
      audienceCreates.push({ targetAll: true });
    } else {
      for (const r of roleRows) audienceCreates.push({ targetAll: false, roleId: r.id });
      for (const d of body.targetDepartmentIds ?? []) {
        audienceCreates.push({ targetAll: false, departmentId: d });
      }
    }

    const announcement = await prisma.announcement.create({
      data: {
        organizationId: orgId,
        authorUserId: req.auth!.userId,
        title: body.title,
        content: body.content,
        priority: body.priority,
        publishAt: body.publishAt ? new Date(body.publishAt) : new Date(),
        expiresAt: body.expiresAt ? new Date(body.expiresAt) : null,
        audiences: { create: audienceCreates },
      },
      include: { audiences: true },
    });

    await recordAuditLog({
      organizationId: orgId,
      actorUserId: req.auth!.userId,
      action: 'ANNOUNCEMENT_CREATED',
      targetType: 'Announcement',
      targetId: announcement.id,
      metadata: { title: announcement.title, priority: announcement.priority },
      req,
    });

    // Notify targeted active users
    const activeUsers = await prisma.user.findMany({
      where: {
        organizationId: orgId,
        status: 'ACTIVE',
        id: { not: req.auth!.userId },
      },
      select: {
        id: true,
        userRoles: { select: { roleId: true } },
        employee: { select: { departmentId: true } },
      },
    });

    const targetRoleIdSet = new Set(roleRows.map((r) => r.id));
    const targetDeptIdSet = new Set(body.targetDepartmentIds ?? []);

    for (const u of activeUsers) {
      const matches =
        audienceCreates.some((a) => a.targetAll) ||
        u.userRoles.some((ur) => targetRoleIdSet.has(ur.roleId)) ||
        (u.employee?.departmentId ? targetDeptIdSet.has(u.employee.departmentId) : false);
      if (matches) {
        await createNotification({
          organizationId: orgId,
          userId: u.id,
          type: 'ANNOUNCEMENT',
          title: `Announcement: ${announcement.title}`,
          message: announcement.content.slice(0, 180),
          linkPath: '/announcements',
        });
      }
    }

    res.status(201).json(announcement);
  },
);

announcementsRouter.patch(
  '/:id',
  requirePermission('announcements:write'),
  validateBody(updateAnnouncementSchema),
  async (req, res) => {
    const id = String(req.params.id);
    const existing = await prisma.announcement.findUnique({ where: { id } });
    if (!existing) throw notFound('Announcement not found.');
    if (!hasRole(req, 'SUPER_ADMIN') && existing.organizationId !== req.auth!.organizationId) {
      throw forbidden();
    }

    const body = req.body as Partial<{
      title: string;
      content: string;
      priority: 'NORMAL' | 'IMPORTANT' | 'URGENT';
      isArchived: boolean;
      expiresAt: string | null;
    }>;

    const updated = await prisma.announcement.update({
      where: { id },
      data: {
        ...(body.title !== undefined ? { title: body.title } : {}),
        ...(body.content !== undefined ? { content: body.content } : {}),
        ...(body.priority !== undefined ? { priority: body.priority } : {}),
        ...(body.isArchived !== undefined ? { isArchived: body.isArchived } : {}),
        ...(body.expiresAt !== undefined
          ? { expiresAt: body.expiresAt ? new Date(body.expiresAt) : null }
          : {}),
      },
    });

    res.json(updated);
  },
);

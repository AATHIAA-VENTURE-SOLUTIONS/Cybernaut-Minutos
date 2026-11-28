import { Router } from 'express';
import { Prisma } from '@prisma/client';
import {
  createCompanyEventSchema,
  createDepartmentSchema,
  createDesignationSchema,
  createOrganizationSchema,
  updateCompanyEventSchema,
  updateDepartmentSchema,
  updateDesignationSchema,
  updateOrganizationSchema,
  upsertSystemSettingSchema,
} from '@cybernaut/shared';
import { prisma } from '../../utils/prisma.js';
import {
  getScopedOrganizationId,
  hasRole,
  requireAuth,
  requirePermission,
} from '../../middleware/auth.js';
import { validateBody } from '../../middleware/validate.js';
import { forbidden, notFound } from '../../utils/errors.js';
import { recordAuditLog } from '../../services/audit.js';

export const organizationRouter = Router();

organizationRouter.use(requireAuth);

// Organizations (Super Admin)
organizationRouter.get('/organizations', requirePermission('organizations:read'), async (_req, res) => {
  const orgs = await prisma.organization.findMany({
    orderBy: { createdAt: 'asc' },
    include: {
      _count: { select: { users: true, projects: true, departments: true } },
    },
  });
  res.json({ items: orgs });
});

organizationRouter.post(
  '/organizations',
  requirePermission('organizations:write'),
  validateBody(createOrganizationSchema),
  async (req, res) => {
    const body = req.body as { name: string; slug: string; timezone: string; isActive?: boolean };
    const org = await prisma.organization.create({
      data: {
        name: body.name,
        slug: body.slug,
        timezone: body.timezone,
        isActive: body.isActive ?? true,
      },
    });
    await recordAuditLog({
      organizationId: org.id,
      actorUserId: req.auth!.userId,
      action: 'ORGANIZATION_CREATED',
      targetType: 'Organization',
      targetId: org.id,
      metadata: { name: org.name, slug: org.slug },
      req,
    });
    res.status(201).json(org);
  },
);

organizationRouter.patch(
  '/organizations/:id',
  requirePermission('organizations:write'),
  validateBody(updateOrganizationSchema),
  async (req, res) => {
    const orgId = String(req.params.id);
    const body = req.body as Partial<{ name: string; slug: string; timezone: string; isActive: boolean }>;
    const existing = await prisma.organization.findUnique({ where: { id: orgId } });
    if (!existing) throw notFound('Organization not found.');

    const updated = await prisma.organization.update({
      where: { id: orgId },
      data: body,
    });
    await recordAuditLog({
      organizationId: updated.id,
      actorUserId: req.auth!.userId,
      action: 'ORGANIZATION_UPDATED',
      targetType: 'Organization',
      targetId: updated.id,
      metadata: body,
      req,
    });
    res.json(updated);
  },
);

// Departments
organizationRouter.get('/departments', requirePermission('departments:read'), async (req, res) => {
  const organizationId = getScopedOrganizationId(req);
  const departments = await prisma.department.findMany({
    where: { organizationId },
    orderBy: { name: 'asc' },
    include: { _count: { select: { employees: true, projects: true } } },
  });
  res.json({ items: departments });
});

organizationRouter.post(
  '/departments',
  requirePermission('departments:write'),
  validateBody(createDepartmentSchema),
  async (req, res) => {
    const organizationId = getScopedOrganizationId(req);
    const body = req.body as {
      name: string;
      code: string;
      description?: string;
      headEmployeeId?: string | null;
    };
    const dept = await prisma.department.create({
      data: {
        organizationId,
        name: body.name,
        code: body.code,
        description: body.description ?? null,
        headEmployeeId: body.headEmployeeId ?? null,
      },
    });
    await recordAuditLog({
      organizationId,
      actorUserId: req.auth!.userId,
      action: 'DEPARTMENT_CREATED',
      targetType: 'Department',
      targetId: dept.id,
      metadata: { code: dept.code, name: dept.name },
      req,
    });
    res.status(201).json(dept);
  },
);

organizationRouter.patch(
  '/departments/:id',
  requirePermission('departments:write'),
  validateBody(updateDepartmentSchema),
  async (req, res) => {
    const deptId = String(req.params.id);
    const existing = await prisma.department.findUnique({ where: { id: deptId } });
    if (!existing) throw notFound('Department not found.');
    if (!hasRole(req, 'SUPER_ADMIN') && existing.organizationId !== req.auth!.organizationId) {
      throw forbidden();
    }
    const updated = await prisma.department.update({
      where: { id: deptId },
      data: req.body,
    });
    await recordAuditLog({
      organizationId: existing.organizationId,
      actorUserId: req.auth!.userId,
      action: 'DEPARTMENT_UPDATED',
      targetType: 'Department',
      targetId: deptId,
      metadata: req.body,
      req,
    });
    res.json(updated);
  },
);

// Designations
organizationRouter.get('/designations', requirePermission('designations:read'), async (req, res) => {
  const organizationId = getScopedOrganizationId(req);
  const items = await prisma.designation.findMany({
    where: { organizationId },
    orderBy: [{ level: 'desc' }, { title: 'asc' }],
    include: { _count: { select: { employees: true } } },
  });
  res.json({ items });
});

organizationRouter.post(
  '/designations',
  requirePermission('designations:write'),
  validateBody(createDesignationSchema),
  async (req, res) => {
    const organizationId = getScopedOrganizationId(req);
    const body = req.body as { title: string; level: number; description?: string };
    const created = await prisma.designation.create({
      data: {
        organizationId,
        title: body.title,
        level: body.level,
        description: body.description ?? null,
      },
    });
    await recordAuditLog({
      organizationId,
      actorUserId: req.auth!.userId,
      action: 'DESIGNATION_CREATED',
      targetType: 'Designation',
      targetId: created.id,
      metadata: { title: created.title },
      req,
    });
    res.status(201).json(created);
  },
);

organizationRouter.patch(
  '/designations/:id',
  requirePermission('designations:write'),
  validateBody(updateDesignationSchema),
  async (req, res) => {
    const id = String(req.params.id);
    const existing = await prisma.designation.findUnique({ where: { id } });
    if (!existing) throw notFound('Designation not found.');
    if (!hasRole(req, 'SUPER_ADMIN') && existing.organizationId !== req.auth!.organizationId) {
      throw forbidden();
    }
    const updated = await prisma.designation.update({ where: { id }, data: req.body });
    res.json(updated);
  },
);

// Company Events
organizationRouter.get('/events', requirePermission('events:read'), async (req, res) => {
  const organizationId = getScopedOrganizationId(req);
  const items = await prisma.companyEvent.findMany({
    where: { organizationId },
    orderBy: { eventDate: 'asc' },
    include: { createdBy: { select: { id: true, fullName: true } } },
  });
  res.json({ items });
});

organizationRouter.post(
  '/events',
  requirePermission('events:write'),
  validateBody(createCompanyEventSchema),
  async (req, res) => {
    const organizationId = getScopedOrganizationId(req);
    const body = req.body as {
      title: string;
      description?: string;
      eventDate: string;
      endDate?: string;
      location?: string;
      isAllDay: boolean;
    };
    const event = await prisma.companyEvent.create({
      data: {
        organizationId,
        title: body.title,
        description: body.description ?? null,
        eventDate: new Date(body.eventDate),
        endDate: body.endDate ? new Date(body.endDate) : null,
        location: body.location ?? null,
        isAllDay: body.isAllDay,
        createdByUserId: req.auth!.userId,
      },
    });
    await recordAuditLog({
      organizationId,
      actorUserId: req.auth!.userId,
      action: 'COMPANY_EVENT_CREATED',
      targetType: 'CompanyEvent',
      targetId: event.id,
      metadata: { title: event.title },
      req,
    });
    res.status(201).json(event);
  },
);

organizationRouter.patch(
  '/events/:id',
  requirePermission('events:write'),
  validateBody(updateCompanyEventSchema),
  async (req, res) => {
    const id = String(req.params.id);
    const existing = await prisma.companyEvent.findUnique({ where: { id } });
    if (!existing) throw notFound('Event not found.');
    if (!hasRole(req, 'SUPER_ADMIN') && existing.organizationId !== req.auth!.organizationId) {
      throw forbidden();
    }
    const body = req.body as Partial<{
      title: string;
      description: string;
      eventDate: string;
      endDate: string;
      location: string;
      isAllDay: boolean;
    }>;
    const updated = await prisma.companyEvent.update({
      where: { id },
      data: {
        ...(body.title !== undefined ? { title: body.title } : {}),
        ...(body.description !== undefined ? { description: body.description } : {}),
        ...(body.eventDate !== undefined ? { eventDate: new Date(body.eventDate) } : {}),
        ...(body.endDate !== undefined ? { endDate: new Date(body.endDate) } : {}),
        ...(body.location !== undefined ? { location: body.location } : {}),
        ...(body.isAllDay !== undefined ? { isAllDay: body.isAllDay } : {}),
      },
    });
    res.json(updated);
  },
);

// Platform System Settings
organizationRouter.get('/settings', requirePermission('platform:settings:read'), async (req, res) => {
  const organizationId = getScopedOrganizationId(req);
  const items = await prisma.systemSetting.findMany({
    where: { OR: [{ organizationId }, { organizationId: null }] },
    orderBy: { key: 'asc' },
  });
  res.json({ items });
});

organizationRouter.put(
  '/settings',
  requirePermission('platform:settings:write'),
  validateBody(upsertSystemSettingSchema),
  async (req, res) => {
    const body = req.body as {
      key: string;
      value: unknown;
      description?: string;
      organizationId?: string | null;
    };
    const orgId = body.organizationId ?? req.auth!.organizationId;

    const existing = await prisma.systemSetting.findFirst({
      where: { organizationId: orgId, key: body.key },
    });

    const setting = existing
      ? await prisma.systemSetting.update({
          where: { id: existing.id },
          data: {
            value: body.value as Prisma.InputJsonValue,
            description: body.description ?? existing.description,
          },
        })
      : await prisma.systemSetting.create({
          data: {
            organizationId: orgId,
            key: body.key,
            value: body.value as Prisma.InputJsonValue,
            description: body.description ?? null,
          },
        });

    await recordAuditLog({
      organizationId: orgId,
      actorUserId: req.auth!.userId,
      action: 'SYSTEM_SETTING_UPDATED',
      targetType: 'SystemSetting',
      targetId: setting.id,
      metadata: { key: body.key, value: body.value },
      req,
    });
    res.json(setting);
  },
);

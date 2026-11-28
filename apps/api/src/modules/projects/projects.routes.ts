import { Request, Router } from 'express';
import {
  addProjectMemberSchema,
  createMilestoneSchema,
  createProjectSchema,
  updateMilestoneSchema,
  updateProjectSchema,
} from '@cybernaut/shared';
import { prisma } from '../../utils/prisma.js';
import {
  getScopedOrganizationId,
  hasPermission,
  hasRole,
  requireAnyPermission,
  requireAuth,
  requirePermission,
} from '../../middleware/auth.js';
import { validateBody } from '../../middleware/validate.js';
import { badRequest, forbidden, notFound } from '../../utils/errors.js';
import { recordAuditLog } from '../../services/audit.js';

export const projectsRouter = Router();

projectsRouter.use(requireAuth);

async function assertCanAccessProject(projectId: string, req: Request): Promise<{
  id: string;
  organizationId: string;
  managerId: string | null;
}> {
  const project = await prisma.project.findUnique({
    where: { id: projectId },
    include: { members: { select: { employeeId: true } } },
  });
  if (!project) throw notFound('Project not found.');
  if (!hasRole(req, 'SUPER_ADMIN') && project.organizationId !== req.auth!.organizationId) {
    throw forbidden('Project belongs to another organization.');
  }

  if (hasPermission(req, 'projects:read_all')) {
    return project;
  }

  const empId = req.auth!.employeeId;
  const isMemberOrManager =
    Boolean(empId) &&
    (project.managerId === empId || project.members.some((m) => m.employeeId === empId));

  if (!isMemberOrManager) {
    throw forbidden('You are not allocated to this project.');
  }
  return project;
}

projectsRouter.get(
  '/',
  requireAnyPermission('projects:read_all', 'projects:read_assigned'),
  async (req, res) => {
    const orgId = getScopedOrganizationId(req);
    const readAll = hasPermission(req, 'projects:read_all');

    const projects = await prisma.project.findMany({
      where: {
        organizationId: orgId,
        ...(!readAll && req.auth!.employeeId
          ? {
              OR: [
                { managerId: req.auth!.employeeId },
                { members: { some: { employeeId: req.auth!.employeeId } } },
              ],
            }
          : !readAll
            ? { id: '00000000-0000-0000-0000-000000000000' }
            : {}),
      },
      orderBy: { createdAt: 'desc' },
      include: {
        department: { select: { id: true, name: true, code: true } },
        manager: {
          select: { id: true, employeeCode: true, user: { select: { fullName: true } } },
        },
        members: {
          include: {
            employee: {
              select: {
                id: true,
                employeeCode: true,
                employmentType: true,
                user: { select: { fullName: true } },
              },
            },
          },
        },
        milestones: { orderBy: { dueDate: 'asc' } },
        _count: { select: { tasks: true } },
      },
    });

    res.json({ items: projects });
  },
);

projectsRouter.post(
  '/',
  requirePermission('projects:create'),
  validateBody(createProjectSchema),
  async (req, res) => {
    const orgId = getScopedOrganizationId(req);
    const body = req.body as {
      name: string;
      code: string;
      description?: string;
      departmentId?: string | null;
      managerEmployeeId?: string | null;
      status: 'PLANNED' | 'ACTIVE' | 'ON_HOLD' | 'COMPLETED' | 'ARCHIVED';
      startDate?: string | null;
      endDate?: string | null;
    };

    const managerId =
      !hasPermission(req, 'projects:read_all') && req.auth!.employeeId
        ? req.auth!.employeeId
        : (body.managerEmployeeId ?? req.auth!.employeeId ?? null);

    const project = await prisma.$transaction(async (tx) => {
      const created = await tx.project.create({
        data: {
          organizationId: orgId,
          departmentId: body.departmentId ?? null,
          managerId,
          name: body.name,
          code: body.code,
          description: body.description ?? null,
          status: body.status,
          startDate: body.startDate ? new Date(body.startDate) : null,
          endDate: body.endDate ? new Date(body.endDate) : null,
        },
      });
      if (managerId) {
        await tx.projectMember.create({
          data: {
            projectId: created.id,
            employeeId: managerId,
            projectRole: 'LEAD',
          },
        });
      }
      return created;
    });

    await recordAuditLog({
      organizationId: orgId,
      actorUserId: req.auth!.userId,
      action: 'PROJECT_CREATED',
      targetType: 'Project',
      targetId: project.id,
      metadata: { code: project.code, name: project.name },
      req,
    });

    res.status(201).json(project);
  },
);

projectsRouter.get(
  '/:id',
  requireAnyPermission('projects:read_all', 'projects:read_assigned'),
  async (req, res) => {
    const projectId = String(req.params.id);
    await assertCanAccessProject(projectId, req);

    const project = await prisma.project.findUnique({
      where: { id: projectId },
      include: {
        department: true,
        manager: { select: { id: true, employeeCode: true, user: { select: { fullName: true } } } },
        members: {
          include: {
            employee: {
              select: {
                id: true,
                employeeCode: true,
                employmentType: true,
                user: { select: { fullName: true, email: true } },
                designation: { select: { title: true } },
              },
            },
          },
        },
        milestones: { orderBy: { dueDate: 'asc' } },
      },
    });
    res.json(project);
  },
);

projectsRouter.patch(
  '/:id',
  requirePermission('projects:write'),
  validateBody(updateProjectSchema),
  async (req, res) => {
    const projectId = String(req.params.id);
    const project = await assertCanAccessProject(projectId, req);

    if (!hasPermission(req, 'projects:read_all') && project.managerId !== req.auth!.employeeId) {
      throw forbidden('Only project managers or administrators can update this project.');
    }

    const body = req.body as Partial<{
      name: string;
      code: string;
      description: string;
      departmentId: string | null;
      managerEmployeeId: string | null;
      status: 'PLANNED' | 'ACTIVE' | 'ON_HOLD' | 'COMPLETED' | 'ARCHIVED';
      startDate: string | null;
      endDate: string | null;
    }>;

    const updated = await prisma.project.update({
      where: { id: projectId },
      data: {
        ...(body.name !== undefined ? { name: body.name } : {}),
        ...(body.code !== undefined ? { code: body.code } : {}),
        ...(body.description !== undefined ? { description: body.description } : {}),
        ...(body.departmentId !== undefined ? { departmentId: body.departmentId } : {}),
        ...(body.managerEmployeeId !== undefined ? { managerId: body.managerEmployeeId } : {}),
        ...(body.status !== undefined
          ? {
              status: body.status,
              archivedAt: body.status === 'ARCHIVED' ? new Date() : null,
            }
          : {}),
        ...(body.startDate !== undefined
          ? { startDate: body.startDate ? new Date(body.startDate) : null }
          : {}),
        ...(body.endDate !== undefined
          ? { endDate: body.endDate ? new Date(body.endDate) : null }
          : {}),
      },
    });

    await recordAuditLog({
      organizationId: project.organizationId,
      actorUserId: req.auth!.userId,
      action: 'PROJECT_UPDATED',
      targetType: 'Project',
      targetId: projectId,
      metadata: { changes: Object.keys(body) },
      req,
    });

    res.json(updated);
  },
);

projectsRouter.post(
  '/:id/members',
  requirePermission('projects:manage_members'),
  validateBody(addProjectMemberSchema),
  async (req, res) => {
    const projectId = String(req.params.id);
    const project = await assertCanAccessProject(projectId, req);

    if (!hasPermission(req, 'projects:read_all') && project.managerId !== req.auth!.employeeId) {
      throw forbidden('Only the project manager or administrator may manage project members.');
    }

    const body = req.body as { employeeId: string; projectRole: 'LEAD' | 'MEMBER' | 'INTERN' | 'OBSERVER' };
    const employee = await prisma.employee.findUnique({ where: { id: body.employeeId } });
    if (!employee || employee.organizationId !== project.organizationId) {
      throw badRequest('Employee does not belong to this project organization.');
    }

    const member = await prisma.projectMember.upsert({
      where: { projectId_employeeId: { projectId, employeeId: body.employeeId } },
      update: { projectRole: body.projectRole },
      create: { projectId, employeeId: body.employeeId, projectRole: body.projectRole },
    });

    await recordAuditLog({
      organizationId: project.organizationId,
      actorUserId: req.auth!.userId,
      action: 'PROJECT_MEMBER_ADDED',
      targetType: 'Project',
      targetId: projectId,
      metadata: { employeeId: body.employeeId, projectRole: body.projectRole },
      req,
    });

    res.status(201).json(member);
  },
);

projectsRouter.delete('/:id/members/:employeeId', requirePermission('projects:manage_members'), async (req, res) => {
  const projectId = String(req.params.id);
  const employeeId = String(req.params.employeeId);
  const project = await assertCanAccessProject(projectId, req);

  if (!hasPermission(req, 'projects:read_all') && project.managerId !== req.auth!.employeeId) {
    throw forbidden();
  }

  await prisma.projectMember.deleteMany({
    where: { projectId, employeeId },
  });
  res.json({ ok: true });
});

projectsRouter.post(
  '/:id/milestones',
  requirePermission('projects:write'),
  validateBody(createMilestoneSchema),
  async (req, res) => {
    const projectId = String(req.params.id);
    const project = await assertCanAccessProject(projectId, req);
    if (!hasPermission(req, 'projects:read_all') && project.managerId !== req.auth!.employeeId) {
      throw forbidden();
    }

    const body = req.body as {
      title: string;
      description?: string;
      dueDate?: string | null;
      status: 'PLANNED' | 'IN_PROGRESS' | 'COMPLETED';
    };

    const milestone = await prisma.projectMilestone.create({
      data: {
        projectId,
        title: body.title,
        description: body.description ?? null,
        dueDate: body.dueDate ? new Date(body.dueDate) : null,
        status: body.status,
      },
    });
    res.status(201).json(milestone);
  },
);

projectsRouter.patch(
  '/:id/milestones/:milestoneId',
  requirePermission('projects:write'),
  validateBody(updateMilestoneSchema),
  async (req, res) => {
    const projectId = String(req.params.id);
    const milestoneId = String(req.params.milestoneId);
    const project = await assertCanAccessProject(projectId, req);
    if (!hasPermission(req, 'projects:read_all') && project.managerId !== req.auth!.employeeId) {
      throw forbidden();
    }

    const existing = await prisma.projectMilestone.findFirst({
      where: { id: milestoneId, projectId },
    });
    if (!existing) throw notFound('Milestone not found.');

    const body = req.body as Partial<{
      title: string;
      description: string;
      dueDate: string | null;
      status: 'PLANNED' | 'IN_PROGRESS' | 'COMPLETED';
    }>;

    const updated = await prisma.projectMilestone.update({
      where: { id: milestoneId },
      data: {
        ...(body.title !== undefined ? { title: body.title } : {}),
        ...(body.description !== undefined ? { description: body.description } : {}),
        ...(body.dueDate !== undefined
          ? { dueDate: body.dueDate ? new Date(body.dueDate) : null }
          : {}),
        ...(body.status !== undefined ? { status: body.status } : {}),
      },
    });
    res.json(updated);
  },
);

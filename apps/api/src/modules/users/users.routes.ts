import { Router } from 'express';
import {
  assignUserRolesSchema,
  createUserSchema,
  RoleCode,
  updateUserSchema,
} from '@cybernaut/shared';
import { prisma } from '../../utils/prisma.js';
import {
  getScopedOrganizationId,
  hasRole,
  requireAuth,
  requirePermission,
} from '../../middleware/auth.js';
import { validateBody } from '../../middleware/validate.js';
import { hashPassword } from '../../utils/crypto.js';
import { badRequest, conflict, forbidden, notFound } from '../../utils/errors.js';
import { recordAuditLog } from '../../services/audit.js';

export const usersRouter = Router();

usersRouter.use(requireAuth);

const PLATFORM_OWNER_ROLES = new Set<RoleCode>(['SUPER_ADMIN', 'ADMIN']);

function assertCanManageTargetRoles(callerRoles: RoleCode[], targetRoles: RoleCode[]): void {
  const isSuperAdmin = callerRoles.includes('SUPER_ADMIN');
  if (isSuperAdmin) return;
  for (const r of targetRoles) {
    if (PLATFORM_OWNER_ROLES.has(r)) {
      throw forbidden('Only a Super Administrator can assign or modify administrator roles.');
    }
  }
}

usersRouter.get('/', requirePermission('users:read'), async (req, res) => {
  const orgId = getScopedOrganizationId(req);
  const showAllOrgs = hasRole(req, 'SUPER_ADMIN') && req.query.allOrgs === 'true';

  const users = await prisma.user.findMany({
    where: showAllOrgs ? undefined : { organizationId: orgId },
    orderBy: { createdAt: 'desc' },
    select: {
      id: true,
      organizationId: true,
      email: true,
      fullName: true,
      status: true,
      mfaEnabled: true,
      timezone: true,
      lastLoginAt: true,
      createdAt: true,
      organization: { select: { id: true, name: true, slug: true } },
      userRoles: { include: { role: { select: { id: true, code: true, name: true } } } },
      employee: {
        select: {
          id: true,
          employeeCode: true,
          employmentType: true,
          employmentStatus: true,
          onboardingStatus: true,
          department: { select: { id: true, name: true, code: true } },
          designation: { select: { id: true, title: true } },
        },
      },
    },
  });

  res.json({
    items: users.map((u) => ({
      ...u,
      roles: u.userRoles.map((ur) => ur.role),
    })),
  });
});

usersRouter.post('/', requirePermission('users:write'), validateBody(createUserSchema), async (req, res) => {
  const body = req.body as {
    email: string;
    fullName: string;
    password: string;
    roleCodes: RoleCode[];
    organizationId?: string;
    departmentId?: string | null;
    designationId?: string | null;
    managerEmployeeId?: string | null;
    employmentType: 'FULL_TIME' | 'PART_TIME' | 'CONTRACT' | 'INTERN';
    employeeCode?: string;
    joinDate?: string;
  };

  assertCanManageTargetRoles(req.auth!.roles, body.roleCodes);

  const targetOrgId =
    body.organizationId && hasRole(req, 'SUPER_ADMIN')
      ? body.organizationId
      : req.auth!.organizationId;

  const email = body.email.toLowerCase();
  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) throw conflict('A user with this email already exists.');

  const roles = await prisma.role.findMany({
    where: { code: { in: body.roleCodes } },
  });
  if (roles.length !== body.roleCodes.length) {
    throw badRequest('One or more specified roles do not exist.');
  }

  const passwordHash = await hashPassword(body.password);
  const generatedCode =
    body.employeeCode ||
    `${body.employmentType === 'INTERN' ? 'INT' : 'CYB'}-${Math.floor(1000 + Math.random() * 9000)}`;

  const created = await prisma.$transaction(async (tx) => {
    const user = await tx.user.create({
      data: {
        organizationId: targetOrgId,
        email,
        fullName: body.fullName,
        passwordHash,
        status: 'ACTIVE',
        userRoles: {
          create: roles.map((r) => ({ roleId: r.id })),
        },
        notificationPreferences: { create: {} },
      },
    });

    const emp = await tx.employee.create({
      data: {
        organizationId: targetOrgId,
        userId: user.id,
        employeeCode: generatedCode,
        departmentId: body.departmentId ?? null,
        designationId: body.designationId ?? null,
        employmentType: body.employmentType,
        onboardingStatus: 'PENDING',
        joinDate: body.joinDate ? new Date(body.joinDate) : new Date(),
        profile: { create: {} },
      },
    });

    if (body.managerEmployeeId) {
      await tx.reportingRelationship.create({
        data: {
          employeeId: emp.id,
          managerId: body.managerEmployeeId,
          relationshipType: body.employmentType === 'INTERN' ? 'MENTOR' : 'PRIMARY_MANAGER',
        },
      });
    }

    return { user, emp };
  });

  await recordAuditLog({
    organizationId: targetOrgId,
    actorUserId: req.auth!.userId,
    action: 'USER_CREATED',
    targetType: 'User',
    targetId: created.user.id,
    metadata: { email, roleCodes: body.roleCodes, employeeCode: created.emp.employeeCode },
    req,
  });

  res.status(201).json({
    id: created.user.id,
    email: created.user.email,
    fullName: created.user.fullName,
    employeeId: created.emp.id,
    employeeCode: created.emp.employeeCode,
  });
});

usersRouter.get('/:id', requirePermission('users:read'), async (req, res) => {
  const targetId = String(req.params.id);
  const user = await prisma.user.findUnique({
    where: { id: targetId },
    select: {
      id: true,
      organizationId: true,
      email: true,
      fullName: true,
      status: true,
      mfaEnabled: true,
      timezone: true,
      lastLoginAt: true,
      createdAt: true,
      userRoles: { include: { role: { select: { id: true, code: true, name: true } } } },
      employee: {
        include: {
          department: true,
          designation: true,
          profile: true,
        },
      },
    },
  });
  if (!user) throw notFound('User not found.');
  if (!hasRole(req, 'SUPER_ADMIN') && user.organizationId !== req.auth!.organizationId) {
    throw forbidden('Cannot access user from another organization.');
  }

  res.json({
    ...user,
    roles: user.userRoles.map((ur) => ur.role),
  });
});

usersRouter.patch('/:id', requirePermission('users:write'), validateBody(updateUserSchema), async (req, res) => {
  const targetId = String(req.params.id);
  const body = req.body as {
    fullName?: string;
    status?: 'ACTIVE' | 'INACTIVE' | 'SUSPENDED';
    organizationId?: string;
  };

  const target = await prisma.user.findUnique({
    where: { id: targetId },
    include: { userRoles: { include: { role: true } } },
  });
  if (!target) throw notFound('User not found.');
  if (!hasRole(req, 'SUPER_ADMIN') && target.organizationId !== req.auth!.organizationId) {
    throw forbidden('Cannot modify user in another organization.');
  }

  const targetRoles = target.userRoles.map((ur) => ur.role.code as RoleCode);
  assertCanManageTargetRoles(req.auth!.roles, targetRoles);

  const nextOrgId =
    body.organizationId && hasRole(req, 'SUPER_ADMIN') ? body.organizationId : target.organizationId;

  const updated = await prisma.user.update({
    where: { id: targetId },
    data: {
      ...(body.fullName !== undefined ? { fullName: body.fullName } : {}),
      ...(body.status !== undefined ? { status: body.status } : {}),
      organizationId: nextOrgId,
    },
    select: {
      id: true,
      email: true,
      fullName: true,
      status: true,
      organizationId: true,
    },
  });

  if (body.status && body.status !== 'ACTIVE') {
    await prisma.session.updateMany({
      where: { userId: targetId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  await recordAuditLog({
    organizationId: updated.organizationId,
    actorUserId: req.auth!.userId,
    action: 'USER_UPDATED',
    targetType: 'User',
    targetId,
    metadata: { changes: body },
    req,
  });

  res.json(updated);
});

usersRouter.patch(
  '/:id/roles',
  requirePermission('users:assign_roles'),
  validateBody(assignUserRolesSchema),
  async (req, res) => {
    const targetId = String(req.params.id);
    const { roleCodes } = req.body as { roleCodes: RoleCode[] };

    const target = await prisma.user.findUnique({
      where: { id: targetId },
      include: { userRoles: { include: { role: true } } },
    });
    if (!target) throw notFound('User not found.');
    if (!hasRole(req, 'SUPER_ADMIN') && target.organizationId !== req.auth!.organizationId) {
      throw forbidden('Cannot modify user roles across organizations.');
    }

    assertCanManageTargetRoles(
      req.auth!.roles,
      target.userRoles.map((ur) => ur.role.code as RoleCode),
    );
    assertCanManageTargetRoles(req.auth!.roles, roleCodes);

    if (targetId === req.auth!.userId && !roleCodes.includes('SUPER_ADMIN') && hasRole(req, 'SUPER_ADMIN')) {
      throw badRequest('You cannot remove your own SUPER_ADMIN role.');
    }

    const roles = await prisma.role.findMany({ where: { code: { in: roleCodes } } });
    if (roles.length !== roleCodes.length) {
      throw badRequest('Invalid role codes supplied.');
    }

    await prisma.$transaction([
      prisma.userRole.deleteMany({ where: { userId: targetId } }),
      prisma.userRole.createMany({
        data: roles.map((r) => ({ userId: targetId, roleId: r.id })),
      }),
    ]);

    await recordAuditLog({
      organizationId: target.organizationId,
      actorUserId: req.auth!.userId,
      action: 'USER_ROLES_UPDATED',
      targetType: 'User',
      targetId,
      metadata: { roleCodes },
      req,
    });

    res.json({ ok: true, roleCodes });
  },
);

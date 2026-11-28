import { Router } from 'express';
import { updateRolePermissionsSchema } from '@cybernaut/shared';
import { prisma } from '../../utils/prisma.js';
import { requireAnyPermission, requireAuth, requirePermission } from '../../middleware/auth.js';
import { validateBody } from '../../middleware/validate.js';
import { badRequest, notFound } from '../../utils/errors.js';
import { recordAuditLog } from '../../services/audit.js';

export const rolesRouter = Router();

rolesRouter.use(requireAuth);

rolesRouter.get('/', requireAnyPermission('roles:read', 'users:read'), async (_req, res) => {
  const roles = await prisma.role.findMany({
    orderBy: { code: 'asc' },
    include: {
      rolePermissions: {
        include: { permission: { select: { id: true, code: true, module: true, description: true } } },
      },
      _count: { select: { userRoles: true } },
    },
  });

  res.json({
    items: roles.map((r) => ({
      id: r.id,
      code: r.code,
      name: r.name,
      description: r.description,
      isSystem: r.isSystem,
      userCount: r._count.userRoles,
      permissions: r.rolePermissions.map((rp) => rp.permission),
    })),
  });
});

rolesRouter.get('/permissions', requirePermission('roles:read'), async (_req, res) => {
  const permissions = await prisma.permission.findMany({
    orderBy: [{ module: 'asc' }, { code: 'asc' }],
  });
  res.json({ items: permissions });
});

rolesRouter.patch(
  '/:id/permissions',
  requirePermission('roles:write'),
  validateBody(updateRolePermissionsSchema),
  async (req, res) => {
    const roleId = String(req.params.id);
    const { permissionCodes } = req.body as { permissionCodes: string[] };

    const role = await prisma.role.findUnique({ where: { id: roleId } });
    if (!role) throw notFound('Role not found.');

    // Super Admin cannot bypass auditability or lock out core governance permissions
    if (role.code === 'SUPER_ADMIN') {
      const requiredGovernance = ['audit_logs:read', 'security_events:read', 'roles:read', 'roles:write'];
      for (const reqPerm of requiredGovernance) {
        if (!permissionCodes.includes(reqPerm)) {
          throw badRequest(`Cannot remove mandatory audit/governance permission "${reqPerm}" from SUPER_ADMIN.`);
        }
      }
    }

    const perms = await prisma.permission.findMany({ where: { code: { in: permissionCodes } } });
    if (perms.length !== new Set(permissionCodes).size) {
      throw badRequest('One or more unknown permission codes provided.');
    }

    await prisma.$transaction([
      prisma.rolePermission.deleteMany({ where: { roleId } }),
      prisma.rolePermission.createMany({
        data: perms.map((p) => ({ roleId, permissionId: p.id })),
      }),
    ]);

    await recordAuditLog({
      organizationId: req.auth!.organizationId,
      actorUserId: req.auth!.userId,
      action: 'ROLE_PERMISSIONS_UPDATED',
      targetType: 'Role',
      targetId: roleId,
      metadata: { roleCode: role.code, permissionCount: perms.length },
      req,
    });

    res.json({ ok: true, roleCode: role.code, permissionCodes });
  },
);

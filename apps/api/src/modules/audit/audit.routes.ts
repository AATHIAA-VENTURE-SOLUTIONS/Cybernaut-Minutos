import { Router } from 'express';
import { prisma } from '../../utils/prisma.js';
import { getScopedOrganizationId, hasRole, requireAuth, requirePermission } from '../../middleware/auth.js';

export const auditRouter = Router();

auditRouter.use(requireAuth);

auditRouter.get('/audit-logs', requirePermission('audit_logs:read'), async (req, res) => {
  const orgId = getScopedOrganizationId(req);
  const allOrgs = hasRole(req, 'SUPER_ADMIN') && req.query.allOrgs === 'true';

  const items = await prisma.auditLog.findMany({
    where: allOrgs ? undefined : { organizationId: orgId },
    orderBy: { createdAt: 'desc' },
    take: 200,
    include: {
      actor: { select: { id: true, fullName: true, email: true } },
      organization: { select: { id: true, name: true } },
    },
  });

  res.json({ items });
});

auditRouter.get('/security-events', requirePermission('security_events:read'), async (req, res) => {
  const orgId = getScopedOrganizationId(req);
  const allOrgs = hasRole(req, 'SUPER_ADMIN') && req.query.allOrgs === 'true';

  const items = await prisma.securityEvent.findMany({
    where: allOrgs ? undefined : { organizationId: orgId },
    orderBy: { createdAt: 'desc' },
    take: 200,
    include: {
      user: { select: { id: true, fullName: true, email: true } },
      organization: { select: { id: true, name: true } },
    },
  });

  res.json({ items });
});

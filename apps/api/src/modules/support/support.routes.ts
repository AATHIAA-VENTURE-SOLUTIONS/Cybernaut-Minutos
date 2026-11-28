import { Router } from 'express';
import {
  createSupportCommentSchema,
  createSupportTicketSchema,
  updateSupportTicketSchema,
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
import { forbidden, notFound } from '../../utils/errors.js';
import { recordAuditLog } from '../../services/audit.js';
import { createNotification } from '../../services/notifications.js';

export const supportRouter = Router();

supportRouter.use(requireAuth);

supportRouter.get(
  '/',
  requireAnyPermission('support:read_all', 'support:read_self'),
  async (req, res) => {
    const orgId = getScopedOrganizationId(req);
    const readAll = hasPermission(req, 'support:read_all');
    const isSuperAdmin = hasRole(req, 'SUPER_ADMIN');

    const items = await prisma.supportTicket.findMany({
      where: {
        ...(isSuperAdmin && req.query.escalatedOnly === 'true'
          ? { status: 'ESCALATED' }
          : { organizationId: orgId }),
        ...(!readAll ? { createdByUserId: req.auth!.userId } : {}),
      },
      orderBy: [{ status: 'asc' }, { updatedAt: 'desc' }],
      include: {
        organization: { select: { id: true, name: true } },
        createdBy: { select: { id: true, fullName: true, email: true } },
        assignedTo: { select: { id: true, fullName: true, email: true } },
        comments: {
          where: readAll ? undefined : { isInternal: false },
          orderBy: { createdAt: 'asc' },
          include: { author: { select: { id: true, fullName: true } } },
        },
      },
    });

    res.json({ items });
  },
);

supportRouter.post(
  '/',
  requirePermission('support:create'),
  validateBody(createSupportTicketSchema),
  async (req, res) => {
    const body = req.body as {
      subject: string;
      category: 'IT_ACCESS' | 'HR_PAYROLL' | 'PROJECT_OPS' | 'FACILITIES' | 'OTHER';
      priority: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
      description: string;
    };

    const ticket = await prisma.supportTicket.create({
      data: {
        organizationId: req.auth!.organizationId,
        createdByUserId: req.auth!.userId,
        subject: body.subject,
        category: body.category,
        priority: body.priority,
        description: body.description,
        status: 'OPEN',
      },
    });

    res.status(201).json(ticket);
  },
);

supportRouter.patch(
  '/:id',
  requirePermission('support:manage'),
  validateBody(updateSupportTicketSchema),
  async (req, res) => {
    const id = String(req.params.id);
    const existing = await prisma.supportTicket.findUnique({ where: { id } });
    if (!existing) throw notFound('Support ticket not found.');
    if (!hasRole(req, 'SUPER_ADMIN') && existing.organizationId !== req.auth!.organizationId) {
      throw forbidden();
    }

    const body = req.body as {
      status?: 'OPEN' | 'IN_PROGRESS' | 'ESCALATED' | 'RESOLVED' | 'CLOSED';
      priority?: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
      assignedToUserId?: string | null;
      escalateToSuperAdmin?: boolean;
    };

    if (body.escalateToSuperAdmin && !hasPermission(req, 'support:escalate')) {
      throw forbidden('You do not have permission to escalate support tickets.');
    }

    const nextStatus = body.escalateToSuperAdmin ? 'ESCALATED' : body.status;

    const updated = await prisma.supportTicket.update({
      where: { id },
      data: {
        ...(nextStatus ? { status: nextStatus } : {}),
        ...(body.priority ? { priority: body.priority } : {}),
        ...(body.assignedToUserId !== undefined ? { assignedToUserId: body.assignedToUserId } : {}),
        ...(nextStatus === 'ESCALATED' ? { escalatedAt: new Date() } : {}),
        ...(nextStatus === 'RESOLVED' || nextStatus === 'CLOSED' ? { resolvedAt: new Date() } : {}),
      },
    });

    await recordAuditLog({
      organizationId: existing.organizationId,
      actorUserId: req.auth!.userId,
      action: nextStatus === 'ESCALATED' ? 'SUPPORT_TICKET_ESCALATED' : 'SUPPORT_TICKET_UPDATED',
      targetType: 'SupportTicket',
      targetId: id,
      metadata: body,
      req,
    });

    if (existing.createdByUserId !== req.auth!.userId) {
      await createNotification({
        organizationId: existing.organizationId,
        userId: existing.createdByUserId,
        type: 'SUPPORT_UPDATE',
        title: `Support ticket updated: ${existing.subject}`,
        message: `Ticket status is now ${updated.status}.`,
        linkPath: '/support',
      });
    }

    res.json(updated);
  },
);

supportRouter.post(
  '/:id/comments',
  requireAnyPermission('support:read_all', 'support:read_self'),
  validateBody(createSupportCommentSchema),
  async (req, res) => {
    const id = String(req.params.id);
    const ticket = await prisma.supportTicket.findUnique({ where: { id } });
    if (!ticket) throw notFound('Support ticket not found.');
    if (!hasRole(req, 'SUPER_ADMIN') && ticket.organizationId !== req.auth!.organizationId) {
      throw forbidden();
    }

    const canManage = hasPermission(req, 'support:manage');
    if (!canManage && ticket.createdByUserId !== req.auth!.userId) {
      throw forbidden();
    }

    const { body, isInternal } = req.body as { body: string; isInternal?: boolean };
    const comment = await prisma.supportComment.create({
      data: {
        ticketId: id,
        authorUserId: req.auth!.userId,
        body,
        isInternal: canManage ? Boolean(isInternal) : false,
      },
      include: { author: { select: { id: true, fullName: true } } },
    });

    res.status(201).json(comment);
  },
);

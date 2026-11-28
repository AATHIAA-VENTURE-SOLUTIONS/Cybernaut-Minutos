import { Request, Router } from 'express';
import {
  adjustLeaveBalanceSchema,
  createLeaveRequestSchema,
  createLeaveTypeSchema,
  reviewLeaveRequestSchema,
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
import { createNotification } from '../../services/notifications.js';

export const leaveRouter = Router();

leaveRouter.use(requireAuth);

leaveRouter.get('/types', async (req, res) => {
  const orgId = getScopedOrganizationId(req);
  const items = await prisma.leaveType.findMany({
    where: { organizationId: orgId },
    orderBy: { name: 'asc' },
  });
  res.json({ items });
});

leaveRouter.post(
  '/types',
  requirePermission('leave:types:write'),
  validateBody(createLeaveTypeSchema),
  async (req, res) => {
    const orgId = getScopedOrganizationId(req);
    const body = req.body as {
      name: string;
      code: string;
      defaultDaysPerYear: number;
      isPaid: boolean;
      description?: string;
    };

    const lt = await prisma.leaveType.create({
      data: {
        organizationId: orgId,
        name: body.name,
        code: body.code,
        defaultDaysPerYear: body.defaultDaysPerYear.toFixed(2),
        isPaid: body.isPaid,
        description: body.description ?? null,
      },
    });

    await recordAuditLog({
      organizationId: orgId,
      actorUserId: req.auth!.userId,
      action: 'LEAVE_TYPE_CREATED',
      targetType: 'LeaveType',
      targetId: lt.id,
      metadata: { code: lt.code },
      req,
    });

    res.status(201).json(lt);
  },
);

leaveRouter.get(
  '/balances',
  requireAnyPermission('leave:read_all', 'leave:read_self'),
  async (req, res) => {
    const orgId = getScopedOrganizationId(req);
    const readAll = hasPermission(req, 'leave:read_all');
    const year = Number(req.query.year) || new Date().getUTCFullYear();
    const employeeIdParam = typeof req.query.employeeId === 'string' ? req.query.employeeId : undefined;

    if (!readAll && !req.auth!.employeeId) {
      res.json({ items: [] });
      return;
    }

    const items = await prisma.leaveBalance.findMany({
      where: {
        organizationId: orgId,
        year,
        ...(!readAll ? { employeeId: req.auth!.employeeId! } : employeeIdParam ? { employeeId: employeeIdParam } : {}),
      },
      include: {
        leaveType: { select: { id: true, name: true, code: true, isPaid: true } },
        employee: { select: { id: true, employeeCode: true, user: { select: { fullName: true } } } },
      },
      orderBy: [{ employeeId: 'asc' }],
    });

    res.json({ items });
  },
);

leaveRouter.put(
  '/balances',
  requirePermission('leave:balances:write'),
  validateBody(adjustLeaveBalanceSchema),
  async (req, res) => {
    const orgId = getScopedOrganizationId(req);
    const body = req.body as {
      employeeId: string;
      leaveTypeId: string;
      year: number;
      allocatedDays: number;
    };

    const emp = await prisma.employee.findUnique({ where: { id: body.employeeId } });
    if (!emp || emp.organizationId !== orgId) throw notFound('Employee not found.');

    const balance = await prisma.leaveBalance.upsert({
      where: {
        employeeId_leaveTypeId_year: {
          employeeId: body.employeeId,
          leaveTypeId: body.leaveTypeId,
          year: body.year,
        },
      },
      update: { allocatedDays: body.allocatedDays.toFixed(2) },
      create: {
        organizationId: orgId,
        employeeId: body.employeeId,
        leaveTypeId: body.leaveTypeId,
        year: body.year,
        allocatedDays: body.allocatedDays.toFixed(2),
        usedDays: '0.00',
      },
    });

    await recordAuditLog({
      organizationId: orgId,
      actorUserId: req.auth!.userId,
      action: 'LEAVE_BALANCE_UPDATED',
      targetType: 'LeaveBalance',
      targetId: balance.id,
      metadata: body,
      req,
    });

    res.json(balance);
  },
);

leaveRouter.get(
  '/',
  requireAnyPermission('leave:read_all', 'leave:read_self'),
  async (req, res) => {
    const orgId = getScopedOrganizationId(req);
    const readAll = hasPermission(req, 'leave:read_all');

    if (!readAll && !req.auth!.employeeId) {
      res.json({ items: [] });
      return;
    }

    const items = await prisma.leaveRequest.findMany({
      where: {
        organizationId: orgId,
        ...(!readAll ? { employeeId: req.auth!.employeeId! } : {}),
      },
      orderBy: { createdAt: 'desc' },
      include: {
        employee: {
          select: {
            id: true,
            employeeCode: true,
            user: { select: { id: true, fullName: true, email: true } },
            department: { select: { name: true } },
          },
        },
        leaveType: { select: { id: true, name: true, code: true, isPaid: true } },
        approvals: {
          include: { approver: { select: { id: true, fullName: true } } },
          orderBy: { decidedAt: 'desc' },
        },
      },
    });

    res.json({ items });
  },
);

leaveRouter.post(
  '/',
  requirePermission('leave:request'),
  validateBody(createLeaveRequestSchema),
  async (req, res) => {
    if (!req.auth!.employeeId) throw badRequest('Employee record required to request leave.');
    const body = req.body as {
      leaveTypeId: string;
      startDate: string;
      endDate: string;
      reason: string;
    };

    const start = new Date(`${body.startDate}T00:00:00.000Z`);
    const end = new Date(`${body.endDate}T00:00:00.000Z`);
    if (end < start) {
      throw badRequest('End date must be on or after start date.');
    }

    const totalDays = Math.floor((end.getTime() - start.getTime()) / 86_400_000) + 1;
    const leaveType = await prisma.leaveType.findUnique({ where: { id: body.leaveTypeId } });
    if (!leaveType || leaveType.organizationId !== req.auth!.organizationId) {
      throw notFound('Leave type not found.');
    }

    const year = start.getUTCFullYear();
    const balance = await prisma.leaveBalance.findUnique({
      where: {
        employeeId_leaveTypeId_year: {
          employeeId: req.auth!.employeeId,
          leaveTypeId: body.leaveTypeId,
          year,
        },
      },
    });

    if (balance) {
      const remaining = Number(balance.allocatedDays) - Number(balance.usedDays);
      if (totalDays > remaining) {
        throw badRequest(`Insufficient leave balance. Remaining: ${remaining} day(s), requested: ${totalDays}.`);
      }
    }

    const created = await prisma.leaveRequest.create({
      data: {
        organizationId: req.auth!.organizationId,
        employeeId: req.auth!.employeeId,
        leaveTypeId: body.leaveTypeId,
        startDate: start,
        endDate: end,
        totalDays: totalDays.toFixed(2),
        reason: body.reason,
        status: 'PENDING',
      },
      include: {
        leaveType: { select: { name: true, code: true } },
      },
    });

    res.status(201).json(created);
  },
);

async function handleLeaveDecision(
  leaveRequestId: string,
  decision: 'APPROVED' | 'REJECTED',
  comment: string | undefined,
  req: Request,
) {
  const leaveReq = await prisma.leaveRequest.findUnique({
    where: { id: leaveRequestId },
    include: {
      employee: { select: { id: true, userId: true, organizationId: true } },
      leaveType: { select: { name: true } },
    },
  });
  if (!leaveReq) throw notFound('Leave request not found.');
  if (!hasRole(req, 'SUPER_ADMIN') && leaveReq.organizationId !== req.auth!.organizationId) {
    throw forbidden();
  }

  // Strictly block self-approval
  if (leaveReq.employeeId === req.auth!.employeeId) {
    throw forbidden('You cannot approve or reject your own leave request.');
  }

  if (leaveReq.status !== 'PENDING') {
    throw badRequest(`Leave request is already ${leaveReq.status}.`);
  }

  const year = leaveReq.startDate.getUTCFullYear();

  const updated = await prisma.$transaction(async (tx) => {
    const reqUpdated = await tx.leaveRequest.update({
      where: { id: leaveRequestId },
      data: { status: decision },
    });

    await tx.leaveApproval.create({
      data: {
        leaveRequestId,
        approverUserId: req.auth!.userId,
        decision,
        comment: comment ?? null,
      },
    });

    if (decision === 'APPROVED') {
      const bal = await tx.leaveBalance.findUnique({
        where: {
          employeeId_leaveTypeId_year: {
            employeeId: leaveReq.employeeId,
            leaveTypeId: leaveReq.leaveTypeId,
            year,
          },
        },
      });
      if (bal) {
        const nextUsed = Number(bal.usedDays) + Number(leaveReq.totalDays);
        if (nextUsed > Number(bal.allocatedDays)) {
          throw badRequest('Insufficient leave balance at approval time.');
        }
        await tx.leaveBalance.update({
          where: { id: bal.id },
          data: { usedDays: nextUsed.toFixed(2) },
        });
      }
    }

    return reqUpdated;
  });

  await recordAuditLog({
    organizationId: leaveReq.organizationId,
    actorUserId: req.auth!.userId,
    action: `LEAVE_REQUEST_${decision}`,
    targetType: 'LeaveRequest',
    targetId: leaveRequestId,
    metadata: { employeeId: leaveReq.employeeId, totalDays: String(leaveReq.totalDays) },
    req,
  });

  await createNotification({
    organizationId: leaveReq.organizationId,
    userId: leaveReq.employee.userId,
    type: 'LEAVE_DECISION',
    title: `Leave request ${decision.toLowerCase()}`,
    message: `Your ${leaveReq.leaveType.name} request (${leaveReq.totalDays} day(s)) was ${decision.toLowerCase()}.`,
    linkPath: '/leave',
  });

  return updated;
}

leaveRouter.post(
  '/:id/approve',
  requirePermission('leave:approve'),
  validateBody(reviewLeaveRequestSchema),
  async (req, res) => {
    const { comment } = req.body as { comment?: string };
    const updated = await handleLeaveDecision(String(req.params.id), 'APPROVED', comment, req);
    res.json(updated);
  },
);

leaveRouter.post(
  '/:id/reject',
  requirePermission('leave:approve'),
  validateBody(reviewLeaveRequestSchema),
  async (req, res) => {
    const { comment } = req.body as { comment?: string };
    const updated = await handleLeaveDecision(String(req.params.id), 'REJECTED', comment, req);
    res.json(updated);
  },
);

leaveRouter.post('/:id/cancel', requirePermission('leave:request'), async (req, res) => {
  const id = String(req.params.id);
  const leaveReq = await prisma.leaveRequest.findUnique({ where: { id } });
  if (!leaveReq) throw notFound('Leave request not found.');
  if (leaveReq.employeeId !== req.auth!.employeeId) {
    throw forbidden('You can only cancel your own pending leave requests.');
  }
  if (leaveReq.status !== 'PENDING') {
    throw badRequest('Only pending leave requests can be cancelled.');
  }
  const updated = await prisma.leaveRequest.update({
    where: { id },
    data: { status: 'CANCELLED' },
  });
  res.json(updated);
});

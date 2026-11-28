import { Router } from 'express';
import {
  attendanceCorrectionRequestSchema,
  attendanceCorrectionReviewSchema,
  checkInOutSchema,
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
import { badRequest, conflict, forbidden, notFound } from '../../utils/errors.js';
import { recordAuditLog } from '../../services/audit.js';

export const attendanceRouter = Router();

attendanceRouter.use(requireAuth);

function todayUtcDateOnly(): Date {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

attendanceRouter.get(
  '/',
  requireAnyPermission('attendance:read_all', 'attendance:read_self'),
  async (req, res) => {
    const orgId = getScopedOrganizationId(req);
    const readAll = hasPermission(req, 'attendance:read_all');
    const employeeIdParam = typeof req.query.employeeId === 'string' ? req.query.employeeId : undefined;
    const monthParam = typeof req.query.month === 'string' ? req.query.month : undefined; // YYYY-MM

    let dateRangeFilter: { gte: Date; lt: Date } | undefined;
    if (monthParam && /^\d{4}-\d{2}$/.test(monthParam)) {
      const [y, m] = monthParam.split('-').map(Number);
      const start = new Date(Date.UTC(y!, m! - 1, 1));
      const end = new Date(Date.UTC(y!, m!, 1));
      dateRangeFilter = { gte: start, lt: end };
    }

    const filterEmployeeId = readAll ? employeeIdParam : req.auth!.employeeId ?? undefined;
    if (!readAll && !req.auth!.employeeId) {
      res.json({ items: [], summary: { present: 0, halfDay: 0, absent: 0, corrected: 0 } });
      return;
    }

    const items = await prisma.attendanceRecord.findMany({
      where: {
        organizationId: orgId,
        ...(filterEmployeeId ? { employeeId: filterEmployeeId } : {}),
        ...(dateRangeFilter ? { attendanceDate: dateRangeFilter } : {}),
      },
      orderBy: { attendanceDate: 'desc' },
      take: 120,
      include: {
        employee: {
          select: {
            id: true,
            employeeCode: true,
            user: { select: { fullName: true } },
            department: { select: { name: true } },
          },
        },
      },
    });

    const summary = {
      present: items.filter((r) => r.status === 'PRESENT').length,
      halfDay: items.filter((r) => r.status === 'HALF_DAY').length,
      absent: items.filter((r) => r.status === 'ABSENT').length,
      corrected: items.filter((r) => r.status === 'CORRECTED').length,
      onLeave: items.filter((r) => r.status === 'ON_LEAVE').length,
    };

    res.json({ items, summary });
  },
);

attendanceRouter.post(
  '/check-in',
  requirePermission('attendance:check_in_out'),
  validateBody(checkInOutSchema),
  async (req, res) => {
    if (!req.auth!.employeeId) throw badRequest('Employee record required for check-in.');
    const today = todayUtcDateOnly();

    const existing = await prisma.attendanceRecord.findUnique({
      where: {
        employeeId_attendanceDate: {
          employeeId: req.auth!.employeeId,
          attendanceDate: today,
        },
      },
    });
    if (existing?.checkInAt) {
      throw conflict('You have already checked in today.');
    }

    const { notes } = req.body as { notes?: string };
    const now = new Date();

    const record = existing
      ? await prisma.attendanceRecord.update({
          where: { id: existing.id },
          data: { checkInAt: now, status: 'PRESENT', notes: notes ?? existing.notes },
        })
      : await prisma.attendanceRecord.create({
          data: {
            organizationId: req.auth!.organizationId,
            employeeId: req.auth!.employeeId,
            attendanceDate: today,
            checkInAt: now,
            status: 'PRESENT',
            notes: notes ?? null,
          },
        });

    res.status(201).json(record);
  },
);

attendanceRouter.post(
  '/check-out',
  requirePermission('attendance:check_in_out'),
  validateBody(checkInOutSchema),
  async (req, res) => {
    if (!req.auth!.employeeId) throw badRequest('Employee record required for check-out.');
    const today = todayUtcDateOnly();

    const existing = await prisma.attendanceRecord.findUnique({
      where: {
        employeeId_attendanceDate: {
          employeeId: req.auth!.employeeId,
          attendanceDate: today,
        },
      },
    });
    if (!existing || !existing.checkInAt) {
      throw badRequest('You must check in before checking out.');
    }
    if (existing.checkOutAt) {
      throw conflict('You have already checked out today.');
    }

    const { notes } = req.body as { notes?: string };
    const now = new Date();
    const hoursWorked = (now.getTime() - existing.checkInAt.getTime()) / 3_600_000;

    const updated = await prisma.attendanceRecord.update({
      where: { id: existing.id },
      data: {
        checkOutAt: now,
        status: hoursWorked < 4 ? 'HALF_DAY' : 'PRESENT',
        notes: notes ?? existing.notes,
      },
    });

    res.json(updated);
  },
);

attendanceRouter.get(
  '/corrections',
  requireAnyPermission('attendance:correct_review', 'attendance:correct_request'),
  async (req, res) => {
    const orgId = getScopedOrganizationId(req);
    const canReview = hasPermission(req, 'attendance:correct_review');

    const items = await prisma.attendanceCorrection.findMany({
      where: {
        organizationId: orgId,
        ...(!canReview && req.auth!.employeeId ? { employeeId: req.auth!.employeeId } : {}),
      },
      orderBy: { createdAt: 'desc' },
      include: {
        employee: {
          select: {
            id: true,
            employeeCode: true,
            user: { select: { fullName: true } },
          },
        },
        reviewedBy: { select: { id: true, fullName: true } },
      },
    });
    res.json({ items });
  },
);

attendanceRouter.post(
  '/corrections',
  requirePermission('attendance:correct_request'),
  validateBody(attendanceCorrectionRequestSchema),
  async (req, res) => {
    if (!req.auth!.employeeId) throw badRequest('Employee record required.');
    const body = req.body as {
      attendanceRecordId?: string;
      attendanceDate: string;
      requestedCheckIn?: string;
      requestedCheckOut?: string;
      reason: string;
    };

    const targetDate = new Date(`${body.attendanceDate}T00:00:00.000Z`);
    const existingRecord =
      body.attendanceRecordId
        ? await prisma.attendanceRecord.findUnique({ where: { id: body.attendanceRecordId } })
        : await prisma.attendanceRecord.findUnique({
            where: {
              employeeId_attendanceDate: {
                employeeId: req.auth!.employeeId,
                attendanceDate: targetDate,
              },
            },
          });

    if (existingRecord && existingRecord.employeeId !== req.auth!.employeeId) {
      throw forbidden('Cannot request attendance correction for another employee.');
    }

    const created = await prisma.attendanceCorrection.create({
      data: {
        organizationId: req.auth!.organizationId,
        employeeId: req.auth!.employeeId,
        attendanceRecordId: existingRecord?.id ?? null,
        attendanceDate: targetDate,
        requestedCheckIn: body.requestedCheckIn ? new Date(body.requestedCheckIn) : null,
        requestedCheckOut: body.requestedCheckOut ? new Date(body.requestedCheckOut) : null,
        reason: body.reason,
        status: 'PENDING',
      },
    });

    res.status(201).json(created);
  },
);

attendanceRouter.post(
  '/corrections/:id/review',
  requirePermission('attendance:correct_review'),
  validateBody(attendanceCorrectionReviewSchema),
  async (req, res) => {
    const id = String(req.params.id);
    const correction = await prisma.attendanceCorrection.findUnique({ where: { id } });
    if (!correction) throw notFound('Attendance correction not found.');
    if (!hasRole(req, 'SUPER_ADMIN') && correction.organizationId !== req.auth!.organizationId) {
      throw forbidden();
    }
    if (correction.employeeId === req.auth!.employeeId) {
      throw forbidden('You cannot approve or reject your own attendance correction.');
    }
    if (correction.status !== 'PENDING') {
      throw badRequest('Correction has already been reviewed.');
    }

    const { decision, reviewNotes } = req.body as {
      decision: 'APPROVED' | 'REJECTED';
      reviewNotes?: string;
    };

    const updated = await prisma.$transaction(async (tx) => {
      const reviewed = await tx.attendanceCorrection.update({
        where: { id },
        data: {
          status: decision,
          reviewedByUserId: req.auth!.userId,
          reviewNotes: reviewNotes ?? null,
          reviewedAt: new Date(),
        },
      });

      if (decision === 'APPROVED') {
        await tx.attendanceRecord.upsert({
          where: {
            employeeId_attendanceDate: {
              employeeId: correction.employeeId,
              attendanceDate: correction.attendanceDate,
            },
          },
          update: {
            ...(correction.requestedCheckIn ? { checkInAt: correction.requestedCheckIn } : {}),
            ...(correction.requestedCheckOut ? { checkOutAt: correction.requestedCheckOut } : {}),
            status: 'CORRECTED',
            notes: `Corrected via HR approval (${correction.reason})`,
          },
          create: {
            organizationId: correction.organizationId,
            employeeId: correction.employeeId,
            attendanceDate: correction.attendanceDate,
            checkInAt: correction.requestedCheckIn,
            checkOutAt: correction.requestedCheckOut,
            status: 'CORRECTED',
            notes: `Corrected via HR approval (${correction.reason})`,
          },
        });
      }

      return reviewed;
    });

    await recordAuditLog({
      organizationId: correction.organizationId,
      actorUserId: req.auth!.userId,
      action: `ATTENDANCE_CORRECTION_${decision}`,
      targetType: 'AttendanceCorrection',
      targetId: id,
      metadata: { employeeId: correction.employeeId },
      req,
    });

    res.json(updated);
  },
);

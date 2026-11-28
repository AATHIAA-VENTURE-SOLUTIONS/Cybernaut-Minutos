import { Router } from 'express';
import { createSalaryRecordSchema, upsertSalaryStructureSchema } from '@cybernaut/shared';
import { prisma } from '../../utils/prisma.js';
import {
  getScopedOrganizationId,
  hasPermission,
  hasRole,
  requireAuth,
  requirePermission,
} from '../../middleware/auth.js';
import { validateBody } from '../../middleware/validate.js';
import { uploadSingleFile } from '../../middleware/upload.js';
import { badRequest, forbidden, notFound } from '../../utils/errors.js';
import { recordAuditLog } from '../../services/audit.js';
import { createShortLivedDownloadToken, storageProvider } from '../../services/storage.js';
import { sensitiveRateLimiter } from '../../middleware/rateLimit.js';

export const payrollRouter = Router();

payrollRouter.use(requireAuth);

async function isEmployeeSalarySlipEnabled(organizationId: string): Promise<boolean> {
  const setting = await prisma.systemSetting.findFirst({
    where: { organizationId, key: 'enable_employee_salary_slips' },
  });
  return setting ? Boolean(setting.value) : true;
}

// Self-service salary slips (Employee / HR / Manager own slips only)
payrollRouter.get('/salary-slips/me', requirePermission('salary_slips:read_self'), async (req, res) => {
  const enabled = await isEmployeeSalarySlipEnabled(req.auth!.organizationId);
  if (!enabled && !hasPermission(req, 'payroll:read_all')) {
    throw forbidden('Self-service salary slip access is disabled for your organization.');
  }
  if (!req.auth!.employeeId) {
    res.json({ items: [], salaryStructure: null });
    return;
  }

  const [slips, structure, records] = await Promise.all([
    prisma.salarySlip.findMany({
      where: { employeeId: req.auth!.employeeId, organizationId: req.auth!.organizationId },
      orderBy: [{ payPeriodYear: 'desc' }, { payPeriodMonth: 'desc' }],
      include: {
        salaryRecord: {
          select: {
            currency: true,
            grossAmount: true,
            deductionsAmount: true,
            netAmount: true,
            status: true,
          },
        },
      },
    }),
    prisma.salaryStructure.findUnique({
      where: { employeeId: req.auth!.employeeId },
      select: {
        id: true,
        currency: true,
        basePay: true,
        allowances: true,
        deductions: true,
        effectiveFrom: true,
      },
    }),
    prisma.salaryRecord.findMany({
      where: { employeeId: req.auth!.employeeId, organizationId: req.auth!.organizationId },
      orderBy: [{ payPeriodYear: 'desc' }, { payPeriodMonth: 'desc' }],
    }),
  ]);

  await recordAuditLog({
    organizationId: req.auth!.organizationId,
    actorUserId: req.auth!.userId,
    action: 'SALARY_SLIPS_SELF_VIEWED',
    targetType: 'Employee',
    targetId: req.auth!.employeeId,
    req,
  });

  res.json({ items: slips, salaryStructure: structure, salaryRecords: records });
});

// Restricted HR-only payroll listing (never exposed globally)
payrollRouter.get('/salary-slips', requirePermission('payroll:read_all'), async (req, res) => {
  const orgId = getScopedOrganizationId(req);
  const employeeId = typeof req.query.employeeId === 'string' ? req.query.employeeId : undefined;

  const slips = await prisma.salarySlip.findMany({
    where: {
      organizationId: orgId,
      ...(employeeId ? { employeeId } : {}),
    },
    orderBy: [{ payPeriodYear: 'desc' }, { payPeriodMonth: 'desc' }, { issuedAt: 'desc' }],
    include: {
      employee: {
        select: {
          id: true,
          employeeCode: true,
          user: { select: { fullName: true, email: true } },
          department: { select: { name: true } },
        },
      },
      salaryRecord: true,
      uploadedBy: { select: { fullName: true } },
    },
  });

  await recordAuditLog({
    organizationId: orgId,
    actorUserId: req.auth!.userId,
    action: 'PAYROLL_SLIPS_LIST_ACCESSED',
    targetType: 'Organization',
    targetId: orgId,
    metadata: { count: slips.length },
    req,
  });

  res.json({ items: slips });
});

payrollRouter.post(
  '/salary-slips',
  requirePermission('salary_slips:upload'),
  uploadSingleFile,
  async (req, res) => {
    const orgId = getScopedOrganizationId(req);
    if (!req.file) throw badRequest('Salary slip file is required.');

    const employeeId = String(req.body?.employeeId || '');
    const payPeriodMonth = Number(req.body?.payPeriodMonth);
    const payPeriodYear = Number(req.body?.payPeriodYear);
    const salaryRecordId = req.body?.salaryRecordId ? String(req.body.salaryRecordId) : null;

    if (!employeeId || !Number.isInteger(payPeriodMonth) || payPeriodMonth < 1 || payPeriodMonth > 12) {
      throw badRequest('Valid employeeId and payPeriodMonth (1-12) are required.');
    }
    if (!Number.isInteger(payPeriodYear) || payPeriodYear < 2020 || payPeriodYear > 2100) {
      throw badRequest('Valid payPeriodYear is required.');
    }

    const employee = await prisma.employee.findUnique({ where: { id: employeeId } });
    if (!employee || employee.organizationId !== orgId) {
      throw notFound('Employee not found in this organization.');
    }

    const stored = await storageProvider.putObject(
      `salary-slips/${orgId}/${employee.id}`,
      req.file.originalname,
      req.file.mimetype,
      req.file.buffer,
    );

    const slip = await prisma.salarySlip.create({
      data: {
        organizationId: orgId,
        employeeId: employee.id,
        salaryRecordId,
        payPeriodMonth,
        payPeriodYear,
        storageKey: stored.storageKey,
        originalFilename: stored.originalFilename,
        mimeType: stored.mimeType,
        sizeBytes: stored.sizeBytes,
        uploadedByUserId: req.auth!.userId,
      },
    });

    await recordAuditLog({
      organizationId: orgId,
      actorUserId: req.auth!.userId,
      action: 'SALARY_SLIP_UPLOADED',
      targetType: 'SalarySlip',
      targetId: slip.id,
      metadata: { employeeId: employee.id, payPeriodYear, payPeriodMonth },
      req,
    });

    res.status(201).json(slip);
  },
);

payrollRouter.get('/salary-slips/:id/download-token', sensitiveRateLimiter, async (req, res) => {
  const slipId = String(req.params.id);
  const slip = await prisma.salarySlip.findUnique({ where: { id: slipId } });
  if (!slip) throw notFound('Salary slip not found.');
  if (!hasRole(req, 'SUPER_ADMIN') && slip.organizationId !== req.auth!.organizationId) {
    throw forbidden();
  }

  const isOwnSlip = req.auth!.employeeId === slip.employeeId;
  const canReadAll = hasPermission(req, 'payroll:read_all');
  const canReadSelf = hasPermission(req, 'salary_slips:read_self');

  if (!canReadAll) {
    if (!isOwnSlip || !canReadSelf) {
      throw forbidden('You are not authorized to access this salary slip.');
    }
    const enabled = await isEmployeeSalarySlipEnabled(slip.organizationId);
    if (!enabled) throw forbidden('Employee salary slip downloads are disabled.');
  }

  const token = createShortLivedDownloadToken(
    {
      storageKey: slip.storageKey,
      filename: slip.originalFilename,
      mimeType: slip.mimeType,
      userId: req.auth!.userId,
      resourceType: 'SALARY_SLIP',
      resourceId: slip.id,
    },
    60,
  );

  await recordAuditLog({
    organizationId: slip.organizationId,
    actorUserId: req.auth!.userId,
    action: 'SALARY_SLIP_DOWNLOAD_LINK_ISSUED',
    targetType: 'SalarySlip',
    targetId: slip.id,
    metadata: { employeeId: slip.employeeId, isOwnSlip },
    req,
  });

  res.json({ downloadUrl: `/api/v1/files/download?token=${encodeURIComponent(token)}` });
});

payrollRouter.get('/structures', requirePermission('payroll:read_all'), async (req, res) => {
  const orgId = getScopedOrganizationId(req);
  const items = await prisma.salaryStructure.findMany({
    where: { organizationId: orgId },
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
  res.json({ items });
});

payrollRouter.put(
  '/structures',
  requirePermission('payroll:write'),
  validateBody(upsertSalaryStructureSchema),
  async (req, res) => {
    const orgId = getScopedOrganizationId(req);
    const body = req.body as {
      employeeId: string;
      currency: string;
      basePay: string;
      allowances: string;
      deductions: string;
      effectiveFrom: string;
    };

    const emp = await prisma.employee.findUnique({ where: { id: body.employeeId } });
    if (!emp || emp.organizationId !== orgId) throw notFound('Employee not found.');

    const structure = await prisma.salaryStructure.upsert({
      where: { employeeId: body.employeeId },
      update: {
        currency: body.currency,
        basePay: body.basePay,
        allowances: body.allowances,
        deductions: body.deductions,
        effectiveFrom: new Date(`${body.effectiveFrom}T00:00:00.000Z`),
      },
      create: {
        organizationId: orgId,
        employeeId: body.employeeId,
        currency: body.currency,
        basePay: body.basePay,
        allowances: body.allowances,
        deductions: body.deductions,
        effectiveFrom: new Date(`${body.effectiveFrom}T00:00:00.000Z`),
      },
    });

    await recordAuditLog({
      organizationId: orgId,
      actorUserId: req.auth!.userId,
      action: 'SALARY_STRUCTURE_SAVED',
      targetType: 'SalaryStructure',
      targetId: structure.id,
      metadata: { employeeId: body.employeeId, currency: body.currency },
      req,
    });

    res.json(structure);
  },
);

payrollRouter.get('/records', requirePermission('payroll:read_all'), async (req, res) => {
  const orgId = getScopedOrganizationId(req);
  const items = await prisma.salaryRecord.findMany({
    where: { organizationId: orgId },
    orderBy: [{ payPeriodYear: 'desc' }, { payPeriodMonth: 'desc' }],
    include: {
      employee: {
        select: {
          id: true,
          employeeCode: true,
          user: { select: { fullName: true } },
        },
      },
    },
  });
  res.json({ items });
});

payrollRouter.post(
  '/records',
  requirePermission('payroll:write'),
  validateBody(createSalaryRecordSchema),
  async (req, res) => {
    const orgId = getScopedOrganizationId(req);
    const body = req.body as {
      employeeId: string;
      payPeriodMonth: number;
      payPeriodYear: number;
      currency: string;
      grossAmount: string;
      deductionsAmount: string;
      netAmount: string;
      status: 'ISSUED' | 'PAID';
      notes?: string;
    };

    const emp = await prisma.employee.findUnique({ where: { id: body.employeeId } });
    if (!emp || emp.organizationId !== orgId) throw notFound('Employee not found.');

    const record = await prisma.salaryRecord.upsert({
      where: {
        employeeId_payPeriodYear_payPeriodMonth: {
          employeeId: body.employeeId,
          payPeriodYear: body.payPeriodYear,
          payPeriodMonth: body.payPeriodMonth,
        },
      },
      update: {
        currency: body.currency,
        grossAmount: body.grossAmount,
        deductionsAmount: body.deductionsAmount,
        netAmount: body.netAmount,
        status: body.status,
        notes: body.notes ?? null,
      },
      create: {
        organizationId: orgId,
        employeeId: body.employeeId,
        payPeriodMonth: body.payPeriodMonth,
        payPeriodYear: body.payPeriodYear,
        currency: body.currency,
        grossAmount: body.grossAmount,
        deductionsAmount: body.deductionsAmount,
        netAmount: body.netAmount,
        status: body.status,
        notes: body.notes ?? null,
        createdByUserId: req.auth!.userId,
      },
    });

    await recordAuditLog({
      organizationId: orgId,
      actorUserId: req.auth!.userId,
      action: 'SALARY_RECORD_SAVED',
      targetType: 'SalaryRecord',
      targetId: record.id,
      metadata: {
        employeeId: body.employeeId,
        payPeriodYear: body.payPeriodYear,
        payPeriodMonth: body.payPeriodMonth,
      },
      req,
    });

    res.status(201).json(record);
  },
);

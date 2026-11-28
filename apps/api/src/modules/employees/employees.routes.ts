import { Router } from 'express';
import {
  createEmployeeSchema,
  createInternFeedbackSchema,
  createLearningResourceSchema,
  updateEmployeeSchema,
  updateOwnProfileSchema,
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
import { uploadSingleFile } from '../../middleware/upload.js';
import { badRequest, conflict, forbidden, notFound } from '../../utils/errors.js';
import { recordAuditLog } from '../../services/audit.js';
import { createShortLivedDownloadToken, storageProvider } from '../../services/storage.js';
import { sensitiveRateLimiter } from '../../middleware/rateLimit.js';

export const employeesRouter = Router();

employeesRouter.use(requireAuth);

async function getManagerAccessibleEmployeeIds(managerEmployeeId: string): Promise<Set<string>> {
  const [reports, managedProjects] = await Promise.all([
    prisma.reportingRelationship.findMany({
      where: { managerId: managerEmployeeId, effectiveTo: null },
      select: { employeeId: true },
    }),
    prisma.project.findMany({
      where: { managerId: managerEmployeeId },
      select: { members: { select: { employeeId: true } } },
    }),
  ]);
  const ids = new Set<string>([managerEmployeeId]);
  for (const r of reports) ids.add(r.employeeId);
  for (const p of managedProjects) {
    for (const m of p.members) ids.add(m.employeeId);
  }
  return ids;
}

employeesRouter.get('/me', requirePermission('profile:read_self'), async (req, res) => {
  if (!req.auth!.employeeId) {
    throw notFound('Employee profile not initialized for this user.');
  }

  const emp = await prisma.employee.findUnique({
    where: { id: req.auth!.employeeId },
    include: {
      user: { select: { id: true, email: true, fullName: true, timezone: true, status: true } },
      department: true,
      designation: true,
      profile: true,
      reportingTo: {
        where: { effectiveTo: null },
        include: {
          manager: {
            select: {
              id: true,
              employeeCode: true,
              user: { select: { fullName: true, email: true } },
              designation: { select: { title: true } },
            },
          },
        },
      },
      directReports: {
        where: { effectiveTo: null },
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
    },
  });

  if (!emp) throw notFound('Employee profile not found.');
  res.json(emp);
});

employeesRouter.patch(
  '/me',
  requirePermission('profile:write_self'),
  validateBody(updateOwnProfileSchema),
  async (req, res) => {
    const body = req.body as {
      fullName?: string;
      phone?: string | null;
      address?: string | null;
      emergencyContact?: string | null;
      bio?: string | null;
      skills?: string[];
      timezone?: string;
    };

    if (!req.auth!.employeeId) {
      await prisma.user.update({
        where: { id: req.auth!.userId },
        data: {
          ...(body.fullName !== undefined ? { fullName: body.fullName } : {}),
          ...(body.timezone !== undefined ? { timezone: body.timezone } : {}),
        },
      });
      res.json({ ok: true });
      return;
    }

    await prisma.$transaction(async (tx) => {
      if (body.fullName !== undefined || body.timezone !== undefined) {
        await tx.user.update({
          where: { id: req.auth!.userId },
          data: {
            ...(body.fullName !== undefined ? { fullName: body.fullName } : {}),
            ...(body.timezone !== undefined ? { timezone: body.timezone } : {}),
          },
        });
      }

      await tx.employeeProfile.upsert({
        where: { employeeId: req.auth!.employeeId! },
        update: {
          ...(body.phone !== undefined ? { phone: body.phone } : {}),
          ...(body.address !== undefined ? { address: body.address } : {}),
          ...(body.emergencyContact !== undefined ? { emergencyContact: body.emergencyContact } : {}),
          ...(body.bio !== undefined ? { bio: body.bio } : {}),
          ...(body.skills !== undefined ? { skills: body.skills } : {}),
        },
        create: {
          employeeId: req.auth!.employeeId!,
          phone: body.phone ?? null,
          address: body.address ?? null,
          emergencyContact: body.emergencyContact ?? null,
          bio: body.bio ?? null,
          skills: body.skills ?? undefined,
        },
      });
    });

    await recordAuditLog({
      organizationId: req.auth!.organizationId,
      actorUserId: req.auth!.userId,
      action: 'SELF_PROFILE_UPDATED',
      targetType: 'Employee',
      targetId: req.auth!.employeeId,
      req,
    });

    res.json({ ok: true });
  },
);

employeesRouter.get(
  '/',
  requireAnyPermission('employees:read_all', 'employees:read_team'),
  async (req, res) => {
    const orgId = getScopedOrganizationId(req);
    const canReadAll = hasPermission(req, 'employees:read_all');

    let allowedIds: Set<string> | null = null;
    if (!canReadAll) {
      if (!req.auth!.employeeId) {
        res.json({ items: [] });
        return;
      }
      allowedIds = await getManagerAccessibleEmployeeIds(req.auth!.employeeId);
    }

    const employees = await prisma.employee.findMany({
      where: {
        organizationId: orgId,
        ...(allowedIds ? { id: { in: Array.from(allowedIds) } } : {}),
      },
      orderBy: { employeeCode: 'asc' },
      include: {
        user: {
          select: {
            id: true,
            email: true,
            fullName: true,
            status: true,
            userRoles: { include: { role: { select: { code: true, name: true } } } },
          },
        },
        department: { select: { id: true, name: true, code: true } },
        designation: { select: { id: true, title: true, level: true } },
        profile: { select: { phone: true, bio: true, skills: true } },
        reportingTo: {
          where: { effectiveTo: null },
          include: {
            manager: { select: { id: true, employeeCode: true, user: { select: { fullName: true } } } },
          },
        },
      },
    });

    res.json({ items: employees });
  },
);

employeesRouter.post(
  '/',
  requirePermission('employees:write'),
  validateBody(createEmployeeSchema),
  async (req, res) => {
    const body = req.body as {
      userId: string;
      employeeCode: string;
      departmentId?: string | null;
      designationId?: string | null;
      employmentType: 'FULL_TIME' | 'PART_TIME' | 'CONTRACT' | 'INTERN';
      onboardingStatus: 'PENDING' | 'IN_PROGRESS' | 'COMPLETED';
      joinDate?: string;
      managerEmployeeId?: string | null;
      phone?: string;
      address?: string;
      emergencyContact?: string;
      bio?: string;
      skills?: string[];
    };

    const targetUser = await prisma.user.findUnique({ where: { id: body.userId } });
    if (!targetUser) throw notFound('User not found.');
    if (!hasRole(req, 'SUPER_ADMIN') && targetUser.organizationId !== req.auth!.organizationId) {
      throw forbidden();
    }

    const existing = await prisma.employee.findUnique({ where: { userId: body.userId } });
    if (existing) throw conflict('Employee record already exists for this user.');

    const created = await prisma.$transaction(async (tx) => {
      const emp = await tx.employee.create({
        data: {
          organizationId: targetUser.organizationId,
          userId: body.userId,
          employeeCode: body.employeeCode,
          departmentId: body.departmentId ?? null,
          designationId: body.designationId ?? null,
          employmentType: body.employmentType,
          onboardingStatus: body.onboardingStatus,
          joinDate: body.joinDate ? new Date(body.joinDate) : new Date(),
          profile: {
            create: {
              phone: body.phone ?? null,
              address: body.address ?? null,
              emergencyContact: body.emergencyContact ?? null,
              bio: body.bio ?? null,
              skills: body.skills ?? undefined,
            },
          },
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
      return emp;
    });

    await recordAuditLog({
      organizationId: targetUser.organizationId,
      actorUserId: req.auth!.userId,
      action: 'EMPLOYEE_CREATED',
      targetType: 'Employee',
      targetId: created.id,
      metadata: { employeeCode: created.employeeCode },
      req,
    });

    res.status(201).json(created);
  },
);

employeesRouter.get('/:id', async (req, res) => {
  const employeeId = String(req.params.id);
  const emp = await prisma.employee.findUnique({
    where: { id: employeeId },
    include: {
      user: { select: { id: true, email: true, fullName: true, status: true, timezone: true } },
      department: true,
      designation: true,
      profile: true,
      reportingTo: {
        where: { effectiveTo: null },
        include: {
          manager: { select: { id: true, employeeCode: true, user: { select: { fullName: true } } } },
        },
      },
    },
  });
  if (!emp) throw notFound('Employee not found.');
  if (!hasRole(req, 'SUPER_ADMIN') && emp.organizationId !== req.auth!.organizationId) {
    throw forbidden();
  }

  const isSelf = req.auth!.employeeId === emp.id;
  if (!isSelf && !hasPermission(req, 'employees:read_all')) {
    if (hasPermission(req, 'employees:read_team') && req.auth!.employeeId) {
      const teamIds = await getManagerAccessibleEmployeeIds(req.auth!.employeeId);
      if (!teamIds.has(emp.id)) throw forbidden();
    } else {
      throw forbidden();
    }
  }

  res.json(emp);
});

employeesRouter.patch(
  '/:id',
  requirePermission('employees:write'),
  validateBody(updateEmployeeSchema),
  async (req, res) => {
    const employeeId = String(req.params.id);
    const existing = await prisma.employee.findUnique({ where: { id: employeeId } });
    if (!existing) throw notFound('Employee not found.');
    if (!hasRole(req, 'SUPER_ADMIN') && existing.organizationId !== req.auth!.organizationId) {
      throw forbidden();
    }

    const body = req.body as {
      departmentId?: string | null;
      designationId?: string | null;
      employmentType?: 'FULL_TIME' | 'PART_TIME' | 'CONTRACT' | 'INTERN';
      onboardingStatus?: 'PENDING' | 'IN_PROGRESS' | 'COMPLETED';
      employmentStatus?: 'ACTIVE' | 'ON_LEAVE' | 'TERMINATED' | 'COMPLETED';
      managerEmployeeId?: string | null;
      phone?: string | null;
      address?: string | null;
      emergencyContact?: string | null;
      bio?: string | null;
      skills?: string[];
      internshipEndDate?: string | null;
      mentorEmployeeId?: string | null;
    };

    const updated = await prisma.$transaction(async (tx) => {
      const emp = await tx.employee.update({
        where: { id: employeeId },
        data: {
          ...(body.departmentId !== undefined ? { departmentId: body.departmentId } : {}),
          ...(body.designationId !== undefined ? { designationId: body.designationId } : {}),
          ...(body.employmentType !== undefined ? { employmentType: body.employmentType } : {}),
          ...(body.onboardingStatus !== undefined ? { onboardingStatus: body.onboardingStatus } : {}),
          ...(body.employmentStatus !== undefined ? { employmentStatus: body.employmentStatus } : {}),
          ...(body.internshipEndDate !== undefined
            ? { internshipEndDate: body.internshipEndDate ? new Date(body.internshipEndDate) : null }
            : {}),
        },
      });

      if (
        body.phone !== undefined ||
        body.address !== undefined ||
        body.emergencyContact !== undefined ||
        body.bio !== undefined ||
        body.skills !== undefined
      ) {
        await tx.employeeProfile.upsert({
          where: { employeeId },
          update: {
            ...(body.phone !== undefined ? { phone: body.phone } : {}),
            ...(body.address !== undefined ? { address: body.address } : {}),
            ...(body.emergencyContact !== undefined ? { emergencyContact: body.emergencyContact } : {}),
            ...(body.bio !== undefined ? { bio: body.bio } : {}),
            ...(body.skills !== undefined ? { skills: body.skills } : {}),
          },
          create: {
            employeeId,
            phone: body.phone ?? null,
            address: body.address ?? null,
            emergencyContact: body.emergencyContact ?? null,
            bio: body.bio ?? null,
            skills: body.skills ?? undefined,
          },
        });
      }

      const nextManager = body.mentorEmployeeId !== undefined ? body.mentorEmployeeId : body.managerEmployeeId;
      if (nextManager !== undefined) {
        if (nextManager === employeeId) {
          throw badRequest('An employee cannot be their own reporting manager.');
        }
        await tx.reportingRelationship.updateMany({
          where: { employeeId, effectiveTo: null },
          data: { effectiveTo: new Date() },
        });
        if (nextManager) {
          await tx.reportingRelationship.create({
            data: {
              employeeId,
              managerId: nextManager,
              relationshipType: emp.employmentType === 'INTERN' ? 'MENTOR' : 'PRIMARY_MANAGER',
            },
          });
        }
      }

      return emp;
    });

    await recordAuditLog({
      organizationId: existing.organizationId,
      actorUserId: req.auth!.userId,
      action: 'EMPLOYEE_UPDATED',
      targetType: 'Employee',
      targetId: employeeId,
      metadata: { updatedFields: Object.keys(body) },
      req,
    });

    res.json(updated);
  },
);

// Employee Documents (Private Storage + Short-lived Authorized Download Links)
employeesRouter.get('/:id/documents', async (req, res) => {
  const employeeId = String(req.params.id);
  const emp = await prisma.employee.findUnique({ where: { id: employeeId } });
  if (!emp) throw notFound('Employee not found.');
  if (!hasRole(req, 'SUPER_ADMIN') && emp.organizationId !== req.auth!.organizationId) {
    throw forbidden();
  }

  const isSelf = req.auth!.employeeId === emp.id;
  if (!isSelf && !hasPermission(req, 'employees:documents:read')) {
    throw forbidden('Only authorized HR personnel or the employee may view employee documents.');
  }

  const docs = await prisma.employeeDocument.findMany({
    where: { employeeId },
    orderBy: { createdAt: 'desc' },
    select: {
      id: true,
      title: true,
      category: true,
      originalFilename: true,
      mimeType: true,
      sizeBytes: true,
      createdAt: true,
      uploadedBy: { select: { fullName: true } },
    },
  });

  res.json({ items: docs });
});

employeesRouter.post(
  '/:id/documents',
  requirePermission('employees:documents:write'),
  uploadSingleFile,
  async (req, res) => {
    const employeeId = String(req.params.id);
    const emp = await prisma.employee.findUnique({ where: { id: employeeId } });
    if (!emp) throw notFound('Employee not found.');
    if (!hasRole(req, 'SUPER_ADMIN') && emp.organizationId !== req.auth!.organizationId) {
      throw forbidden();
    }

    if (!req.file) throw badRequest('Document file is required.');
    const title = String(req.body?.title || req.file.originalname).slice(0, 160);
    const category = String(req.body?.category || 'HR_RECORD').slice(0, 60);

    const stored = await storageProvider.putObject(
      `employee-docs/${emp.organizationId}/${emp.id}`,
      req.file.originalname,
      req.file.mimetype,
      req.file.buffer,
    );

    const doc = await prisma.employeeDocument.create({
      data: {
        employeeId: emp.id,
        title,
        category,
        storageKey: stored.storageKey,
        originalFilename: stored.originalFilename,
        mimeType: stored.mimeType,
        sizeBytes: stored.sizeBytes,
        uploadedByUserId: req.auth!.userId,
      },
    });

    await recordAuditLog({
      organizationId: emp.organizationId,
      actorUserId: req.auth!.userId,
      action: 'EMPLOYEE_DOCUMENT_UPLOADED',
      targetType: 'EmployeeDocument',
      targetId: doc.id,
      metadata: { employeeId: emp.id, category },
      req,
    });

    res.status(201).json(doc);
  },
);

employeesRouter.get('/documents/:docId/download-token', sensitiveRateLimiter, async (req, res) => {
  const docId = String(req.params.docId);
  const doc = await prisma.employeeDocument.findUnique({
    where: { id: docId },
    include: { employee: { select: { id: true, organizationId: true } } },
  });
  if (!doc) throw notFound('Document not found.');
  if (!hasRole(req, 'SUPER_ADMIN') && doc.employee.organizationId !== req.auth!.organizationId) {
    throw forbidden();
  }

  const isSelf = req.auth!.employeeId === doc.employee.id;
  if (!isSelf && !hasPermission(req, 'employees:documents:read')) {
    throw forbidden();
  }

  const token = createShortLivedDownloadToken({
    storageKey: doc.storageKey,
    filename: doc.originalFilename,
    mimeType: doc.mimeType,
    userId: req.auth!.userId,
    resourceType: 'EMPLOYEE_DOCUMENT',
    resourceId: doc.id,
  });

  await recordAuditLog({
    organizationId: doc.employee.organizationId,
    actorUserId: req.auth!.userId,
    action: 'EMPLOYEE_DOCUMENT_DOWNLOAD_LINK_ISSUED',
    targetType: 'EmployeeDocument',
    targetId: doc.id,
    req,
  });

  res.json({ downloadUrl: `/api/v1/files/download?token=${encodeURIComponent(token)}` });
});

// Intern Mentoring Feedback & Optional Learning Resources
employeesRouter.get(
  '/internships/feedback',
  requireAnyPermission('intern:progress:read', 'intern:feedback:write'),
  async (req, res) => {
    const orgId = getScopedOrganizationId(req);
    const isInternOnly = hasRole(req, 'INTERN') && !hasPermission(req, 'intern:feedback:write');

    const items = await prisma.internFeedback.findMany({
      where: {
        organizationId: orgId,
        ...(isInternOnly && req.auth!.employeeId ? { internEmployeeId: req.auth!.employeeId } : {}),
      },
      orderBy: { createdAt: 'desc' },
      include: {
        intern: { select: { id: true, employeeCode: true, user: { select: { fullName: true } } } },
        mentor: { select: { id: true, employeeCode: true, user: { select: { fullName: true } } } },
        project: { select: { id: true, name: true, code: true } },
      },
    });
    res.json({ items });
  },
);

employeesRouter.post(
  '/internships/feedback',
  requirePermission('intern:feedback:write'),
  validateBody(createInternFeedbackSchema),
  async (req, res) => {
    if (!req.auth!.employeeId) throw badRequest('Mentor employee profile required.');
    const body = req.body as {
      internEmployeeId: string;
      projectId?: string | null;
      rating?: number;
      milestoneNote: string;
      feedback: string;
    };

    const intern = await prisma.employee.findUnique({ where: { id: body.internEmployeeId } });
    if (!intern || intern.organizationId !== req.auth!.organizationId) {
      throw notFound('Intern not found in organization.');
    }

    const created = await prisma.internFeedback.create({
      data: {
        organizationId: req.auth!.organizationId,
        internEmployeeId: intern.id,
        mentorEmployeeId: req.auth!.employeeId,
        projectId: body.projectId ?? null,
        rating: body.rating ?? null,
        milestoneNote: body.milestoneNote,
        feedback: body.feedback,
      },
    });

    await recordAuditLog({
      organizationId: req.auth!.organizationId,
      actorUserId: req.auth!.userId,
      action: 'INTERN_FEEDBACK_CREATED',
      targetType: 'InternFeedback',
      targetId: created.id,
      metadata: { internEmployeeId: intern.id },
      req,
    });

    res.status(201).json(created);
  },
);

employeesRouter.get('/internships/learning', requirePermission('learning:read'), async (req, res) => {
  const orgId = getScopedOrganizationId(req);
  const setting = await prisma.systemSetting.findFirst({
    where: { organizationId: orgId, key: 'enable_intern_learning_resources' },
  });
  const enabled = setting ? Boolean(setting.value) : true;
  if (!enabled && hasRole(req, 'INTERN')) {
    res.json({ enabled: false, items: [] });
    return;
  }

  const items = await prisma.learningResource.findMany({
    where: { organizationId: orgId },
    orderBy: { createdAt: 'desc' },
    include: { createdBy: { select: { fullName: true } } },
  });
  res.json({ enabled, items });
});

employeesRouter.post(
  '/internships/learning',
  requirePermission('learning:write'),
  validateBody(createLearningResourceSchema),
  async (req, res) => {
    const orgId = getScopedOrganizationId(req);
    const body = req.body as {
      title: string;
      category: string;
      description?: string;
      resourceUrl: string;
    };
    const item = await prisma.learningResource.create({
      data: {
        organizationId: orgId,
        title: body.title,
        category: body.category,
        description: body.description ?? null,
        resourceUrl: body.resourceUrl,
        createdByUserId: req.auth!.userId,
      },
    });
    res.status(201).json(item);
  },
);

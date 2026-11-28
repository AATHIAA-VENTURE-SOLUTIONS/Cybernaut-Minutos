import { Request, Router } from 'express';
import {
  ALLOWED_TASK_TRANSITIONS,
  createTaskCommentSchema,
  createTaskSchema,
  reviewTaskSchema,
  submitTaskSchema,
  TaskStatus,
  updateTaskSchema,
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
import { badRequest, forbidden, notFound } from '../../utils/errors.js';
import { createNotification } from '../../services/notifications.js';
import { createShortLivedDownloadToken, storageProvider } from '../../services/storage.js';
import { sensitiveRateLimiter } from '../../middleware/rateLimit.js';

export const tasksRouter = Router();

tasksRouter.use(requireAuth);

async function getAccessibleTask(taskId: string, req: Request) {
  const task = await prisma.task.findUnique({
    where: { id: taskId },
    include: {
      project: {
        include: { members: { select: { employeeId: true } } },
      },
      milestone: { select: { id: true, title: true } },
      assignees: {
        include: {
          assignee: {
            select: {
              id: true,
              employeeCode: true,
              userId: true,
              user: { select: { id: true, fullName: true, email: true } },
            },
          },
        },
      },
      comments: {
        orderBy: { createdAt: 'asc' },
        include: { author: { select: { id: true, fullName: true } } },
      },
      attachments: {
        orderBy: { createdAt: 'desc' },
        include: { uploadedBy: { select: { id: true, fullName: true } } },
      },
      statusHistory: {
        orderBy: { changedAt: 'asc' },
        include: { changedBy: { select: { id: true, fullName: true } } },
      },
    },
  });
  if (!task) throw notFound('Task not found.');
  if (!hasRole(req, 'SUPER_ADMIN') && task.organizationId !== req.auth!.organizationId) {
    throw forbidden();
  }

  if (hasPermission(req, 'tasks:read_all')) return task;

  const empId = req.auth!.employeeId;
  const isAssignee = Boolean(empId && task.assignees.some((a) => a.assigneeId === empId));
  const isProjectLeadOrMember = Boolean(
    empId &&
      (task.project.managerId === empId ||
        task.project.members.some((m) => m.employeeId === empId)),
  );

  if (!isAssignee && !isProjectLeadOrMember) {
    throw forbidden('You do not have access to this task.');
  }
  return task;
}

tasksRouter.get(
  '/',
  requireAnyPermission('tasks:read_all', 'tasks:read_assigned'),
  async (req, res) => {
    const orgId = getScopedOrganizationId(req);
    const readAll = hasPermission(req, 'tasks:read_all');
    const projectId = typeof req.query.projectId === 'string' ? req.query.projectId : undefined;
    const statusFilter = typeof req.query.status === 'string' ? (req.query.status as TaskStatus) : undefined;
    const empId = req.auth!.employeeId;

    const tasks = await prisma.task.findMany({
      where: {
        organizationId: orgId,
        ...(projectId ? { projectId } : {}),
        ...(statusFilter ? { status: statusFilter } : {}),
        ...(!readAll && empId
          ? {
              OR: [
                { assignees: { some: { assigneeId: empId } } },
                { project: { managerId: empId } },
                { project: { members: { some: { employeeId: empId } } } },
              ],
            }
          : !readAll
            ? { id: '00000000-0000-0000-0000-000000000000' }
            : {}),
      },
      orderBy: [{ dueDate: 'asc' }, { createdAt: 'desc' }],
      include: {
        project: { select: { id: true, name: true, code: true, managerId: true } },
        milestone: { select: { id: true, title: true } },
        assignees: {
          include: {
            assignee: {
              select: {
                id: true,
                employeeCode: true,
                userId: true,
                user: { select: { fullName: true } },
              },
            },
          },
        },
        _count: { select: { comments: true, attachments: true } },
      },
    });

    res.json({ items: tasks });
  },
);

tasksRouter.post(
  '/',
  requirePermission('tasks:create'),
  validateBody(createTaskSchema),
  async (req, res) => {
    const body = req.body as {
      projectId: string;
      milestoneId?: string | null;
      title: string;
      description?: string;
      priority: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
      dueDate?: string | null;
      assigneeEmployeeIds?: string[];
    };

    const project = await prisma.project.findUnique({ where: { id: body.projectId } });
    if (!project) throw notFound('Project not found.');
    if (!hasRole(req, 'SUPER_ADMIN') && project.organizationId !== req.auth!.organizationId) {
      throw forbidden();
    }
    if (!hasPermission(req, 'projects:read_all') && project.managerId !== req.auth!.employeeId) {
      throw forbidden('Only the project manager or administrator can create tasks on this project.');
    }

    const assigneeIds = Array.from(new Set(body.assigneeEmployeeIds ?? []));
    const assignees = assigneeIds.length
      ? await prisma.employee.findMany({
          where: { id: { in: assigneeIds }, organizationId: project.organizationId },
          select: { id: true, userId: true },
        })
      : [];

    if (assignees.length !== assigneeIds.length) {
      throw badRequest('One or more assignees do not belong to the organization.');
    }

    const task = await prisma.task.create({
      data: {
        organizationId: project.organizationId,
        projectId: project.id,
        milestoneId: body.milestoneId ?? null,
        title: body.title,
        description: body.description ?? null,
        priority: body.priority,
        status: 'TODO',
        dueDate: body.dueDate ? new Date(body.dueDate) : null,
        assignees: {
          create: assignees.map((a) => ({ assigneeId: a.id })),
        },
        statusHistory: {
          create: {
            changedByUserId: req.auth!.userId,
            fromStatus: null,
            toStatus: 'TODO',
            note: 'Task created',
          },
        },
      },
      include: {
        assignees: { include: { assignee: { select: { id: true, userId: true, user: { select: { fullName: true } } } } } },
      },
    });

    for (const a of assignees) {
      await createNotification({
        organizationId: project.organizationId,
        userId: a.userId,
        type: 'TASK_ASSIGNED',
        title: 'New task assigned',
        message: `You were assigned "${task.title}" in ${project.name}.`,
        linkPath: '/tasks',
      });
    }

    res.status(201).json(task);
  },
);

tasksRouter.get('/:id', requireAnyPermission('tasks:read_all', 'tasks:read_assigned'), async (req, res) => {
  const task = await getAccessibleTask(String(req.params.id), req);
  res.json(task);
});

tasksRouter.patch('/:id', validateBody(updateTaskSchema), async (req, res) => {
  const task = await getAccessibleTask(String(req.params.id), req);
  const body = req.body as {
    milestoneId?: string | null;
    title?: string;
    description?: string | null;
    priority?: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
    status?: TaskStatus;
    dueDate?: string | null;
    assigneeEmployeeIds?: string[];
  };

  const canWrite =
    hasPermission(req, 'tasks:write') &&
    (hasPermission(req, 'tasks:read_all') || task.project.managerId === req.auth!.employeeId);
  const isAssignee = Boolean(
    req.auth!.employeeId && task.assignees.some((a) => a.assigneeId === req.auth!.employeeId),
  );

  if (!canWrite) {
    // Assignees with tasks:submit may transition their own task between TODO <-> IN_PROGRESS -> SUBMITTED_FOR_REVIEW
    const allowedSelfKeys = Object.keys(body).every((k) => k === 'status');
    if (
      !allowedSelfKeys ||
      !isAssignee ||
      !hasPermission(req, 'tasks:submit') ||
      !body.status ||
      !['IN_PROGRESS', 'TODO', 'SUBMITTED_FOR_REVIEW'].includes(body.status)
    ) {
      throw forbidden('Only task managers or assignees (status updates) may update this task.');
    }
  }

  if (body.status && body.status !== task.status) {
    const allowedNext = ALLOWED_TASK_TRANSITIONS[task.status as TaskStatus] ?? [];
    if (!allowedNext.includes(body.status)) {
      throw badRequest(`Invalid task status transition from ${task.status} to ${body.status}.`);
    }
    if (
      (body.status === 'APPROVED' || body.status === 'CHANGES_REQUESTED') &&
      !hasPermission(req, 'tasks:review')
    ) {
      throw forbidden('Only reviewers/managers can approve or request changes on a task.');
    }
  }

  const updated = await prisma.$transaction(async (tx) => {
    if (body.assigneeEmployeeIds !== undefined && canWrite) {
      const ids = Array.from(new Set(body.assigneeEmployeeIds));
      await tx.taskAssignee.deleteMany({ where: { taskId: task.id } });
      if (ids.length) {
        await tx.taskAssignee.createMany({
          data: ids.map((assigneeId) => ({ taskId: task.id, assigneeId })),
        });
      }
    }

    const next = await tx.task.update({
      where: { id: task.id },
      data: {
        ...(canWrite && body.milestoneId !== undefined ? { milestoneId: body.milestoneId } : {}),
        ...(canWrite && body.title !== undefined ? { title: body.title } : {}),
        ...(canWrite && body.description !== undefined ? { description: body.description } : {}),
        ...(canWrite && body.priority !== undefined ? { priority: body.priority } : {}),
        ...(canWrite && body.dueDate !== undefined
          ? { dueDate: body.dueDate ? new Date(body.dueDate) : null }
          : {}),
        ...(body.status !== undefined
          ? {
              status: body.status,
              ...(body.status === 'SUBMITTED_FOR_REVIEW' ? { submittedAt: new Date() } : {}),
            }
          : {}),
      },
    });

    if (body.status && body.status !== task.status) {
      await tx.taskStatusHistory.create({
        data: {
          taskId: task.id,
          changedByUserId: req.auth!.userId,
          fromStatus: task.status,
          toStatus: body.status,
          note: `Status updated to ${body.status}`,
        },
      });
    }
    return next;
  });

  res.json(updated);
});

tasksRouter.post(
  '/:id/submit',
  requirePermission('tasks:submit'),
  validateBody(submitTaskSchema),
  async (req, res) => {
    const task = await getAccessibleTask(String(req.params.id), req);
    const isAssignee = Boolean(
      req.auth!.employeeId && task.assignees.some((a) => a.assigneeId === req.auth!.employeeId),
    );
    if (!isAssignee && !hasPermission(req, 'tasks:write')) {
      throw forbidden('Only assigned contributors may submit this task for review.');
    }

    if (!['TODO', 'IN_PROGRESS', 'CHANGES_REQUESTED'].includes(task.status)) {
      throw badRequest(`Cannot submit task currently in ${task.status} status.`);
    }

    const { note } = req.body as { note?: string };

    const updated = await prisma.$transaction(async (tx) => {
      const t = await tx.task.update({
        where: { id: task.id },
        data: { status: 'SUBMITTED_FOR_REVIEW', submittedAt: new Date() },
      });
      await tx.taskStatusHistory.create({
        data: {
          taskId: task.id,
          changedByUserId: req.auth!.userId,
          fromStatus: task.status,
          toStatus: 'SUBMITTED_FOR_REVIEW',
          note: note || 'Submitted for review',
        },
      });
      return t;
    });

    if (task.project.managerId) {
      const mgr = await prisma.employee.findUnique({
        where: { id: task.project.managerId },
        select: { userId: true },
      });
      if (mgr) {
        await createNotification({
          organizationId: task.organizationId,
          userId: mgr.userId,
          type: 'TASK_REVIEWED',
          title: 'Task submitted for review',
          message: `${req.auth!.fullName} submitted "${task.title}" for review.`,
          linkPath: '/tasks',
        });
      }
    }

    res.json(updated);
  },
);

tasksRouter.post(
  '/:id/review',
  requirePermission('tasks:review'),
  validateBody(reviewTaskSchema),
  async (req, res) => {
    const task = await getAccessibleTask(String(req.params.id), req);
    if (!hasPermission(req, 'projects:read_all') && task.project.managerId !== req.auth!.employeeId) {
      throw forbidden('Only the project manager can review tasks in this project.');
    }
    if (task.status !== 'SUBMITTED_FOR_REVIEW') {
      throw badRequest('Task must be in SUBMITTED_FOR_REVIEW status before review.');
    }

    const { decision, comment } = req.body as {
      decision: 'APPROVED' | 'CHANGES_REQUESTED' | 'COMPLETED';
      comment: string;
    };

    const updated = await prisma.$transaction(async (tx) => {
      const t = await tx.task.update({
        where: { id: task.id },
        data: {
          status: decision,
          reviewedAt: new Date(),
          reviewComment: comment,
        },
      });
      await tx.taskStatusHistory.create({
        data: {
          taskId: task.id,
          changedByUserId: req.auth!.userId,
          fromStatus: task.status,
          toStatus: decision,
          note: comment,
        },
      });
      await tx.taskComment.create({
        data: {
          taskId: task.id,
          authorUserId: req.auth!.userId,
          body: `[Review: ${decision}] ${comment}`,
        },
      });
      return t;
    });

    for (const a of task.assignees) {
      await createNotification({
        organizationId: task.organizationId,
        userId: a.assignee.userId,
        type: 'TASK_REVIEWED',
        title: `Task ${decision.toLowerCase().replace('_', ' ')}`,
        message: `"${task.title}" was reviewed: ${comment}`,
        linkPath: '/tasks',
      });
    }

    res.json(updated);
  },
);

tasksRouter.post(
  '/:id/comments',
  requireAnyPermission('tasks:read_all', 'tasks:read_assigned'),
  validateBody(createTaskCommentSchema),
  async (req, res) => {
    const task = await getAccessibleTask(String(req.params.id), req);
    const { body } = req.body as { body: string };
    const comment = await prisma.taskComment.create({
      data: {
        taskId: task.id,
        authorUserId: req.auth!.userId,
        body,
      },
      include: { author: { select: { id: true, fullName: true } } },
    });
    res.status(201).json(comment);
  },
);

tasksRouter.post(
  '/:id/attachments',
  requireAnyPermission('tasks:read_all', 'tasks:read_assigned'),
  uploadSingleFile,
  async (req, res) => {
    const task = await getAccessibleTask(String(req.params.id), req);
    if (!req.file) throw badRequest('Attachment file is required.');

    const stored = await storageProvider.putObject(
      `task-attachments/${task.organizationId}/${task.id}`,
      req.file.originalname,
      req.file.mimetype,
      req.file.buffer,
    );

    const attachment = await prisma.taskAttachment.create({
      data: {
        taskId: task.id,
        uploadedByUserId: req.auth!.userId,
        storageKey: stored.storageKey,
        originalFilename: stored.originalFilename,
        mimeType: stored.mimeType,
        sizeBytes: stored.sizeBytes,
      },
      include: { uploadedBy: { select: { id: true, fullName: true } } },
    });

    res.status(201).json(attachment);
  },
);

tasksRouter.get('/attachments/:attachmentId/download-token', sensitiveRateLimiter, async (req, res) => {
  const attachmentId = String(req.params.attachmentId);
  const att = await prisma.taskAttachment.findUnique({ where: { id: attachmentId } });
  if (!att) throw notFound('Attachment not found.');
  await getAccessibleTask(att.taskId, req);

  const token = createShortLivedDownloadToken({
    storageKey: att.storageKey,
    filename: att.originalFilename,
    mimeType: att.mimeType,
    userId: req.auth!.userId,
    resourceType: 'TASK_ATTACHMENT',
    resourceId: att.id,
  });

  res.json({ downloadUrl: `/api/v1/files/download?token=${encodeURIComponent(token)}` });
});

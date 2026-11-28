import { Request, Router } from 'express';
import { createDiscussionPostSchema, createDiscussionThreadSchema } from '@cybernaut/shared';
import { prisma } from '../../utils/prisma.js';
import {
  getScopedOrganizationId,
  hasPermission,
  hasRole,
  requireAuth,
  requirePermission,
} from '../../middleware/auth.js';
import { validateBody } from '../../middleware/validate.js';
import { forbidden, notFound } from '../../utils/errors.js';
import { createNotification, emitDiscussionPost } from '../../services/notifications.js';

export const discussionsRouter = Router();

discussionsRouter.use(requireAuth);

async function assertCanAccessThreadProject(projectId: string | null, req: Request) {
  if (!projectId) return;
  const project = await prisma.project.findUnique({
    where: { id: projectId },
    include: { members: { select: { employeeId: true } } },
  });
  if (!project) throw notFound('Project not found.');
  if (!hasRole(req, 'SUPER_ADMIN') && project.organizationId !== req.auth!.organizationId) {
    throw forbidden();
  }
  if (hasPermission(req, 'projects:read_all')) return;
  const empId = req.auth!.employeeId;
  const ok = Boolean(
    empId && (project.managerId === empId || project.members.some((m) => m.employeeId === empId)),
  );
  if (!ok) throw forbidden('You must be a member of this project to access its discussions.');
}

discussionsRouter.get('/', requirePermission('discussions:read'), async (req, res) => {
  const orgId = getScopedOrganizationId(req);
  const projectIdParam = typeof req.query.projectId === 'string' ? req.query.projectId : undefined;
  const readAllProjects = hasPermission(req, 'projects:read_all');
  const empId = req.auth!.employeeId;

  if (projectIdParam) {
    await assertCanAccessThreadProject(projectIdParam, req);
  }

  const threads = await prisma.discussionThread.findMany({
    where: {
      organizationId: orgId,
      ...(projectIdParam ? { projectId: projectIdParam } : {}),
      ...(!readAllProjects
        ? {
            OR: [
              { projectId: null },
              ...(empId
                ? [
                    { project: { managerId: empId } },
                    { project: { members: { some: { employeeId: empId } } } },
                  ]
                : []),
            ],
          }
        : {}),
    },
    orderBy: { updatedAt: 'desc' },
    include: {
      project: { select: { id: true, name: true, code: true } },
      author: { select: { id: true, fullName: true } },
      posts: {
        orderBy: { createdAt: 'asc' },
        include: { author: { select: { id: true, fullName: true } } },
      },
    },
  });

  res.json({ items: threads });
});

discussionsRouter.post(
  '/',
  requirePermission('discussions:write'),
  validateBody(createDiscussionThreadSchema),
  async (req, res) => {
    const orgId = getScopedOrganizationId(req);
    const body = req.body as {
      projectId?: string | null;
      title: string;
      initialPost: string;
    };

    if (body.projectId) {
      await assertCanAccessThreadProject(body.projectId, req);
    }

    const thread = await prisma.discussionThread.create({
      data: {
        organizationId: orgId,
        projectId: body.projectId ?? null,
        authorUserId: req.auth!.userId,
        title: body.title,
        posts: {
          create: {
            authorUserId: req.auth!.userId,
            body: body.initialPost,
          },
        },
      },
      include: {
        project: { select: { id: true, name: true, code: true } },
        author: { select: { id: true, fullName: true } },
        posts: { include: { author: { select: { id: true, fullName: true } } } },
      },
    });

    emitDiscussionPost(
      thread.projectId ? `project:${thread.projectId}` : `org:${thread.organizationId}`,
      { threadId: thread.id, post: thread.posts[0] },
    );

    res.status(201).json(thread);
  },
);

discussionsRouter.post(
  '/:id/posts',
  requirePermission('discussions:write'),
  validateBody(createDiscussionPostSchema),
  async (req, res) => {
    const threadId = String(req.params.id);
    const thread = await prisma.discussionThread.findUnique({ where: { id: threadId } });
    if (!thread) throw notFound('Discussion thread not found.');
    if (!hasRole(req, 'SUPER_ADMIN') && thread.organizationId !== req.auth!.organizationId) {
      throw forbidden();
    }
    await assertCanAccessThreadProject(thread.projectId, req);

    const { body, mentionedEmployeeIds } = req.body as {
      body: string;
      mentionedEmployeeIds?: string[];
    };

    const post = await prisma.$transaction(async (tx) => {
      const created = await tx.discussionPost.create({
        data: {
          threadId,
          authorUserId: req.auth!.userId,
          body,
          mentionedEmployeeIds: mentionedEmployeeIds ?? undefined,
        },
        include: { author: { select: { id: true, fullName: true } } },
      });
      await tx.discussionThread.update({
        where: { id: threadId },
        data: { updatedAt: new Date() },
      });
      return created;
    });

    emitDiscussionPost(
      thread.projectId ? `project:${thread.projectId}` : `org:${thread.organizationId}`,
      { threadId, post },
    );

    if (mentionedEmployeeIds?.length) {
      const mentionedEmps = await prisma.employee.findMany({
        where: { id: { in: mentionedEmployeeIds }, organizationId: thread.organizationId },
        select: { userId: true },
      });
      for (const m of mentionedEmps) {
        if (m.userId !== req.auth!.userId) {
          await createNotification({
            organizationId: thread.organizationId,
            userId: m.userId,
            type: 'DISCUSSION_MENTION',
            title: `Mentioned in "${thread.title}"`,
            message: `${req.auth!.fullName}: ${body.slice(0, 140)}`,
            linkPath: '/discussions',
          });
        }
      }
    }

    res.status(201).json(post);
  },
);

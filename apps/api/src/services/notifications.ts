import { Server as SocketIOServer } from 'socket.io';
import { prisma } from '../utils/prisma.js';

let ioInstance: SocketIOServer | null = null;

export function attachSocketServer(io: SocketIOServer): void {
  ioInstance = io;
}

export function getSocketServer(): SocketIOServer | null {
  return ioInstance;
}

export async function createNotification(params: {
  organizationId: string;
  userId: string;
  type:
    | 'TASK_ASSIGNED'
    | 'TASK_REVIEWED'
    | 'LEAVE_DECISION'
    | 'ANNOUNCEMENT'
    | 'DISCUSSION_MENTION'
    | 'SUPPORT_UPDATE';
  title: string;
  message: string;
  linkPath?: string;
}): Promise<void> {
  const prefs = await prisma.notificationPreference.findUnique({
    where: { userId: params.userId },
  });

  if (prefs) {
    if (params.type === 'TASK_ASSIGNED' && !prefs.taskAssignments) return;
    if (params.type === 'TASK_REVIEWED' && !prefs.taskReviews) return;
    if (params.type === 'LEAVE_DECISION' && !prefs.leaveDecisions) return;
    if (params.type === 'ANNOUNCEMENT' && !prefs.announcements) return;
    if (params.type === 'DISCUSSION_MENTION' && !prefs.discussions) return;
    if (params.type === 'SUPPORT_UPDATE' && !prefs.supportUpdates) return;
  }

  const created = await prisma.notification.create({
    data: {
      organizationId: params.organizationId,
      userId: params.userId,
      type: params.type,
      title: params.title,
      message: params.message,
      linkPath: params.linkPath ?? null,
    },
  });

  if (ioInstance) {
    ioInstance.to(`user:${params.userId}`).emit('notification:new', created);
  }
}

export function emitDiscussionPost(roomKey: string, payload: unknown): void {
  if (ioInstance) {
    ioInstance.to(roomKey).emit('discussion:post', payload);
  }
}

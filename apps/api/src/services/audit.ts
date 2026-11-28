import { Prisma } from '@prisma/client';
import { Request } from 'express';
import { prisma } from '../utils/prisma.js';

export interface AuditInput {
  organizationId?: string | null;
  actorUserId?: string | null;
  action: string;
  targetType: string;
  targetId?: string | null;
  metadata?: Record<string, unknown>;
  req?: Request;
}

export async function recordAuditLog(input: AuditInput): Promise<void> {
  const ipAddress = input.req?.ip || input.req?.socket?.remoteAddress || null;
  const userAgent = input.req?.get('user-agent')?.slice(0, 300) || null;

  await prisma.auditLog.create({
    data: {
      organizationId: input.organizationId ?? null,
      actorUserId: input.actorUserId ?? null,
      action: input.action,
      targetType: input.targetType,
      targetId: input.targetId ?? null,
      ipAddress,
      userAgent,
      metadata: (input.metadata ?? undefined) as Prisma.InputJsonValue | undefined,
    },
  });
}

export interface SecurityEventInput {
  organizationId?: string | null;
  userId?: string | null;
  eventType: string;
  severity: 'INFO' | 'WARNING' | 'CRITICAL';
  details?: Record<string, unknown>;
  req?: Request;
}

export async function recordSecurityEvent(input: SecurityEventInput): Promise<void> {
  const ipAddress = input.req?.ip || input.req?.socket?.remoteAddress || null;
  const userAgent = input.req?.get('user-agent')?.slice(0, 300) || null;

  await prisma.securityEvent.create({
    data: {
      organizationId: input.organizationId ?? null,
      userId: input.userId ?? null,
      eventType: input.eventType,
      severity: input.severity,
      ipAddress,
      userAgent,
      details: (input.details ?? undefined) as Prisma.InputJsonValue | undefined,
    },
  });
}

import crypto from 'node:crypto';
import { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { PermissionCode, RoleCode } from '@cybernaut/shared';
import { assertSecretReady, env } from '../config/env.js';
import { prisma } from '../utils/prisma.js';
import { forbidden, unauthorized } from '../utils/errors.js';

export const ACCESS_COOKIE_NAME = 'cm_access';
export const REFRESH_COOKIE_NAME = 'cm_refresh';
export const CSRF_COOKIE_NAME = 'cm_csrf';

export interface AccessTokenClaims {
  sub: string;
  sid: string;
  orgId: string;
  type: 'access';
}

export interface AuthContext {
  userId: string;
  sessionId: string;
  organizationId: string;
  email: string;
  fullName: string;
  timezone: string;
  employeeId: string | null;
  roles: RoleCode[];
  permissions: Set<PermissionCode>;
}

declare module 'express-serve-static-core' {
  interface Request {
    auth?: AuthContext;
  }
}

export function signAccessToken(claims: Omit<AccessTokenClaims, 'type'>): string {
  return jwt.sign({ ...claims, type: 'access' }, assertSecretReady(env.JWT_ACCESS_SECRET, 'JWT_ACCESS_SECRET'), {
    expiresIn: `${env.ACCESS_TOKEN_TTL_MINUTES}m`,
    issuer: 'cybernaut-minutos',
  });
}

export function verifyAccessToken(token: string): AccessTokenClaims {
  const payload = jwt.verify(token, assertSecretReady(env.JWT_ACCESS_SECRET, 'JWT_ACCESS_SECRET'), {
    issuer: 'cybernaut-minutos',
  }) as AccessTokenClaims;
  if (payload.type !== 'access' || !payload.sub || !payload.sid) {
    throw new Error('Invalid access token claims');
  }
  return payload;
}

export function generateCsrfToken(): string {
  return crypto.randomBytes(24).toString('base64url');
}

export function setAuthCookies(
  res: Response,
  accessToken: string,
  refreshToken: string,
  csrfToken: string,
): void {
  const cookieBase = {
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: env.COOKIE_SECURE,
    path: '/',
  };

  res.cookie(ACCESS_COOKIE_NAME, accessToken, {
    ...cookieBase,
    maxAge: env.ACCESS_TOKEN_TTL_MINUTES * 60 * 1000,
  });

  res.cookie(REFRESH_COOKIE_NAME, refreshToken, {
    ...cookieBase,
    path: '/api/v1/auth',
    maxAge: env.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000,
  });

  res.cookie(CSRF_COOKIE_NAME, csrfToken, {
    httpOnly: false,
    sameSite: 'lax',
    secure: env.COOKIE_SECURE,
    path: '/',
    maxAge: env.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000,
  });
}

export function clearAuthCookies(res: Response): void {
  const clearBase = {
    sameSite: 'lax' as const,
    secure: env.COOKIE_SECURE,
  };
  res.clearCookie(ACCESS_COOKIE_NAME, { ...clearBase, httpOnly: true, path: '/' });
  res.clearCookie(REFRESH_COOKIE_NAME, { ...clearBase, httpOnly: true, path: '/api/v1/auth' });
  res.clearCookie(CSRF_COOKIE_NAME, { ...clearBase, httpOnly: false, path: '/' });
}

export async function resolveAuthFromToken(token: string): Promise<AuthContext> {
  let claims: AccessTokenClaims;
  try {
    claims = verifyAccessToken(token);
  } catch {
    throw unauthorized('Invalid or expired session token.');
  }

  const session = await prisma.session.findUnique({
    where: { id: claims.sid },
    select: { id: true, userId: true, revokedAt: true, expiresAt: true },
  });

  if (!session || session.userId !== claims.sub || session.revokedAt || session.expiresAt <= new Date()) {
    throw unauthorized('Session has expired or been revoked.');
  }

  const user = await prisma.user.findUnique({
    where: { id: claims.sub },
    include: {
      employee: { select: { id: true } },
      userRoles: {
        include: {
          role: {
            include: {
              rolePermissions: {
                include: { permission: { select: { code: true } } },
              },
            },
          },
        },
      },
    },
  });

  if (!user || user.status !== 'ACTIVE') {
    throw unauthorized('Account is inactive or suspended.');
  }

  const roles: RoleCode[] = [];
  const permissions = new Set<PermissionCode>();

  for (const ur of user.userRoles) {
    roles.push(ur.role.code as RoleCode);
    for (const rp of ur.role.rolePermissions) {
      permissions.add(rp.permission.code as PermissionCode);
    }
  }

  return {
    userId: user.id,
    sessionId: session.id,
    organizationId: user.organizationId,
    email: user.email,
    fullName: user.fullName,
    timezone: user.timezone,
    employeeId: user.employee?.id ?? null,
    roles,
    permissions,
  };
}

export async function requireAuth(req: Request, _res: Response, next: NextFunction): Promise<void> {
  const cookieToken = req.cookies?.[ACCESS_COOKIE_NAME] as string | undefined;
  const authHeader = req.get('authorization');
  const bearerToken =
    authHeader && authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : undefined;

  const token = cookieToken || bearerToken;
  if (!token) {
    return next(unauthorized('Authentication required.'));
  }

  try {
    req.auth = await resolveAuthFromToken(token);
    next();
  } catch (err) {
    next(err);
  }
}

export function hasPermission(req: Request, permission: PermissionCode): boolean {
  return Boolean(req.auth?.permissions.has(permission));
}

export function hasRole(req: Request, role: RoleCode): boolean {
  return Boolean(req.auth?.roles.includes(role));
}

export function requirePermission(...permissions: PermissionCode[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.auth) return next(unauthorized());
    const ok = permissions.every((p) => req.auth!.permissions.has(p));
    if (!ok) {
      return next(forbidden('Insufficient permissions for this resource.'));
    }
    next();
  };
}

export function requireAnyPermission(...permissions: PermissionCode[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.auth) return next(unauthorized());
    const ok = permissions.some((p) => req.auth!.permissions.has(p));
    if (!ok) {
      return next(forbidden('Insufficient permissions for this resource.'));
    }
    next();
  };
}

export function requireRole(...roles: RoleCode[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.auth) return next(unauthorized());
    const ok = roles.some((r) => req.auth!.roles.includes(r));
    if (!ok) {
      return next(forbidden('Role does not permit access to this endpoint.'));
    }
    next();
  };
}

export function getScopedOrganizationId(req: Request): string {
  if (!req.auth) throw unauthorized();
  const requestedOrgId =
    typeof req.query.organizationId === 'string' ? req.query.organizationId : undefined;
  if (requestedOrgId && hasRole(req, 'SUPER_ADMIN')) {
    return requestedOrgId;
  }
  return req.auth.organizationId;
}

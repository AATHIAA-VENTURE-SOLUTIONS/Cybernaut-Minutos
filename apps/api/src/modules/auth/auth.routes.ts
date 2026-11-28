import { Router } from 'express';
import {
  changePasswordSchema,
  forgotPasswordSchema,
  loginSchema,
  resetPasswordSchema,
  verifyMfaSchema,
} from '@cybernaut/shared';
import { prisma } from '../../utils/prisma.js';
import {
  decryptSecret,
  encryptSecret,
  generateBase32Secret,
  generateOpaqueToken,
  hashPassword,
  sha256Hex,
  verifyPassword,
  verifyTotpCode,
} from '../../utils/crypto.js';
import {
  clearAuthCookies,
  generateCsrfToken,
  REFRESH_COOKIE_NAME,
  requireAuth,
  setAuthCookies,
  signAccessToken,
} from '../../middleware/auth.js';
import { validateBody } from '../../middleware/validate.js';
import { authRateLimiter } from '../../middleware/rateLimit.js';
import { badRequest, unauthorized } from '../../utils/errors.js';
import { recordAuditLog, recordSecurityEvent } from '../../services/audit.js';
import { env } from '../../config/env.js';

export const authRouter = Router();

authRouter.get('/csrf', (req, res) => {
  const token = generateCsrfToken();
  res.cookie('cm_csrf', token, {
    httpOnly: false,
    sameSite: 'lax',
    secure: env.COOKIE_SECURE,
    path: '/',
    maxAge: env.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000,
  });
  res.json({ csrfToken: token });
});

authRouter.post('/login', authRateLimiter, validateBody(loginSchema), async (req, res) => {
  const { email, password, mfaCode } = req.body as {
    email: string;
    password: string;
    mfaCode?: string;
  };
  const normalizedEmail = email.toLowerCase();

  const user = await prisma.user.findUnique({
    where: { email: normalizedEmail },
    include: {
      organization: { select: { id: true, name: true, slug: true, isActive: true, timezone: true } },
      employee: { select: { id: true, employeeCode: true, departmentId: true, designationId: true } },
      userRoles: {
        include: {
          role: {
            include: {
              rolePermissions: { include: { permission: { select: { code: true } } } },
            },
          },
        },
      },
    },
  });

  if (!user) {
    await recordSecurityEvent({
      eventType: 'LOGIN_FAILED_UNKNOWN_USER',
      severity: 'WARNING',
      details: { email: normalizedEmail },
      req,
    });
    throw unauthorized('Invalid email or password.');
  }

  if (user.status !== 'ACTIVE' || !user.organization.isActive) {
    await recordSecurityEvent({
      organizationId: user.organizationId,
      userId: user.id,
      eventType: 'LOGIN_BLOCKED_INACTIVE_ACCOUNT',
      severity: 'WARNING',
      req,
    });
    throw unauthorized('Your account or organization is currently inactive.');
  }

  const valid = await verifyPassword(user.passwordHash, password);
  if (!valid) {
    await recordSecurityEvent({
      organizationId: user.organizationId,
      userId: user.id,
      eventType: 'LOGIN_FAILED_BAD_PASSWORD',
      severity: 'WARNING',
      req,
    });
    throw unauthorized('Invalid email or password.');
  }

  if (user.mfaEnabled && user.mfaSecretEncrypted) {
    if (!mfaCode) {
      res.status(200).json({ mfaRequired: true });
      return;
    }
    const secret = decryptSecret(user.mfaSecretEncrypted);
    if (!verifyTotpCode(secret, mfaCode)) {
      await recordSecurityEvent({
        organizationId: user.organizationId,
        userId: user.id,
        eventType: 'LOGIN_FAILED_BAD_MFA',
        severity: 'WARNING',
        req,
      });
      throw unauthorized('Invalid authenticator verification code.');
    }
  }

  const refreshToken = generateOpaqueToken(48);
  const refreshTokenHash = sha256Hex(refreshToken);
  const expiresAt = new Date(Date.now() + env.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000);
  const familyId = crypto.randomUUID();

  const session = await prisma.session.create({
    data: {
      userId: user.id,
      refreshTokenHash,
      familyId,
      userAgent: req.get('user-agent')?.slice(0, 300) ?? null,
      ipAddress: req.ip || req.socket.remoteAddress || null,
      expiresAt,
    },
  });

  await prisma.user.update({
    where: { id: user.id },
    data: { lastLoginAt: new Date() },
  });

  const accessToken = signAccessToken({
    sub: user.id,
    sid: session.id,
    orgId: user.organizationId,
  });
  const csrfToken = generateCsrfToken();

  setAuthCookies(res, accessToken, refreshToken, csrfToken);

  await recordSecurityEvent({
    organizationId: user.organizationId,
    userId: user.id,
    eventType: 'LOGIN_SUCCESS',
    severity: 'INFO',
    req,
  });

  const roles = user.userRoles.map((ur) => ur.role.code);
  const permissions = Array.from(
    new Set(user.userRoles.flatMap((ur) => ur.role.rolePermissions.map((rp) => rp.permission.code))),
  );

  res.json({
    csrfToken,
    user: {
      id: user.id,
      email: user.email,
      fullName: user.fullName,
      timezone: user.timezone,
      mfaEnabled: user.mfaEnabled,
      organization: user.organization,
      employee: user.employee,
      roles,
      permissions,
    },
  });
});

authRouter.post('/refresh', async (req, res) => {
  const refreshToken = req.cookies?.[REFRESH_COOKIE_NAME] as string | undefined;
  if (!refreshToken) {
    throw unauthorized('Refresh token missing.');
  }

  const tokenHash = sha256Hex(refreshToken);
  const existing = await prisma.session.findUnique({
    where: { refreshTokenHash: tokenHash },
    include: { user: { select: { id: true, organizationId: true, status: true } } },
  });

  if (!existing) {
    clearAuthCookies(res);
    throw unauthorized('Invalid refresh token.');
  }

  if (existing.revokedAt) {
    // Reuse detection: revoke all sessions in the same token family
    await prisma.session.updateMany({
      where: { familyId: existing.familyId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    await recordSecurityEvent({
      organizationId: existing.user.organizationId,
      userId: existing.userId,
      eventType: 'REFRESH_TOKEN_REUSE_DETECTED',
      severity: 'CRITICAL',
      req,
    });
    clearAuthCookies(res);
    throw unauthorized('Session compromised and revoked. Please sign in again.');
  }

  if (existing.expiresAt <= new Date() || existing.user.status !== 'ACTIVE') {
    await prisma.session.update({
      where: { id: existing.id },
      data: { revokedAt: new Date() },
    });
    clearAuthCookies(res);
    throw unauthorized('Session expired.');
  }

  const newRefreshToken = generateOpaqueToken(48);
  const newHash = sha256Hex(newRefreshToken);
  const newExpires = new Date(Date.now() + env.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000);

  const nextSession = await prisma.$transaction(async (tx) => {
    await tx.session.update({
      where: { id: existing.id },
      data: { revokedAt: new Date() },
    });
    return tx.session.create({
      data: {
        userId: existing.userId,
        refreshTokenHash: newHash,
        familyId: existing.familyId,
        userAgent: req.get('user-agent')?.slice(0, 300) ?? null,
        ipAddress: req.ip || req.socket.remoteAddress || null,
        expiresAt: newExpires,
      },
    });
  });

  const accessToken = signAccessToken({
    sub: existing.userId,
    sid: nextSession.id,
    orgId: existing.user.organizationId,
  });
  const csrfToken = generateCsrfToken();

  setAuthCookies(res, accessToken, newRefreshToken, csrfToken);
  res.json({ ok: true, csrfToken });
});

authRouter.post('/logout', async (req, res) => {
  const refreshToken = req.cookies?.[REFRESH_COOKIE_NAME] as string | undefined;
  if (refreshToken) {
    const hash = sha256Hex(refreshToken);
    const session = await prisma.session.findUnique({
      where: { refreshTokenHash: hash },
      include: { user: { select: { organizationId: true } } },
    });
    if (session && !session.revokedAt) {
      await prisma.session.update({
        where: { id: session.id },
        data: { revokedAt: new Date() },
      });
      await recordSecurityEvent({
        organizationId: session.user.organizationId,
        userId: session.userId,
        eventType: 'LOGOUT',
        severity: 'INFO',
        req,
      });
    }
  } else if (req.auth) {
    await prisma.session.updateMany({
      where: { id: req.auth.sessionId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }
  clearAuthCookies(res);
  res.json({ ok: true });
});

authRouter.post('/forgot-password', authRateLimiter, validateBody(forgotPasswordSchema), async (req, res) => {
  const { email } = req.body as { email: string };
  const user = await prisma.user.findUnique({ where: { email: email.toLowerCase() } });

  if (user && user.status === 'ACTIVE') {
    const rawToken = generateOpaqueToken(32);
    const tokenHash = sha256Hex(rawToken);
    await prisma.passwordResetToken.create({
      data: {
        userId: user.id,
        tokenHash,
        expiresAt: new Date(Date.now() + 30 * 60 * 1000),
      },
    });
    await recordSecurityEvent({
      organizationId: user.organizationId,
      userId: user.id,
      eventType: 'PASSWORD_RESET_REQUESTED',
      severity: 'INFO',
      req,
    });
    if (env.NODE_ENV === 'development') {
      console.info(`[auth] Password reset requested for ${user.email}. Token issued (redacted from API response).`);
    }
  }

  res.json({
    message: 'If an active account exists for that email address, password reset instructions have been issued.',
  });
});

authRouter.post('/reset-password', authRateLimiter, validateBody(resetPasswordSchema), async (req, res) => {
  const { token, newPassword } = req.body as { token: string; newPassword: string };
  const tokenHash = sha256Hex(token);

  const resetRecord = await prisma.passwordResetToken.findUnique({
    where: { tokenHash },
    include: { user: { select: { id: true, organizationId: true } } },
  });

  if (!resetRecord || resetRecord.usedAt || resetRecord.expiresAt <= new Date()) {
    throw badRequest('Invalid or expired password reset token.');
  }

  const newHash = await hashPassword(newPassword);

  await prisma.$transaction([
    prisma.user.update({
      where: { id: resetRecord.userId },
      data: { passwordHash: newHash },
    }),
    prisma.passwordResetToken.update({
      where: { id: resetRecord.id },
      data: { usedAt: new Date() },
    }),
    prisma.session.updateMany({
      where: { userId: resetRecord.userId, revokedAt: null },
      data: { revokedAt: new Date() },
    }),
  ]);

  await recordSecurityEvent({
    organizationId: resetRecord.user.organizationId,
    userId: resetRecord.userId,
    eventType: 'PASSWORD_RESET_COMPLETED',
    severity: 'INFO',
    req,
  });

  clearAuthCookies(res);
  res.json({ ok: true, message: 'Password updated. Please sign in with your new password.' });
});

authRouter.post('/change-password', requireAuth, validateBody(changePasswordSchema), async (req, res) => {
  const { currentPassword, newPassword } = req.body as {
    currentPassword: string;
    newPassword: string;
  };
  const user = await prisma.user.findUnique({ where: { id: req.auth!.userId } });
  if (!user) throw unauthorized();

  const matches = await verifyPassword(user.passwordHash, currentPassword);
  if (!matches) {
    throw badRequest('Current password is incorrect.');
  }

  const newHash = await hashPassword(newPassword);
  await prisma.$transaction([
    prisma.user.update({
      where: { id: user.id },
      data: { passwordHash: newHash },
    }),
    prisma.session.updateMany({
      where: { userId: user.id, id: { not: req.auth!.sessionId }, revokedAt: null },
      data: { revokedAt: new Date() },
    }),
  ]);

  await recordSecurityEvent({
    organizationId: user.organizationId,
    userId: user.id,
    eventType: 'PASSWORD_CHANGED',
    severity: 'INFO',
    req,
  });

  res.json({ ok: true });
});

authRouter.get('/me', requireAuth, async (req, res) => {
  const user = await prisma.user.findUnique({
    where: { id: req.auth!.userId },
    include: {
      organization: { select: { id: true, name: true, slug: true, timezone: true } },
      employee: {
        select: {
          id: true,
          employeeCode: true,
          employmentType: true,
          employmentStatus: true,
          onboardingStatus: true,
          department: { select: { id: true, name: true, code: true } },
          designation: { select: { id: true, title: true } },
        },
      },
    },
  });
  if (!user) throw unauthorized();

  const settingsRows = await prisma.systemSetting.findMany({
    where: { organizationId: user.organizationId },
  });
  const flags: Record<string, unknown> = {};
  for (const s of settingsRows) {
    flags[s.key] = s.value;
  }

  res.json({
    user: {
      id: user.id,
      email: user.email,
      fullName: user.fullName,
      timezone: user.timezone,
      mfaEnabled: user.mfaEnabled,
      organization: user.organization,
      employee: user.employee,
      roles: req.auth!.roles,
      permissions: Array.from(req.auth!.permissions),
      featureFlags: flags,
    },
  });
});

authRouter.post('/mfa/setup', requireAuth, async (req, res) => {
  const secret = generateBase32Secret(20);
  const encrypted = encryptSecret(secret);
  await prisma.user.update({
    where: { id: req.auth!.userId },
    data: { mfaSecretEncrypted: encrypted },
  });
  const issuer = encodeURIComponent('Cybernaut Minutos');
  const label = encodeURIComponent(req.auth!.email);
  const otpauthUri = `otpauth://totp/${issuer}:${label}?secret=${secret}&issuer=${issuer}`;
  res.json({ secret, otpauthUri });
});

authRouter.post('/mfa/enable', requireAuth, validateBody(verifyMfaSchema), async (req, res) => {
  const { code } = req.body as { code: string };
  const user = await prisma.user.findUnique({ where: { id: req.auth!.userId } });
  if (!user || !user.mfaSecretEncrypted) {
    throw badRequest('Run MFA setup before enabling.');
  }
  const secret = decryptSecret(user.mfaSecretEncrypted);
  if (!verifyTotpCode(secret, code)) {
    throw badRequest('Invalid verification code.');
  }
  await prisma.user.update({
    where: { id: user.id },
    data: { mfaEnabled: true },
  });
  await recordAuditLog({
    organizationId: user.organizationId,
    actorUserId: user.id,
    action: 'MFA_ENABLED',
    targetType: 'User',
    targetId: user.id,
    req,
  });
  res.json({ ok: true, mfaEnabled: true });
});

authRouter.post('/mfa/disable', requireAuth, validateBody(verifyMfaSchema), async (req, res) => {
  const { code } = req.body as { code: string };
  const user = await prisma.user.findUnique({ where: { id: req.auth!.userId } });
  if (!user || !user.mfaEnabled || !user.mfaSecretEncrypted) {
    throw badRequest('MFA is not currently enabled.');
  }
  const secret = decryptSecret(user.mfaSecretEncrypted);
  if (!verifyTotpCode(secret, code)) {
    throw badRequest('Invalid verification code.');
  }
  await prisma.user.update({
    where: { id: user.id },
    data: { mfaEnabled: false, mfaSecretEncrypted: null },
  });
  await recordAuditLog({
    organizationId: user.organizationId,
    actorUserId: user.id,
    action: 'MFA_DISABLED',
    targetType: 'User',
    targetId: user.id,
    req,
  });
  res.json({ ok: true, mfaEnabled: false });
});

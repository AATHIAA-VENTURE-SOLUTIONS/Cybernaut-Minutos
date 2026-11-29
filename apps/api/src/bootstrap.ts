import crypto from 'node:crypto';
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ALL_PERMISSIONS,
  DEFAULT_ROLE_PERMISSIONS,
  ROLE_CODES,
  ROLE_DISPLAY_NAMES,
} from '@cybernaut/shared';
import { env } from './config/env.js';
import { hashPassword } from './utils/crypto.js';
import { prisma } from './utils/prisma.js';

async function ensureSchemaMigrated(): Promise<void> {
  const existing = await prisma.$queryRaw<Array<{ exists: boolean }>>`
    SELECT EXISTS (
      SELECT 1 FROM information_schema.tables
      WHERE table_schema = 'public' AND table_name = 'roles'
    ) AS "exists"
  `;
  if (existing[0]?.exists) return;

  const schemaPath = fs.existsSync(path.resolve(process.cwd(), 'prisma/schema.prisma'))
    ? path.resolve(process.cwd(), 'prisma/schema.prisma')
    : path.resolve(process.cwd(), '../../prisma/schema.prisma');

  console.log('[bootstrap] Applying pending Prisma database migrations...');
  execSync(`npx prisma migrate deploy --schema="${schemaPath}"`, { stdio: 'inherit' });
}

async function ensureRuntimeSecrets(): Promise<void> {
  const keys = [
    'JWT_ACCESS_SECRET',
    'JWT_REFRESH_SECRET',
    'FILE_SIGNING_SECRET',
    'MFA_ENCRYPTION_KEY',
  ] as const;

  const missing = keys.filter((k) => !env[k] || env[k].length < 32);
  if (missing.length === 0) return;

  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "_runtime_keys" (
      "key" TEXT PRIMARY KEY,
      "value" TEXT NOT NULL,
      "created_at" TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  for (const keyName of missing) {
    const generated = crypto.randomBytes(32).toString('hex');
    await prisma.$executeRawUnsafe(
      `INSERT INTO "_runtime_keys" ("key", "value") VALUES ($1, $2) ON CONFLICT ("key") DO NOTHING`,
      keyName,
      generated,
    );
    const rows = await prisma.$queryRawUnsafe<Array<{ value: string }>>(
      `SELECT "value" FROM "_runtime_keys" WHERE "key" = $1 LIMIT 1`,
      keyName,
    );
    const persisted = rows[0]?.value;
    if (!persisted || persisted.length < 32) {
      throw new Error(`Failed to provision runtime key "${keyName}".`);
    }
    env[keyName] = persisted;
  }

  console.warn(
    `[bootstrap] Auto-provisioned persistent runtime key(s) in PostgreSQL for: ${missing.join(', ')}. Configure explicit secret env vars for dedicated key management.`,
  );
}

export async function ensureBootstrapped(): Promise<void> {
  await ensureSchemaMigrated();
  await ensureRuntimeSecrets();

  console.log('[bootstrap] Ensuring RBAC roles and permissions...');

  const permissionMap = new Map<string, string>();
  for (const code of ALL_PERMISSIONS) {
    const moduleName = code.split(':')[0] || 'general';
    const perm = await prisma.permission.upsert({
      where: { code },
      update: { module: moduleName },
      create: {
        code,
        module: moduleName,
        description: `Permission for ${code}`,
      },
    });
    permissionMap.set(code, perm.id);
  }

  const roleMap = new Map<string, string>();
  for (const roleCode of ROLE_CODES) {
    const role = await prisma.role.upsert({
      where: { code: roleCode },
      update: { name: ROLE_DISPLAY_NAMES[roleCode] },
      create: {
        code: roleCode,
        name: ROLE_DISPLAY_NAMES[roleCode],
        description: `${ROLE_DISPLAY_NAMES[roleCode]} system role`,
        isSystem: true,
      },
    });
    roleMap.set(roleCode, role.id);

    const existingCount = await prisma.rolePermission.count({ where: { roleId: role.id } });
    if (existingCount === 0) {
      for (const permCode of DEFAULT_ROLE_PERMISSIONS[roleCode]) {
        const permId = permissionMap.get(permCode);
        if (!permId) continue;
        await prisma.rolePermission.upsert({
          where: { roleId_permissionId: { roleId: role.id, permissionId: permId } },
          update: {},
          create: { roleId: role.id, permissionId: permId },
        });
      }
    }
  }

  const orgName = process.env.BOOTSTRAP_ORG_NAME || process.env.SEED_ORG_NAME || 'Cybernaut Technologies';
  const orgSlug = process.env.BOOTSTRAP_ORG_SLUG || process.env.SEED_ORG_SLUG || 'cybernaut-tech';

  const org = await prisma.organization.upsert({
    where: { slug: orgSlug },
    update: {},
    create: {
      name: orgName,
      slug: orgSlug,
      timezone: 'UTC',
      isActive: true,
    },
  });

  const defaultSettings = [
    {
      key: 'enable_employee_salary_slips',
      value: true,
      description: 'Allow employees to view and download their own salary slips.',
    },
    {
      key: 'enable_intern_learning_resources',
      value: true,
      description: 'Show learning resources module to interns and managers.',
    },
    {
      key: 'require_mfa_for_super_admin',
      value: false,
      description: 'Require TOTP MFA verification for Super Administrator accounts.',
    },
  ];
  for (const s of defaultSettings) {
    await prisma.systemSetting.upsert({
      where: { organizationId_key: { organizationId: org.id, key: s.key } },
      update: {},
      create: {
        organizationId: org.id,
        key: s.key,
        value: s.value,
        description: s.description,
      },
    });
  }

  // Bootstrap initial Super Administrator if configured via environment variables
  const adminEmail = process.env.BOOTSTRAP_ADMIN_EMAIL?.trim().toLowerCase();
  const adminPassword = process.env.BOOTSTRAP_ADMIN_PASSWORD;
  if (adminEmail && adminPassword) {
    if (adminPassword.length < 8) {
      throw new Error('BOOTSTRAP_ADMIN_PASSWORD must be at least 8 characters.');
    }
    const existingAdmin = await prisma.user.findUnique({ where: { email: adminEmail } });
    if (!existingAdmin) {
      const passwordHash = await hashPassword(adminPassword);
      const superAdminRoleId = roleMap.get('SUPER_ADMIN')!;
      const created = await prisma.user.create({
        data: {
          organizationId: org.id,
          email: adminEmail,
          fullName: process.env.BOOTSTRAP_ADMIN_NAME || 'Platform Super Administrator',
          passwordHash,
          status: 'ACTIVE',
          userRoles: { create: [{ roleId: superAdminRoleId }] },
          notificationPreferences: { create: {} },
          employee: {
            create: {
              organizationId: org.id,
              employeeCode: 'CYB-001',
              employmentType: 'FULL_TIME',
              employmentStatus: 'ACTIVE',
              onboardingStatus: 'COMPLETED',
              profile: { create: {} },
            },
          },
        },
      });
      await prisma.auditLog.create({
        data: {
          organizationId: org.id,
          actorUserId: created.id,
          action: 'BOOTSTRAP_SUPER_ADMIN_CREATED',
          targetType: 'User',
          targetId: created.id,
          metadata: { email: adminEmail },
        },
      });
      console.log(`[bootstrap] Created initial Super Administrator account: ${adminEmail}`);
    }
  } else {
    const userCount = await prisma.user.count();
    if (userCount === 0) {
      console.warn(
        '[bootstrap] Warning: 0 users exist. Set BOOTSTRAP_ADMIN_EMAIL and BOOTSTRAP_ADMIN_PASSWORD to create an initial Super Administrator.',
      );
    }
  }

  console.log('[bootstrap] Completed.');
}

const isEntrypoint =
  Boolean(process.argv[1]) &&
  path.resolve(fileURLToPath(import.meta.url)) === path.resolve(process.argv[1]!);
if (isEntrypoint) {
  ensureBootstrapped()
    .catch((err) => {
      console.error('[bootstrap] Failed:', err);
      process.exit(1);
    })
    .finally(async () => {
      await prisma.$disconnect();
    });
}

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import { z } from 'zod';

// Load .env from monorepo root or current directory
const candidatePaths = [
  path.resolve(process.cwd(), '.env'),
  path.resolve(process.cwd(), '../../.env'),
];
for (const p of candidatePaths) {
  if (fs.existsSync(p)) {
    dotenv.config({ path: p });
    break;
  }
}

function deriveSubKey(masterSecret: string, domain: string): string {
  return crypto.createHmac('sha256', masterSecret).update(`cybernaut-minutos:${domain}`).digest('hex');
}

// Allow a single APP_SECRET (>= 32 chars) to derive domain-separated secrets when configuring manually
const rawEnvInput: Record<string, string | undefined> = { ...process.env };
const masterSecret = rawEnvInput.APP_SECRET;
if (masterSecret && masterSecret.length >= 32) {
  rawEnvInput.JWT_ACCESS_SECRET ||= deriveSubKey(masterSecret, 'jwt-access');
  rawEnvInput.JWT_REFRESH_SECRET ||= deriveSubKey(masterSecret, 'jwt-refresh');
  rawEnvInput.FILE_SIGNING_SECRET ||= deriveSubKey(masterSecret, 'file-signing');
  rawEnvInput.MFA_ENCRYPTION_KEY ||= deriveSubKey(masterSecret, 'mfa-encryption');
}

const optionalSecret = z.preprocess(
  (v) => (typeof v === 'string' && v.trim() === '' ? undefined : v),
  z.string().min(32).optional(),
);

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(3369),
  APP_NAME: z.string().default('Cybernaut Minutos'),
  APP_ORIGIN: z.string().default('http://localhost:3369'),
  CORS_ORIGINS: z.string().default('http://localhost:3369,http://localhost:5173'),
  RENDER_EXTERNAL_URL: z.string().optional(),
  DATABASE_URL: z.string().min(1),
  JWT_ACCESS_SECRET: optionalSecret,
  JWT_REFRESH_SECRET: optionalSecret,
  FILE_SIGNING_SECRET: optionalSecret,
  MFA_ENCRYPTION_KEY: optionalSecret,
  COOKIE_SECURE: z.enum(['true', 'false']).optional(),
  ACCESS_TOKEN_TTL_MINUTES: z.coerce.number().int().min(5).max(120).default(15),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().min(1).max(90).default(7),
  STORAGE_DRIVER: z.enum(['local', 's3']).default('local'),
  LOCAL_STORAGE_PATH: z.string().default('./storage'),
  S3_ENDPOINT: z.string().optional(),
  S3_REGION: z.string().optional(),
  S3_BUCKET: z.string().optional(),
  S3_ACCESS_KEY_ID: z.string().optional(),
  S3_SECRET_ACCESS_KEY: z.string().optional(),
});

const parsed = envSchema.safeParse(rawEnvInput);
if (!parsed.success) {
  const fieldErrors = parsed.error.flatten().fieldErrors;
  const badKeys = Object.keys(fieldErrors).join(', ');
  console.error('[config] Invalid environment configuration:', fieldErrors);
  throw new Error(
    `Invalid environment variables (${badKeys || 'unknown'}). Check .env or Render Environment settings.`,
  );
}

const raw = parsed.data;
const isProduction = raw.NODE_ENV === 'production';

const corsSet = new Set(
  raw.CORS_ORIGINS.split(',')
    .map((o) => o.trim())
    .filter(Boolean),
);
if (raw.APP_ORIGIN) corsSet.add(raw.APP_ORIGIN.trim());
if (raw.RENDER_EXTERNAL_URL) corsSet.add(raw.RENDER_EXTERNAL_URL.trim());

export const env = {
  ...raw,
  JWT_ACCESS_SECRET: raw.JWT_ACCESS_SECRET || '',
  JWT_REFRESH_SECRET: raw.JWT_REFRESH_SECRET || '',
  FILE_SIGNING_SECRET: raw.FILE_SIGNING_SECRET || '',
  MFA_ENCRYPTION_KEY: raw.MFA_ENCRYPTION_KEY || '',
  isProduction,
  COOKIE_SECURE: raw.COOKIE_SECURE ? raw.COOKIE_SECURE === 'true' : isProduction,
  corsOrigins: Array.from(corsSet),
  resolvedStoragePath: path.isAbsolute(raw.LOCAL_STORAGE_PATH)
    ? raw.LOCAL_STORAGE_PATH
    : path.resolve(
        fs.existsSync(path.resolve(process.cwd(), 'prisma/schema.prisma'))
          ? process.cwd()
          : path.resolve(process.cwd(), '../..'),
        raw.LOCAL_STORAGE_PATH,
      ),
};

export function assertSecretReady(value: string, name: string): string {
  if (!value || value.length < 32) {
    throw new Error(`Cryptographic secret "${name}" is not initialized.`);
  }
  return value;
}

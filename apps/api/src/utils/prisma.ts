import { PrismaClient } from '@prisma/client';
import { env } from '../config/env.js';

declare global {
  var __cybernautPrisma: PrismaClient | undefined;
}

export const prisma =
  globalThis.__cybernautPrisma ??
  new PrismaClient({
    log: env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
  });

if (env.NODE_ENV !== 'production') {
  globalThis.__cybernautPrisma = prisma;
}

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { assertSecretReady, env } from '../config/env.js';
import { forbidden } from '../utils/errors.js';

export interface StoredFileMeta {
  storageKey: string;
  sizeBytes: number;
  mimeType: string;
  originalFilename: string;
}

export interface StorageProvider {
  putObject(folder: string, originalFilename: string, mimeType: string, data: Buffer): Promise<StoredFileMeta>;
  readObject(storageKey: string): Promise<Buffer>;
  deleteObject(storageKey: string): Promise<void>;
}

function sanitizeFilename(name: string): string {
  const base = path.basename(name).replace(/[^a-zA-Z0-9._-]/g, '_');
  return base.slice(0, 120) || 'file.bin';
}

class LocalPrivateStorageProvider implements StorageProvider {
  private readonly root: string;

  constructor(root: string) {
    this.root = path.resolve(root);
    fs.mkdirSync(this.root, { recursive: true });
  }

  private resolveSafe(storageKey: string): string {
    const normalized = storageKey.replace(/^\/+/, '');
    const target = path.resolve(this.root, normalized);
    if (!target.startsWith(this.root + path.sep) && target !== this.root) {
      throw forbidden('Invalid storage path.');
    }
    return target;
  }

  async putObject(
    folder: string,
    originalFilename: string,
    mimeType: string,
    data: Buffer,
  ): Promise<StoredFileMeta> {
    const safeName = sanitizeFilename(originalFilename);
    const uniqueKey = `${folder.replace(/^\/+|\/+$/g, '')}/${crypto.randomUUID()}-${safeName}`;
    const absPath = this.resolveSafe(uniqueKey);
    await fs.promises.mkdir(path.dirname(absPath), { recursive: true });
    await fs.promises.writeFile(absPath, data);
    return {
      storageKey: uniqueKey,
      sizeBytes: data.length,
      mimeType,
      originalFilename: safeName,
    };
  }

  async readObject(storageKey: string): Promise<Buffer> {
    const absPath = this.resolveSafe(storageKey);
    return fs.promises.readFile(absPath);
  }

  async deleteObject(storageKey: string): Promise<void> {
    const absPath = this.resolveSafe(storageKey);
    if (fs.existsSync(absPath)) {
      await fs.promises.unlink(absPath);
    }
  }
}

// S3-compatible provider stub for configured production environments.
class S3ConfiguredStorageProvider implements StorageProvider {
  async putObject(): Promise<StoredFileMeta> {
    throw new Error(
      'S3 storage driver selected, ensure S3 credentials and AWS SDK client are configured for production.',
    );
  }
  async readObject(): Promise<Buffer> {
    throw new Error('S3 storage driver selected.');
  }
  async deleteObject(): Promise<void> {
    throw new Error('S3 storage driver selected.');
  }
}

export const storageProvider: StorageProvider =
  env.STORAGE_DRIVER === 's3'
    ? new S3ConfiguredStorageProvider()
    : new LocalPrivateStorageProvider(env.resolvedStoragePath);

export interface SignedDownloadPayload {
  storageKey: string;
  filename: string;
  mimeType: string;
  userId: string;
  resourceType: 'SALARY_SLIP' | 'EMPLOYEE_DOCUMENT' | 'TASK_ATTACHMENT';
  resourceId: string;
}

export function createShortLivedDownloadToken(
  payload: SignedDownloadPayload,
  expiresInSeconds = 90,
): string {
  return jwt.sign(payload, assertSecretReady(env.FILE_SIGNING_SECRET, 'FILE_SIGNING_SECRET'), {
    expiresIn: expiresInSeconds,
    issuer: 'cybernaut-minutos-files',
  });
}

export function verifyShortLivedDownloadToken(token: string): SignedDownloadPayload {
  return jwt.verify(token, assertSecretReady(env.FILE_SIGNING_SECRET, 'FILE_SIGNING_SECRET'), {
    issuer: 'cybernaut-minutos-files',
  }) as SignedDownloadPayload;
}

import { Router } from 'express';
import { requireAuth } from '../../middleware/auth.js';
import { sensitiveRateLimiter } from '../../middleware/rateLimit.js';
import { storageProvider, verifyShortLivedDownloadToken } from '../../services/storage.js';
import { forbidden, notFound, unauthorized } from '../../utils/errors.js';

export const filesRouter = Router();

filesRouter.get('/download', requireAuth, sensitiveRateLimiter, async (req, res) => {
  const token = typeof req.query.token === 'string' ? req.query.token : '';
  if (!token) throw unauthorized('Download token is required.');

  let payload;
  try {
    payload = verifyShortLivedDownloadToken(token);
  } catch {
    throw unauthorized('Download link has expired or is invalid.');
  }

  if (payload.userId !== req.auth!.userId) {
    throw forbidden('Download link is not bound to the current authenticated user.');
  }

  let data: Buffer;
  try {
    data = await storageProvider.readObject(payload.storageKey);
  } catch {
    throw notFound('Requested file is unavailable in storage.');
  }

  res.setHeader('Content-Type', payload.mimeType);
  res.setHeader('Content-Disposition', `attachment; filename="${payload.filename.replace(/"/g, '')}"`);
  res.setHeader('Cache-Control', 'private, no-store, max-age=0');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.send(data);
});

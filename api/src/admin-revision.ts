import { randomUUID } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';

let revision = randomUUID();

export function getAdminRevision() {
  return revision;
}

export function trackAdminChanges(request: Request, response: Response, next: NextFunction) {
  const tracked = /^\/api\/(admin(?:\/|$)|consultations(?:\/|$)|auth\/register$)/.test(request.path);
  const importPreview = request.path === '/api/admin/import/preview';
  if (tracked && !importPreview && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(request.method)) {
    response.once('finish', () => {
      if (response.statusCode >= 200 && response.statusCode < 300) revision = randomUUID();
    });
  }
  next();
}

// Contexte par requête (AsyncLocalStorage) : IP réelle du client, lue par le client Supabase
// Auth pour transmettre `sb-forwarded-for` (limites de Supabase appliquées par utilisateur
// et non à l'IP unique du serveur).
import { AsyncLocalStorage } from 'async_hooks';
import type { Request, Response, NextFunction } from 'express';

interface RequestContext { ip?: string }

const storage = new AsyncLocalStorage<RequestContext>();

export function requestContextMiddleware(req: Request, _res: Response, next: NextFunction): void {
  storage.run({ ip: req.ip }, next);
}

export function getRequestIp(): string | undefined {
  const ip = storage.getStore()?.ip;
  // IPv4 encapsulée en IPv6 (« ::ffff:1.2.3.4 ») → IPv4
  return ip?.startsWith('::ffff:') ? ip.slice(7) : ip;
}

// Singleton Prisma client — shared across all repositories
import { PrismaClient } from '@prisma/client';
import { logger } from '../common/utils/logger';
import { notifyStatsChanged } from '../common/realtime/stats-events';
import { normalizeBigIntPrices } from '../common/utils/bigint-prices';

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

export const prisma: PrismaClient =
  globalForPrisma.prisma ??
  new PrismaClient({
    // Explicit runtime URL — forces use of DATABASE_URL (pooler + pgbouncer=true)
    // instead of falling back to whatever schema.prisma resolves at compile time.
    // DIRECT_URL in schema.prisma is used only by `prisma migrate` CLI, not here.
    datasources: { db: { url: process.env['DATABASE_URL'] } },
    log:
      process.env.NODE_ENV === 'development'
        ? [{ emit: 'event', level: 'query' }, { emit: 'event', level: 'error' }]
        : [{ emit: 'event', level: 'error' }],
  });

// Persist singleton across module reloads (dev hot-reload + serverless warm starts)
globalForPrisma.prisma = prisma;

// ── Signal temps réel des statistiques ───────────────────────────────────────
// Après une écriture réussie sur une table qui alimente les tableaux de bord, on
// prévient l'admin et les professionnels concernés (voir common/realtime/stats-events).
// Les vues/clics (property_events) sont volontairement exclus : trop fréquents, ils
// sont pris en compte au prochain rafraîchissement (focus, intervalle).
const STATS_MODELS: Record<string, string> = {
  User: 'users',
  ProfessionalProfile: 'users',
  Property: 'properties',
  Booking: 'bookings',
  Transaction: 'transactions',
  Review: 'reviews',
  Dispute: 'disputes',
  Subscription: 'subscriptions',
  Payout: 'transactions',
  WithdrawalRequest: 'transactions',
};
const WRITE_ACTIONS = new Set([
  'create', 'createMany', 'update', 'updateMany', 'upsert', 'delete', 'deleteMany',
]);

if (!(globalForPrisma as any).__statsMiddleware) {
  (globalForPrisma as any).__statsMiddleware = true;
  prisma.$use(async (params, next) => {
    const result = await next(params);
    const scope = params.model ? STATS_MODELS[params.model] : undefined;
    if (scope && WRITE_ACTIONS.has(params.action)) {
      void (async () => {
        const users = new Set<string>();
        const row = result && typeof result === 'object' && !('count' in result) ? (result as Record<string, unknown>) : null;
        if (row) {
          for (const k of ['ownerId', 'userId', 'clientId', 'professionalId']) {
            if (typeof row[k] === 'string') users.add(row[k] as string);
          }
          if (params.model === 'User' && typeof row['id'] === 'string') users.add(row['id'] as string);
          if (typeof row['propertyId'] === 'string') {
            const p = await prisma.property.findUnique({
              where: { id: row['propertyId'] as string },
              select: { ownerId: true },
            });
            if (p?.ownerId) users.add(p.ownerId);
          }
        }
        notifyStatsChanged(scope, [...users]);
      })().catch(() => { /* le temps réel ne doit jamais faire échouer une écriture */ });
    }
    return result;
  });
}

// ── Prix BigInt → number ─────────────────────────────────────────────────────
// Les colonnes de prix des annonces sont en BIGINT (un prix de vente peut dépasser
// la limite int32 de 2,1 milliards). Prisma les renvoie en `bigint`, que JSON ne sait
// pas sérialiser et qu'on ne peut pas mélanger avec des `number` dans les calculs.
// Les montants FCFA restent très en dessous de Number.MAX_SAFE_INTEGER (9e15) : on
// les convertit donc en `number` à la lecture, y compris dans les relations incluses.
if (!(globalForPrisma as any).__bigintPriceMiddleware) {
  (globalForPrisma as any).__bigintPriceMiddleware = true;
  prisma.$use(async (params, next) => normalizeBigIntPrices(await next(params)));
}

// $on('error') is only available when 'error' is listed in log config
(prisma as any).$on('error', (e: any) => {
  logger.error('Prisma error', { message: e.message, target: e.target });
});

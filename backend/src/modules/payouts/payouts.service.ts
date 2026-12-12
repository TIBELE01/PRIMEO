// Service de reversements aux professionnels.
//
// Un reversement crédite le portefeuille du professionnel pour une réservation
// confirmée payée en ligne (full_online ou ten_percent_online), du montant NET
// après déduction des frais de transaction lorsqu'ils sont à la charge du professionnel.
// Les frais retenus sont ceux figés sur la transaction de paiement au moment de sa
// validation (frais réels Genius Pay, ou grille selon le moyen de paiement utilisé —
// voir module transaction-fees). Pour un paiement antérieur à ce mécanisme (sans
// instantané), l'ancien taux global platform_config['genius_pay_fee_percent'] s'applique
// (défaut 0 %). Les frais ne sont jamais déduits deux fois : un seul reversement par
// réservation (contrainte d'unicité), et le montant payé par le client est inchangé. Chaque opération est tracée
// dans la table `payouts` (une ligne par réservation → idempotence) et reflétée
// par une transaction `payout_to_professional` dans le journal financier.
import { Prisma } from '@prisma/client';
import { prisma } from '../../database/prisma.service';
import { logger } from '../../common/utils/logger';
import { walletService } from '../wallets/wallets.service';

const FEE_CONFIG_KEY = 'genius_pay_fee_percent';
const BATCH_LIMIT = 500;

/** Lit le taux de frais Genius Pay (%) depuis platform_config. Défaut sûr : 0. */
async function getGeniusPayFeePercent(): Promise<number> {
  const row = await prisma.platformConfig.findUnique({ where: { key: FEE_CONFIG_KEY } });
  const raw = row?.value as unknown;
  const n = typeof raw === 'number' ? raw : typeof raw === 'string' ? parseFloat(raw) : 0;
  return Number.isFinite(n) && n >= 0 && n < 100 ? n : 0;
}

type FeeTx = {
  processingFeeAt: Date | null;
  processingFee: number | null;
  processingFeePercent: Prisma.Decimal | null;
  processingFeeFixed: number | null;
  processingMethod: string | null;
  processingFeeSource: string | null;
  feeBearer: 'primeo' | 'professional' | null;
};

/**
 * Frais à déduire du reversement d'une réservation.
 * Instantané présent → frais figés (0 si Primeo les prend en charge pour cette catégorie).
 * Sinon → ancien taux global (paiements antérieurs au mécanisme).
 */
export function payoutFeeFor(gross: number, txs: FeeTx[], legacyPercent: number): {
  fee: number; percent: number; fixed: number; method: string | null; source: string;
} {
  const snap = txs.filter((t) => t.processingFeeAt !== null);
  if (snap.length > 0) {
    const proTxs = snap.filter((t) => t.feeBearer === 'professional');
    const fee = Math.min(gross, proTxs.reduce((sum, t) => sum + (t.processingFee ?? 0), 0));
    const first = snap[0]!;
    return {
      fee,
      percent: first.processingFeePercent === null ? 0 : Number(first.processingFeePercent),
      fixed: first.processingFeeFixed ?? 0,
      method: first.processingMethod,
      source: proTxs.length === 0 ? 'primeo' : (first.processingFeeSource ?? 'grille'),
    };
  }
  return { fee: Math.round((gross * legacyPercent) / 100), percent: legacyPercent, fixed: 0, method: null, source: 'legacy' };
}

const FEE_TX_SELECT = {
  processingFeeAt: true, processingFee: true, processingFeePercent: true, processingFeeFixed: true,
  processingMethod: true, processingFeeSource: true, feeBearer: true,
} as const;

function isUniqueViolation(err: unknown): boolean {
  return err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002';
}

export const payoutsService = {
  /**
   * Reverse à chaque professionnel le net des réservations éligibles non encore
   * réglées. Idempotent : la contrainte d'unicité sur payouts.bookingId empêche
   * tout double crédit, même en cas d'exécutions concurrentes.
   */
  async runDailyPayouts(): Promise<{ processed: number; totalNet: number; errors: number }> {
    const feePercent = await getGeniusPayFeePercent();

    const bookings = await prisma.booking.findMany({
      where: {
        status: { in: ['confirmed', 'completed'] },
        paymentOption: { in: ['full_online', 'ten_percent_online'] },
        onlinePaidAmount: { gt: 0 },
        payout: { is: null }, // pas encore reversé
        // le paiement en ligne a réussi et n'a pas été remboursé
        transactions: {
          some: { type: 'client_payment', status: 'success' },
          none: { type: 'refund', status: 'success' },
        },
      },
      select: {
        id: true,
        onlinePaidAmount: true,
        property: { select: { ownerId: true, title: true } },
        transactions: {
          where: { type: 'client_payment', status: 'success', geniusPayTransactionId: { not: null } },
          select: FEE_TX_SELECT,
        },
      },
      take: BATCH_LIMIT,
    });

    let processed = 0;
    let totalNet = 0;
    let errors = 0;

    for (const b of bookings) {
      const ownerId = b.property.ownerId;
      const gross = b.onlinePaidAmount;
      const applied = payoutFeeFor(gross, (b.transactions ?? []) as FeeTx[], feePercent);
      const fee = applied.fee;
      const net = gross - fee;
      if (net <= 0) continue;

      try {
        await prisma.$transaction(async (tx) => {
          // 1) Trace du reversement (bookingId unique → garde-fou anti-doublon)
          await tx.payout.create({
            data: {
              bookingId: b.id,
              professionalId: ownerId,
              grossAmount: gross,
              feeAmount: fee,
              netAmount: net,
              feePercent: new Prisma.Decimal(applied.percent),
              feeFixed: applied.fixed,
              feeMethod: applied.method,
              feeSource: applied.source,
              status: 'completed',
              notes: `Reversement auto — en ligne ${gross} FCFA, frais de transaction ${fee} FCFA (${applied.source}), net ${net} FCFA`,
            },
          });

          // 2) Écriture au journal financier (cohérence avec les autres flux)
          await tx.transaction.create({
            data: {
              userId: ownerId,
              type: 'payout_to_professional',
              amount: net,
              fee,
              netAmount: net,
              status: 'success',
              bookingId: b.id,
              completedAt: new Date(),
              notes: `Reversement réservation ${b.id}`,
            },
          });

          // 3) Crédit atomique du portefeuille du professionnel
          await walletService.credit(ownerId, net, tx);
        });

        processed += 1;
        totalNet += net;
      } catch (err) {
        // Doublon (course entre deux exécutions) → déjà reversé, on ignore.
        if (isUniqueViolation(err)) continue;
        errors += 1;
        logger.warn(`Reversement échoué pour la réservation ${b.id}`, err);
      }
    }

    if (processed > 0 || errors > 0) {
      logger.info(`Reversements pros : ${processed} traités (${totalNet} FCFA), ${errors} échec(s)`);
    }
    return { processed, totalNet, errors };
  },

  /** Historique paginé des reversements d'un professionnel (pour le dashboard). */
  async listForProfessional(professionalId: string, page = 1, limit = 20) {
    const where = { professionalId };
    const [data, total] = await Promise.all([
      prisma.payout.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
        include: {
          booking: {
            select: {
              id: true,
              startDate: true,
              endDate: true,
              property: { select: { title: true } },
            },
          },
        },
      }),
      prisma.payout.count({ where }),
    ]);
    return { data, total, page, limit, pages: Math.ceil(total / limit) };
  },

  /** Synthèse : total déjà reversé + montant en attente de reversement. */
  async getSummary(professionalId: string) {
    const agg = await prisma.payout.aggregate({
      where: { professionalId, status: 'completed' },
      _sum: { netAmount: true },
      _count: true,
    });

    // Montant en attente : réservations éligibles pas encore reversées.
    const pending = await prisma.booking.findMany({
      where: {
        status: { in: ['confirmed', 'completed'] },
        paymentOption: { in: ['full_online', 'ten_percent_online'] },
        onlinePaidAmount: { gt: 0 },
        payout: { is: null },
        property: { ownerId: professionalId },
        transactions: {
          some: { type: 'client_payment', status: 'success' },
          none: { type: 'refund', status: 'success' },
        },
      },
      select: {
        onlinePaidAmount: true,
        transactions: {
          where: { type: 'client_payment', status: 'success', geniusPayTransactionId: { not: null } },
          select: FEE_TX_SELECT,
        },
      },
    });
    const feePercent = await getGeniusPayFeePercent();
    const pendingNet = pending.reduce((s, b) => {
      const { fee } = payoutFeeFor(b.onlinePaidAmount, (b.transactions ?? []) as FeeTx[], feePercent);
      return s + (b.onlinePaidAmount - fee);
    }, 0);

    return {
      totalPaidOut: agg._sum.netAmount ?? 0,
      payoutsCount: agg._count,
      pendingNet,
      pendingCount: pending.length,
      feePercent,
    };
  },
};

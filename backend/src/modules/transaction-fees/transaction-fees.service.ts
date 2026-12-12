// Service des frais de transaction : grille par moyen de paiement, payeur par catégorie,
// instantané figé par transaction, historique des modifications, vues pro et admin.
import { Prisma, type FeeBearer, type Transaction } from '@prisma/client';
import { prisma } from '../../database/prisma.service';
import { HttpError } from '../../common/handlers/http-error.handler';
import { logger } from '../../common/utils/logger';
import {
  buildFeeSnapshot, computeFee, resolveCategory,
  type FeeCategoryLike, type FeeRateLike, type FeeSnapshot, type GeniusPayFeeInfo,
} from './fee-calculator';

// Journal d'audit général (non bloquant), en plus de l'historique dédié transaction_fee_changes.
async function createAudit(params: {
  adminId: string; action: string; targetType: string; targetId: string; description: string;
  metadata?: { old?: Record<string, unknown>; new?: Record<string, unknown> };
}): Promise<void> {
  try {
    await prisma.auditLog.create({
      data: {
        userId: params.adminId, action: params.action, targetType: params.targetType, targetId: params.targetId,
        description: params.description, ...(params.metadata ? { metadata: params.metadata as never } : {}),
      },
    });
  } catch (err) {
    logger.warn('Audit log non créé (erreur non bloquante)', err);
  }
}

const CACHE_TTL_MS = 60_000;
let cache: { at: number; rates: FeeRateLike[]; categories: FeeCategoryLike[] } | null = null;

export function invalidateFeeCache(): void {
  cache = null;
}

async function loadConfig(): Promise<{ rates: FeeRateLike[]; categories: FeeCategoryLike[] }> {
  if (cache && Date.now() - cache.at < CACHE_TTL_MS) return cache;
  const [rates, categories] = await Promise.all([
    prisma.transactionFeeRate.findMany({ orderBy: { sortOrder: 'asc' } }),
    prisma.transactionFeeCategory.findMany({ orderBy: { sortOrder: 'asc' } }),
  ]);
  cache = {
    at: Date.now(),
    rates: rates.map((r) => ({
      code: r.code, label: r.label, percent: Number(r.percent), fixedFee: r.fixedFee,
      matchKeys: r.matchKeys, isActive: r.isActive, isDefault: r.isDefault,
    })),
    categories: categories.map((c) => ({ code: c.code, bearer: c.bearer as FeeCategoryLike['bearer'] })),
  };
  return cache;
}

function serializeRate(r: {
  id: string; code: string; label: string; provider: string; methodType: string; percent: Prisma.Decimal;
  fixedFee: number; matchKeys: string[]; isActive: boolean; isDefault: boolean; verified: boolean;
  sortOrder: number; updatedAt: Date;
}) {
  return { ...r, percent: Number(r.percent) };
}

function rateSnapshot(r: { label: string; provider: string; methodType: string; percent: Prisma.Decimal | number; fixedFee: number; matchKeys: string[]; isActive: boolean; isDefault: boolean; verified: boolean }) {
  return {
    label: r.label, provider: r.provider, methodType: r.methodType, percent: Number(r.percent),
    fixedFee: r.fixedFee, matchKeys: r.matchKeys, isActive: r.isActive, isDefault: r.isDefault, verified: r.verified,
  };
}

async function adminName(adminId: string): Promise<string | null> {
  const u = await prisma.user.findUnique({ where: { id: adminId }, select: { firstName: true, lastName: true, email: true } });
  if (!u) return null;
  const name = `${u.firstName ?? ''} ${u.lastName ?? ''}`.trim();
  return name || u.email;
}

export interface RateInput {
  code?: string;
  label?: string;
  provider?: string;
  methodType?: string;
  percent?: number;
  fixedFee?: number;
  matchKeys?: string[];
  isActive?: boolean;
  isDefault?: boolean;
  verified?: boolean;
  sortOrder?: number;
  reason: string;
}

export const transactionFeesService = {
  /**
   * Calcule l'instantané des frais d'un paiement qui vient d'être validé.
   * Ne lève jamais : en cas d'erreur, renvoie null (le paiement est traité sans instantané,
   * et le reversement retombe sur l'ancien taux global).
   */
  async snapshotForPayment(tx: Pick<Transaction, 'type' | 'notes' | 'bookingId'>, paidAmount: number, info?: GeniusPayFeeInfo): Promise<FeeSnapshot | null> {
    try {
      const { rates, categories } = await loadConfig();
      let propertyType: string | null = null;
      if (tx.type === 'client_payment' && tx.bookingId) {
        const b = await prisma.booking.findUnique({ where: { id: tx.bookingId }, select: { property: { select: { propertyType: true } } } });
        propertyType = b?.property?.propertyType ?? null;
      }
      const category = resolveCategory({ type: tx.type, notes: tx.notes, propertyType });
      const snap = buildFeeSnapshot({ amount: paidAmount, category, categories, rates, info });
      if (snap.processingFeeSource === 'inconnu') {
        logger.warn(`Frais de transaction : moyen de paiement non reconnu (${snap.processingRawMethod ?? 'non communiqué'}) — frais à vérifier`);
      }
      return snap;
    } catch (err) {
      logger.warn('Frais de transaction : calcul de l’instantané impossible', err);
      return null;
    }
  },

  /** Données Prisma à fusionner dans la mise à jour qui valide la transaction. */
  toTransactionData(snap: FeeSnapshot | null): Prisma.TransactionUpdateManyMutationInput {
    if (!snap) return {};
    return {
      feeCategory: snap.feeCategory,
      feeBearer: snap.feeBearer as FeeBearer,
      processingMethod: snap.processingMethod,
      processingRawMethod: snap.processingRawMethod,
      processingFeePercent: snap.processingFeePercent === null ? null : new Prisma.Decimal(snap.processingFeePercent),
      processingFeeFixed: snap.processingFeeFixed,
      processingFee: snap.processingFee,
      processingNet: snap.processingNet,
      processingFeeSource: snap.processingFeeSource,
      processingFeeAt: new Date(),
    };
  },

  // ── Vue publique (pro) ─────────────────────────────────────────────────────

  async publicGrid() {
    const [rates, categories] = await Promise.all([
      prisma.transactionFeeRate.findMany({ where: { isActive: true }, orderBy: { sortOrder: 'asc' } }),
      prisma.transactionFeeCategory.findMany({ orderBy: { sortOrder: 'asc' } }),
    ]);
    return {
      rates: rates.map((r) => ({
        code: r.code, label: r.label, provider: r.provider, methodType: r.methodType,
        percent: Number(r.percent), fixedFee: r.fixedFee, verified: r.verified,
      })),
      categories: categories.map((c) => ({ code: c.code, label: c.label, scope: c.scope, bearer: c.bearer })),
    };
  },

  /** Historique des paiements d'un professionnel et des frais associés (ses données uniquement). */
  async proHistory(professionalId: string, page = 1, limit = 20) {
    const where: Prisma.TransactionWhereInput = {
      OR: [
        // Réservations encaissées pour ses annonces (paiement en ligne)
        { type: 'client_payment', geniusPayTransactionId: { not: null }, booking: { property: { ownerId: professionalId } } },
        // Ses propres achats de services Primeo
        { userId: professionalId, type: { in: ['subscription_payment', 'boost_purchase', 'market_report_purchase'] }, geniusPayTransactionId: { not: null } },
      ],
    };
    const [rows, total] = await Promise.all([
      prisma.transaction.findMany({
        where,
        orderBy: { initiatedAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
        select: {
          id: true, type: true, amount: true, status: true, initiatedAt: true, completedAt: true,
          geniusPayTransactionId: true, notes: true, feeCategory: true, feeBearer: true,
          processingMethod: true, processingRawMethod: true, processingFeePercent: true, processingFeeFixed: true,
          processingFee: true, processingNet: true, processingFeeSource: true,
          booking: { select: { id: true, property: { select: { title: true, propertyType: true } } } },
        },
      }),
      prisma.transaction.count({ where }),
    ]);
    const { rates } = await loadConfig();
    const labelOf = (code: string | null) => (code ? rates.find((r) => r.code === code)?.label ?? code : null);

    const data = rows.map((t) => {
      const category = t.feeCategory ?? resolveCategory({ type: t.type, notes: t.notes, propertyType: t.booking?.property?.propertyType });
      const isBooking = t.type === 'client_payment';
      const bearer = t.feeBearer ?? (isBooking ? 'professional' : 'primeo');
      const fee = t.processingFee;
      // Montant net pour le professionnel : réservation → brut − frais ; achat Primeo →
      // le pro paie le prix affiché, les frais sont absorbés par Primeo.
      const netForPro = isBooking
        ? (fee === null ? null : bearer === 'professional' ? t.amount - fee : t.amount)
        : null;
      return {
        id: t.id,
        reference: t.geniusPayTransactionId ?? t.id,
        date: t.completedAt ?? t.initiatedAt,
        kind: isBooking ? 'booking' : 'primeo_service',
        category,
        label: isBooking ? (t.booking?.property?.title ?? 'Réservation') : category,
        grossAmount: t.amount,
        method: labelOf(t.processingMethod) ?? t.processingRawMethod,
        feePercent: t.processingFeePercent === null ? null : Number(t.processingFeePercent),
        feeFixed: t.processingFeeFixed,
        totalFee: fee,
        feeSource: t.processingFeeSource,
        bearer,
        netAmount: netForPro,
        status: t.status,
      };
    });
    return { data, total, page, limit, pages: Math.ceil(total / limit) };
  },

  /** Cartes de synthèse pour le professionnel. */
  async proSummary(professionalId: string) {
    const bookingWhere: Prisma.TransactionWhereInput = {
      type: 'client_payment', status: 'success', geniusPayTransactionId: { not: null },
      booking: { property: { ownerId: professionalId } },
    };
    const [bookingAgg, bookingProFees, primeoAgg] = await Promise.all([
      prisma.transaction.aggregate({ where: bookingWhere, _sum: { amount: true }, _count: true }),
      prisma.transaction.aggregate({ where: { ...bookingWhere, feeBearer: 'professional' }, _sum: { processingFee: true } }),
      prisma.transaction.aggregate({
        where: { userId: professionalId, status: 'success', feeBearer: 'primeo', type: { in: ['subscription_payment', 'boost_purchase', 'market_report_purchase'] } },
        _sum: { processingFee: true, amount: true }, _count: true,
      }),
    ]);
    const gross = bookingAgg._sum.amount ?? 0;
    const fees = bookingProFees._sum.processingFee ?? 0;
    return {
      bookingsCount: bookingAgg._count,
      grossTotal: gross,
      feesTotal: fees,
      netTotal: gross - fees,
      primeoPurchasesCount: primeoAgg._count,
      primeoAbsorbedFees: primeoAgg._sum.processingFee ?? 0,
    };
  },

  // ── Administration ─────────────────────────────────────────────────────────

  async adminOverview() {
    const [rates, categories, byBearer, unknownCount] = await Promise.all([
      prisma.transactionFeeRate.findMany({ orderBy: { sortOrder: 'asc' } }),
      prisma.transactionFeeCategory.findMany({ orderBy: { sortOrder: 'asc' } }),
      prisma.transaction.groupBy({
        by: ['feeBearer'],
        where: { status: { in: ['success', 'refunded'] }, processingFeeAt: { not: null } },
        _sum: { processingFee: true, amount: true },
        _count: true,
      }),
      prisma.transaction.count({ where: { processingFeeSource: 'inconnu' } }),
    ]);
    const pick = (b: 'primeo' | 'professional') => {
      const row = byBearer.find((r) => r.feeBearer === b);
      return { count: row?._count ?? 0, amount: row?._sum.amount ?? 0, fees: row?._sum.processingFee ?? 0 };
    };
    return {
      rates: rates.map(serializeRate),
      categories,
      stats: { primeo: pick('primeo'), professional: pick('professional'), unknownMethodCount: unknownCount },
    };
  },

  async adminTransactions(page = 1, limit = 30) {
    const where: Prisma.TransactionWhereInput = { processingFeeAt: { not: null } };
    const [rows, total] = await Promise.all([
      prisma.transaction.findMany({
        where, orderBy: { processingFeeAt: 'desc' }, skip: (page - 1) * limit, take: limit,
        select: {
          id: true, type: true, amount: true, status: true, geniusPayTransactionId: true, processingFeeAt: true,
          feeCategory: true, feeBearer: true, processingMethod: true, processingRawMethod: true,
          processingFeePercent: true, processingFeeFixed: true, processingFee: true, processingNet: true, processingFeeSource: true,
        },
      }),
      prisma.transaction.count({ where }),
    ]);
    return {
      data: rows.map((r) => ({ ...r, processingFeePercent: r.processingFeePercent === null ? null : Number(r.processingFeePercent) })),
      total, page, limit, pages: Math.ceil(total / limit),
    };
  },

  async history(page = 1, limit = 30) {
    const [data, total] = await Promise.all([
      prisma.transactionFeeChange.findMany({ orderBy: { createdAt: 'desc' }, skip: (page - 1) * limit, take: limit }),
      prisma.transactionFeeChange.count(),
    ]);
    return { data, total, page, limit, pages: Math.ceil(total / limit) };
  },

  async createRate(input: RateInput, adminId: string) {
    const code = String(input.code ?? '').trim().toLowerCase();
    if (!/^[a-z0-9_]{2,40}$/.test(code)) throw new HttpError(400, 'Code invalide (lettres minuscules, chiffres et _)');
    if (await prisma.transactionFeeRate.findUnique({ where: { code } })) throw new HttpError(409, 'Ce code existe déjà');
    const data = {
      code,
      label: input.label!.trim(),
      provider: input.provider!.trim(),
      methodType: input.methodType ?? 'mobile_money',
      percent: new Prisma.Decimal(input.percent ?? 0),
      fixedFee: input.fixedFee ?? 0,
      matchKeys: (input.matchKeys ?? []).map((k) => k.trim().toLowerCase()).filter(Boolean),
      isActive: input.isActive ?? true,
      isDefault: input.isDefault ?? false,
      verified: input.verified ?? false,
      sortOrder: input.sortOrder ?? 100,
      updatedBy: adminId,
    };
    const name = await adminName(adminId);
    const created = await prisma.$transaction(async (p) => {
      if (data.isDefault) await p.transactionFeeRate.updateMany({ where: { isDefault: true }, data: { isDefault: false } });
      const r = await p.transactionFeeRate.create({ data });
      await p.transactionFeeChange.create({
        data: {
          entityType: 'rate', entityCode: code, entityLabel: data.label, action: 'create',
          oldValue: Prisma.JsonNull, newValue: rateSnapshot(r) as never, reason: input.reason, adminId, adminName: name,
        },
      });
      return r;
    });
    invalidateFeeCache();
    await createAudit({
      adminId, action: 'admin.transaction_fee.rate.create', targetType: 'transaction_fee_rate', targetId: created.id,
      description: `Tarif de frais créé : ${data.label} — ${input.reason}`, metadata: { new: rateSnapshot(created) },
    });
    return serializeRate(created);
  },

  async updateRate(id: string, input: RateInput, adminId: string) {
    const before = await prisma.transactionFeeRate.findUnique({ where: { id } });
    if (!before) throw new HttpError(404, 'Tarif introuvable');
    const data: Prisma.TransactionFeeRateUpdateInput = { updatedBy: adminId };
    if (input.label !== undefined) data.label = input.label.trim();
    if (input.provider !== undefined) data.provider = input.provider.trim();
    if (input.methodType !== undefined) data.methodType = input.methodType;
    if (input.percent !== undefined) data.percent = new Prisma.Decimal(input.percent);
    if (input.fixedFee !== undefined) data.fixedFee = input.fixedFee;
    if (input.matchKeys !== undefined) data.matchKeys = input.matchKeys.map((k) => k.trim().toLowerCase()).filter(Boolean);
    if (input.isActive !== undefined) data.isActive = input.isActive;
    if (input.isDefault !== undefined) data.isDefault = input.isDefault;
    if (input.verified !== undefined) data.verified = input.verified;
    if (input.sortOrder !== undefined) data.sortOrder = input.sortOrder;

    const name = await adminName(adminId);
    const after = await prisma.$transaction(async (p) => {
      if (input.isDefault) await p.transactionFeeRate.updateMany({ where: { isDefault: true, id: { not: id } }, data: { isDefault: false } });
      const r = await p.transactionFeeRate.update({ where: { id }, data });
      const action = input.isActive !== undefined && input.isActive !== before.isActive
        ? (input.isActive ? 'activate' : 'deactivate')
        : 'update';
      await p.transactionFeeChange.create({
        data: {
          entityType: 'rate', entityCode: r.code, entityLabel: r.label, action,
          oldValue: rateSnapshot(before) as never, newValue: rateSnapshot(r) as never, reason: input.reason, adminId, adminName: name,
        },
      });
      return r;
    });
    invalidateFeeCache();
    await createAudit({
      adminId, action: 'admin.transaction_fee.rate.update', targetType: 'transaction_fee_rate', targetId: id,
      description: `Tarif de frais modifié : ${after.label} — ${input.reason}`,
      metadata: { old: rateSnapshot(before), new: rateSnapshot(after) },
    });
    return serializeRate(after);
  },

  async updateCategory(code: string, input: { bearer: 'primeo' | 'professional'; reason: string }, adminId: string) {
    const before = await prisma.transactionFeeCategory.findUnique({ where: { code } });
    if (!before) throw new HttpError(404, 'Catégorie introuvable');
    if (before.bearer === input.bearer) return before;
    const name = await adminName(adminId);
    const after = await prisma.$transaction(async (p) => {
      const c = await p.transactionFeeCategory.update({ where: { code }, data: { bearer: input.bearer, updatedBy: adminId } });
      await p.transactionFeeChange.create({
        data: {
          entityType: 'category', entityCode: code, entityLabel: c.label, action: 'update',
          oldValue: { bearer: before.bearer } as never, newValue: { bearer: c.bearer } as never,
          reason: input.reason, adminId, adminName: name,
        },
      });
      return c;
    });
    invalidateFeeCache();
    await createAudit({
      adminId, action: 'admin.transaction_fee.category.update', targetType: 'transaction_fee_category', targetId: code,
      description: `Frais « ${after.label} » désormais à la charge de ${after.bearer === 'primeo' ? 'Primeo' : 'du professionnel'} — ${input.reason}`,
      metadata: { old: { bearer: before.bearer }, new: { bearer: after.bearer } },
    });
    return after;
  },

  /** Simulation (utilisée par les tests et disponible pour l'API). */
  simulate(amount: number, percent: number, fixedFee: number) {
    const { fee, net } = computeFee(amount, percent, fixedFee);
    return { grossAmount: Math.round(amount), percent, fixedFee, totalFee: fee, netAmount: net };
  },
};

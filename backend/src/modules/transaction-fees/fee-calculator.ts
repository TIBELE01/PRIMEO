// Calcul des frais de transaction (opérateurs de paiement et prestataires techniques
// passant par Genius Pay). Fonctions pures, sans accès base : testables isolément.
//
// Principe :
//   - le montant demandé au client n'est jamais modifié ;
//   - les frais réels renvoyés par Genius Pay (champ `fees`) font foi lorsqu'ils sont
//     présents ; à défaut, la grille configurée donne une estimation ;
//   - le payeur des frais dépend de la catégorie du paiement (Primeo pour ses propres
//     ventes, le professionnel pour les réservations encaissées pour son compte) ;
//   - les frais ne sont jamais une recette Primeo.

export type FeeBearerCode = 'primeo' | 'professional';
export type FeeSource = 'geniuspay' | 'grille' | 'inconnu';

export interface FeeRateLike {
  code: string;
  label: string;
  percent: number;
  fixedFee: number;
  matchKeys: string[];
  isActive: boolean;
  isDefault?: boolean;
}

export interface FeeCategoryLike {
  code: string;
  bearer: FeeBearerCode;
}

/** Informations de paiement renvoyées par Genius Pay (webhook ou consultation du statut). */
export interface GeniusPayFeeInfo {
  fees?: number | null;
  netAmount?: number | null;
  paymentMethod?: string | null;
  provider?: string | null;
  gateway?: string | null;
}

export interface FeeSnapshot {
  feeCategory: string;
  feeBearer: FeeBearerCode;
  processingMethod: string | null;
  processingRawMethod: string | null;
  processingFeePercent: number | null;
  processingFeeFixed: number | null;
  processingFee: number;
  processingNet: number;
  processingFeeSource: FeeSource;
}

/** Frais = montant × taux % + part fixe, arrondi au franc, jamais supérieur au montant. */
export function computeFee(amount: number, percent: number, fixedFee: number): { fee: number; net: number } {
  const gross = Math.max(0, Math.round(Number(amount) || 0));
  if (gross === 0) return { fee: 0, net: 0 };
  const p = Math.max(0, Number(percent) || 0);
  const f = Math.max(0, Math.round(Number(fixedFee) || 0));
  const fee = Math.min(gross, Math.round((gross * p) / 100) + f);
  return { fee, net: gross - fee };
}

function norm(v: unknown): string {
  return String(v ?? '').trim().toLowerCase().replace(/[\s-]+/g, '_');
}

/** Clés candidates, de la plus précise à la plus générale. */
export function candidateKeys(info: GeniusPayFeeInfo | undefined): string[] {
  if (!info) return [];
  const method = norm(info.paymentMethod);
  const provider = norm(info.provider);
  const gateway = norm(info.gateway);
  const keys: string[] = [];
  const push = (k: string) => { if (k && !keys.includes(k)) keys.push(k); };
  if (method && provider) push(`${method}:${provider}`);
  if (method && gateway) push(`${method}:${gateway}`);
  push(provider);
  push(gateway);
  push(method);
  return keys;
}

/** Associe le moyen de paiement réellement utilisé à un tarif actif de la grille. */
export function matchRate<T extends FeeRateLike>(rates: T[], info: GeniusPayFeeInfo | undefined): T | null {
  const active = rates.filter((r) => r.isActive);
  for (const key of candidateKeys(info)) {
    const hit = active.find((r) => r.code === key || r.matchKeys.map(norm).includes(key));
    if (hit) return hit;
  }
  return active.find((r) => r.isDefault) ?? null;
}

export function rawMethodLabel(info: GeniusPayFeeInfo | undefined): string | null {
  if (!info) return null;
  const parts = [info.paymentMethod, info.provider ?? info.gateway].map((v) => String(v ?? '').trim()).filter(Boolean);
  return parts.length ? parts.join('/') : null;
}

/** Catégorie d'un paiement selon son type, ses notes et le type de bien réservé. */
export function resolveCategory(input: { type: string; notes?: string | null; propertyType?: string | null }): string {
  const notes = input.notes ?? '';
  switch (input.type) {
    case 'subscription_payment':
      if (notes.startsWith('renewal:')) return 'renouvellement';
      if (notes.startsWith('extra_slots:')) return 'publication_supplementaire';
      return 'abonnement';
    case 'boost_purchase':
      return 'boost';
    case 'market_report_purchase':
      return 'service_primeo';
    case 'client_payment': {
      const t = input.propertyType ?? '';
      if (t === 'hotel') return 'reservation_hotel';
      if (t === 'residence') return 'reservation_logement';
      if (t === 'restaurant') return 'reservation_restaurant';
      if (t.startsWith('immobilier')) return 'reservation_immobilier';
      return 'reservation_autre';
    }
    default:
      return 'service_primeo';
  }
}

/** Payeur par défaut si la catégorie n'est pas (ou plus) paramétrée. */
export function defaultBearer(category: string): FeeBearerCode {
  return category.startsWith('reservation_') ? 'professional' : 'primeo';
}

function finiteNonNegative(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

/**
 * Construit l'instantané des frais d'un paiement réussi.
 * Les frais réels Genius Pay priment ; sinon estimation selon la grille ; sinon 0 (inconnu,
 * à vérifier par un administrateur — on ne prélève jamais un montant non justifié).
 */
export function buildFeeSnapshot(params: {
  amount: number;
  category: string;
  categories: FeeCategoryLike[];
  rates: FeeRateLike[];
  info?: GeniusPayFeeInfo;
}): FeeSnapshot {
  const gross = Math.max(0, Math.round(Number(params.amount) || 0));
  const bearer = params.categories.find((c) => c.code === params.category)?.bearer ?? defaultBearer(params.category);
  const rate = matchRate(params.rates, params.info);
  const realFees = finiteNonNegative(params.info?.fees);

  let fee: number;
  let source: FeeSource;
  if (realFees !== null && realFees <= gross) {
    fee = Math.round(realFees);
    source = 'geniuspay';
  } else if (rate) {
    fee = computeFee(gross, rate.percent, rate.fixedFee).fee;
    source = 'grille';
  } else {
    fee = 0;
    source = 'inconnu';
  }

  return {
    feeCategory: params.category,
    feeBearer: bearer,
    processingMethod: rate?.code ?? null,
    processingRawMethod: rawMethodLabel(params.info),
    processingFeePercent: rate ? Number(rate.percent) : null,
    processingFeeFixed: rate ? Number(rate.fixedFee) : null,
    processingFee: fee,
    processingNet: gross - fee,
    processingFeeSource: source,
  };
}

/** Extrait les champs utiles d'une charge utile Genius Pay (webhook ou GET /payments/:ref). */
export function extractGeniusPayFeeInfo(data: Record<string, unknown> | undefined | null): GeniusPayFeeInfo | undefined {
  if (!data) return undefined;
  const nested = (data['payment'] && typeof data['payment'] === 'object') ? data['payment'] as Record<string, unknown> : {};
  const get = (k: string) => data[k] ?? nested[k];
  const info: GeniusPayFeeInfo = {
    fees: finiteNonNegative(get('fees')),
    netAmount: finiteNonNegative(get('net_amount')),
    paymentMethod: (get('payment_method') as string | undefined) ?? null,
    provider: ((get('provider') ?? get('payment_provider')) as string | undefined) ?? null,
    gateway: (get('gateway') as string | undefined) ?? null,
  };
  const empty = info.fees === null && info.netAmount === null && !info.paymentMethod && !info.provider && !info.gateway;
  return empty ? undefined : info;
}

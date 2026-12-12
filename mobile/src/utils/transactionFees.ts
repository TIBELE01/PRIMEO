// Calcul des frais de transaction (identique au calcul serveur — backend
// modules/transaction-fees/fee-calculator.ts) : montant × taux % + part fixe, arrondi au
// franc, jamais supérieur au montant. Utilisé par le simulateur de l'espace pro.
export interface FeeRate {
  code: string;
  label: string;
  provider: string;
  methodType: string;
  percent: number;
  fixedFee: number;
  verified: boolean;
}

export interface FeeSimulation {
  grossAmount: number;
  percent: number;
  fixedFee: number;
  percentPart: number;
  totalFee: number;
  netAmount: number;
}

export function simulateFee(amount: number, percent: number, fixedFee: number): FeeSimulation {
  const gross = Math.max(0, Math.round(Number(amount) || 0));
  const p = Math.max(0, Number(percent) || 0);
  const f = Math.max(0, Math.round(Number(fixedFee) || 0));
  if (gross === 0) return { grossAmount: 0, percent: p, fixedFee: f, percentPart: 0, totalFee: 0, netAmount: 0 };
  const percentPart = Math.round((gross * p) / 100);
  const totalFee = Math.min(gross, percentPart + f);
  return { grossAmount: gross, percent: p, fixedFee: f, percentPart, totalFee, netAmount: gross - totalFee };
}

/** Saisie libre (« 10 000 », « 10.000 », « 10000 FCFA ») → entier. */
export function parseAmountInput(text: string): number {
  const digits = String(text ?? '').replace(/[^\d]/g, '');
  return digits ? Math.min(Number(digits), 1_000_000_000) : 0;
}

export const formatFcfa = (n: number | null | undefined): string =>
  `${Math.round(n ?? 0).toLocaleString('fr-FR')} FCFA`;

export const formatPercent = (n: number | null | undefined): string =>
  n === null || n === undefined ? '—' : `${n.toLocaleString('fr-FR', { maximumFractionDigits: 2 })} %`;

/** Mention réglementaire affichée avec le simulateur. */
export const FEES_DISCLAIMER =
  'Les frais affichés correspondent aux frais des opérateurs de paiement et des prestataires techniques. Ils ne constituent pas une commission prélevée par Primeo.';

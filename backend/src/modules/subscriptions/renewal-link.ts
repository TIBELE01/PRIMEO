// Lien de renouvellement d'abonnement envoyé par email.
//
// Les liens de paiement Genius Pay expirent (« Lien expiré ») : un email contenant directement
// le lien Genius Pay devenait inutilisable quelques heures après son envoi. L'email contient donc
// un lien Primeo signé et durable ; à chaque clic, l'API crée un paiement Genius Pay neuf
// et redirige immédiatement vers sa page.
import crypto from 'crypto';
import { env } from '../../config/env.config';

const LINK_TTL_MS = 45 * 24 * 60 * 60 * 1000; // couvre l'échéance + le délai de grâce

export interface RenewalLinkPayload {
  subscriptionId: string;
  planType: string;
  amount: number;
  /** Émission (ms) : un renouvellement payé après cette date rend le lien sans objet */
  issuedAt: number;
}

// Clé dérivée d'un secret serveur existant (jamais exposé) : aucune nouvelle variable requise.
function key(): string {
  const base = env.SUPABASE_SERVICE_ROLE_KEY || env.GENIUS_PAY_WEBHOOK_SECRET || '';
  if (!base) throw new Error('Aucun secret serveur disponible pour signer le lien de renouvellement');
  return crypto.createHmac('sha256', base).update('primeo-subscription-renewal-link-v1').digest('hex');
}

function sign(body: string): string {
  return crypto.createHmac('sha256', key()).update(body).digest('base64url');
}

export function createRenewalToken(p: RenewalLinkPayload): string {
  const body = Buffer.from(JSON.stringify([p.subscriptionId, p.planType, p.amount, p.issuedAt])).toString('base64url');
  return `${body}.${sign(body)}`;
}

export function verifyRenewalToken(token: string, now = Date.now()): RenewalLinkPayload | null {
  const [body, sig] = String(token ?? '').split('.');
  if (!body || !sig) return null;
  const expected = sign(body);
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const [subscriptionId, planType, amount, issuedAt] = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (typeof subscriptionId !== 'string' || typeof planType !== 'string') return null;
    if (!Number.isFinite(amount) || amount <= 0 || !Number.isFinite(issuedAt)) return null;
    if (now - issuedAt > LINK_TTL_MS || issuedAt - now > 60_000) return null;
    return { subscriptionId, planType, amount, issuedAt };
  } catch {
    return null;
  }
}

export function renewalLinkUrl(p: RenewalLinkPayload): string {
  const api = (env.BACKEND_URL ?? 'https://api.primeo.ci').replace(/\/$/, '');
  return `${api}/api/subscription-renewal/${createRenewalToken(p)}`;
}

/** Écran Abonnement de l'espace pro (application web). */
export function appSubscriptionsUrl(query = ''): string {
  const app = (env.FRONTEND_URL ?? 'https://app.primeo.ci').replace(/\/$/, '');
  return `${app}/MainTabs/TabSettings/Subscriptions${query}`;
}

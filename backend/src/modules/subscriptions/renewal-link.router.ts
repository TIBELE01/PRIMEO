// GET /api/subscription-renewal/:token — lien « Payer mon abonnement » des emails de renouvellement.
// Public (ouvert depuis la boîte mail, sans session) : le jeton signé identifie l'abonnement.
// Crée un paiement Genius Pay neuf et redirige aussitôt vers sa page.
import { Router, Request, Response } from 'express';
import { prisma } from '../../database/prisma.service';
import { logger } from '../../common/utils/logger';
import { verifyRenewalToken, appSubscriptionsUrl } from './renewal-link';
import { createRenewalCheckout } from '../../jobs/subscription.job';

export const renewalLinkRouter = Router();

// Une page Genius Pay créée il y a moins de 15 min est encore valide : on la réutilise
// (double clic, retour arrière) au lieu d'empiler des paiements.
const REUSE_WINDOW_MS = 15 * 60 * 1000;

function page(res: Response, status: number, title: string, message: string): void {
  const app = appSubscriptionsUrl();
  res.status(status).type('html').set('Cache-Control', 'no-store').send(`<!doctype html><html lang="fr"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${title} — Primeo</title>
<style>body{margin:0;font-family:system-ui,Arial,sans-serif;background:#F3F4F6;color:#111827;display:flex;min-height:100vh;align-items:center;justify-content:center;padding:16px}
.c{background:#fff;border-radius:16px;padding:28px 24px;max-width:440px;text-align:center;box-shadow:0 4px 20px rgba(0,0,0,.06)}
h1{font-size:20px;margin:0 0 10px}p{color:#4B5563;line-height:1.5;margin:0 0 20px}
a{display:inline-block;background:#0055FF;color:#fff;padding:12px 22px;border-radius:10px;text-decoration:none;font-weight:700}</style></head>
<body><div class="c"><h1>${title}</h1><p>${message}</p><a href="${app}">Ouvrir mon espace Abonnement</a></div></body></html>`);
}

renewalLinkRouter.get('/:token', async (req: Request, res: Response) => {
  const payload = verifyRenewalToken(req.params.token);
  if (!payload) {
    page(res, 410, 'Lien de paiement expiré', "Ce lien n'est plus valable. Vous pouvez régler votre abonnement depuis votre espace professionnel.");
    return;
  }
  try {
    const sub = await prisma.subscription.findUnique({
      where: { id: payload.subscriptionId },
      include: { user: { select: { email: true, firstName: true, lastName: true, phone: true } } },
    });
    if (!sub || sub.status === 'cancelled') {
      page(res, 404, 'Abonnement introuvable', "Cet abonnement n'est plus actif. Rendez-vous dans votre espace professionnel pour choisir une formule.");
      return;
    }

    // Déjà renouvelé depuis l'envoi de l'email : rien à payer.
    const paid = await prisma.transaction.findFirst({
      where: {
        subscriptionId: sub.id, type: 'subscription_payment', status: 'success',
        notes: { startsWith: 'renewal:' }, completedAt: { gte: new Date(payload.issuedAt) },
      },
      select: { id: true },
    });
    if (paid) {
      res.redirect(302, appSubscriptionsUrl('?renewal=paid'));
      return;
    }

    const recent = await prisma.transaction.findFirst({
      where: {
        subscriptionId: sub.id, type: 'subscription_payment', status: 'initiated',
        notes: `renewal:${payload.planType}`, amount: payload.amount, checkoutUrl: { not: null },
        initiatedAt: { gte: new Date(Date.now() - REUSE_WINDOW_MS) },
      },
      orderBy: { initiatedAt: 'desc' },
      select: { checkoutUrl: true },
    });
    const checkoutUrl = recent?.checkoutUrl
      ?? await createRenewalCheckout({ id: sub.id, userId: sub.userId, user: sub.user }, payload.planType, payload.amount);
    res.set('Cache-Control', 'no-store').redirect(302, checkoutUrl);
  } catch (err) {
    logger.warn(`Lien de renouvellement : paiement non créé (sub=${payload.subscriptionId})`, err);
    page(res, 503, 'Paiement momentanément indisponible', 'Le service de paiement ne répond pas pour le moment. Réessayez dans quelques minutes en cliquant de nouveau sur le lien de votre email.');
  }
});

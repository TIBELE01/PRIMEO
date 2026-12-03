// Clôture automatique des séjours — cron quotidien 03:30 UTC.
// Une réservation « confirmée » dont la date de départ est passée (la veille ou
// avant) passe automatiquement à « terminée » : le client peut alors laisser un
// avis et le professionnel peut évaluer le client. Les demandes d'intérêt
// immobilier et les réservations annulées ne sont pas concernées.
import cron from 'node-cron';
import { prisma } from '../database/prisma.service';
import { referralsService } from '../modules/referrals/referrals.service';
import { logger } from '../common/utils/logger';
import { notificationsService } from '../modules/notifications/notifications.service';
import { env } from '../config/env.config';

const INVITE_WINDOW_DAYS = 14;

/**
 * Invitation à laisser un avis : envoyée une seule fois par réservation terminée, le
 * lendemain du départ (fenêtre de 14 jours pour rattraper une exécution manquée).
 * Email (Brevo) + push + notification in-app avec un lien direct vers le formulaire.
 */
export async function sendReviewInvitations(now: Date = new Date()): Promise<number> {
  const today = new Date(now);
  today.setUTCHours(0, 0, 0, 0);
  const since = new Date(today.getTime() - INVITE_WINDOW_DAYS * 86_400_000);
  const candidates = await prisma.booking.findMany({
    where: { status: 'completed', endDate: { lt: today, gte: since }, review: null },
    orderBy: { endDate: 'desc' },
    select: {
      id: true, clientId: true, endDate: true, propertyId: true,
      property: { select: { title: true, propertyType: true } },
    },
  });
  const appBase = (env.FRONTEND_URL ?? 'https://app.primeo.ci').replace(/\/+$/, '');
  let sent = 0;
  // Une seule invitation par client et par passage (séjour le plus récent d'abord) :
  // les suivantes partent les nuits suivantes, toujours dans la fenêtre de rattrapage.
  const invited = new Set<string>();
  for (const b of candidates) {
    if (invited.has(b.clientId)) continue;
    const already = await prisma.notification.findFirst({
      where: { userId: b.clientId, type: 'review_request', data: { path: ['bookingId'], equals: b.id } },
      select: { id: true },
    });
    if (already) continue;
    try {
      await notificationsService.notify({
        type: 'review_request',
        recipientId: b.clientId,
        data: {
          bookingId: b.id,
          propertyId: b.propertyId,
          propertyTitle: b.property.title,
          kind: b.property.propertyType === 'restaurant' ? 'restaurant' : 'stay',
          endDate: b.endDate.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }),
          reviewUrl: `${appBase}/bookings/${b.id}/review`,
          screen: 'WriteReview',
        },
      });
      invited.add(b.clientId);
      sent++;
    } catch (err) {
      logger.warn(`Invitation à laisser un avis non envoyée (booking=${b.id})`, err);
    }
  }
  if (sent) logger.info(`Invitations à laisser un avis envoyées : ${sent}`);
  return sent;
}

export async function runBookingCompletion(now: Date = new Date()): Promise<{ completed: number }> {
  // Début de la journée courante (UTC = heure d'Abidjan) : tout départ antérieur est « passé ».
  const today = new Date(now);
  today.setUTCHours(0, 0, 0, 0);

  const due = await prisma.booking.findMany({
    where: { status: 'confirmed', endDate: { lt: today } },
    select: { id: true, clientId: true },
  });
  if (due.length === 0) return { completed: 0 };

  const res = await prisma.booking.updateMany({
    where: { id: { in: due.map((b) => b.id) }, status: 'confirmed' },
    data: { status: 'completed' },
  });

  // Même effet de bord que la clôture manuelle : récompense de parrainage éventuelle
  // (le séjour est terminé et la date de départ passée : la condition client est remplie).
  for (const clientId of new Set(due.map((b) => b.clientId))) {
    await referralsService.triggerReward(clientId).catch((err) =>
      logger.warn(`Referral reward trigger failed on auto-complete for client ${clientId}`, err),
    );
  }
  return { completed: res.count };
}

export function startBookingCompletionJob(): void {
  const run = async () => {
    try {
      const { completed } = await runBookingCompletion();
      if (completed > 0) logger.info(`Booking completion: ${completed} réservation(s) terminée(s) automatiquement`);
      await sendReviewInvitations();
    } catch (err) {
      logger.error('Booking completion job failed', err);
    }
  };
  cron.schedule('30 3 * * *', run);
  // Rattrapage au démarrage (serveur mis en veille la nuit)
  setTimeout(run, 150_000).unref();
  logger.info('Booking completion job scheduled (daily at 03:30)');
}

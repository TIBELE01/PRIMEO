import { directionsLink } from '../../properties/location-privacy';
import { transactionFeesService } from '../../transaction-fees/transaction-fees.service';
import { extractGeniusPayFeeInfo, type GeniusPayFeeInfo } from '../../transaction-fees/fee-calculator';
// Genius Pay webhook handler — event-specific processing logic
import type { Transaction } from '@prisma/client';
import { prisma } from '../../../database/prisma.service';
import { logger } from '../../../common/utils/logger';
import { sendBookingConfirmationEmail, sendTemplateEmail, sendBookingInvoiceEmail } from '../../../common/utils/mailer';
import { sendPushNotification } from '../../../common/utils/push';
import { sendSms } from '../../../common/utils/sms';
import { brevoConfig } from '../../../config/brevo.config';
import { env } from '../../../config/env.config';
import { boostsService } from '../../boosts/boosts.service';
import { subscriptionsService } from '../../subscriptions/subscriptions.service';
import { analyticsService } from '../../analytics/analytics.service';
import { generateAndUploadBookingInvoice, formatBookingInvoiceRef } from '../../../common/utils/invoice';
import { messagingService } from '../../messaging/messaging.service';
import { bookingCreditsService } from '../../bookings/services/booking-credits.service';
import { bookingRepository } from '../../../database/repositories/booking.repository';
import { walletService } from '../../wallets/wallets.service';
import { notificationsService } from '../../notifications/notifications.service';

// ── Génération de facture ─────────────────────────────────────────────────────

function countNights(start: Date, end: Date): number {
  const diff = Math.round((end.getTime() - start.getTime()) / 86_400_000);
  return diff > 0 ? diff : 1;
}

// Remise du code promo d'une réservation (la réservation ne stocke que le total après remise).
// Le calcul de pricing.service est inversé : total après promo = base − remise, avec
// remise = floor(base × % / 100) ou montant fixe plafonné à la base.
export function promoDiscountFor(
  afterPromo: number,
  promo: { discountType: string; discountValue: number } | null | undefined,
): number {
  if (!promo || afterPromo <= 0 || promo.discountValue <= 0) return 0;
  if (promo.discountType !== 'percent') return promo.discountValue;
  const p = promo.discountValue;
  if (p >= 100) return 0;
  const estimate = Math.round((afterPromo * 100) / (100 - p));
  // L'arrondi rend plusieurs bases possibles : on retient la plus proche de l'estimation
  for (const offset of [0, 1, -1, 2, -2]) {
    const base = estimate + offset;
    if (base >= afterPromo && base - Math.floor((base * p) / 100) === afterPromo) return base - afterPromo;
  }
  return estimate - afterPromo;
}

// Génère (si absent) le lien de facture signé d'une réservation et le stocke.
// `force` régénère un lien neuf (utile pour les réservations dont l'URL stockée
// pointe encore vers un ancien CDN, et pour rafraîchir un jeton expiré).
export async function ensureBookingInvoice(bookingId: string, force = false): Promise<string | null> {
  const booking = await prisma.booking.findUnique({
    where: { id: bookingId },
    include: {
      client: { select: { firstName: true, lastName: true, email: true, phone: true } },
      property: {
        select: {
          title: true, propertyType: true, street: true, city: true,
          owner: { select: { firstName: true, lastName: true, professionalProfile: { select: { businessName: true } } } },
        },
      },
    },
  });
  if (!booking) return null;
  if (booking.invoiceUrl && booking.invoiceUrl.includes('/api/downloads/') && !force) return booking.invoiceUrl;

  const promo = booking.promoCodeId
    ? await prisma.promoCode.findUnique({
      where: { id: booking.promoCodeId },
      select: { code: true, discountType: true, discountValue: true },
    })
    : null;
  const isRestaurant = booking.property.propertyType === 'restaurant';
  const nights = countNights(booking.startDate, booking.endDate);

  // Description de la ligne sur la facture selon le secteur
  const lineDescription = isRestaurant
    ? `${booking.property.title} — Réservation de table · ${booking.guests} couvert${booking.guests > 1 ? 's' : ''}`
    : `Nuitée — ${booking.property.title}`;

  // Date d'émission stable (confirmedAt sinon createdAt) → numéro de facture déterministe.
  const issueDate = booking.confirmedAt ?? booking.createdAt ?? new Date();
  try {
    const url = await generateAndUploadBookingInvoice({
      invoiceNumber: booking.id.slice(0, 8).toUpperCase(),
      invoiceRef: formatBookingInvoiceRef(issueDate, booking.id),
      invoiceDate: issueDate,
      customerName: `${booking.client.firstName} ${booking.client.lastName}`.trim(),
      customerEmail: booking.client.email,
      propertyTitle: booking.property.title,
      startDate: booking.startDate,
      endDate: booking.endDate,
      nights,
      totalAmount: booking.totalAmount,
      onlinePaidAmount: booking.onlinePaidAmount,
      remainingCashAmount: booking.remainingCashAmount,
      lineDescription,
      sectionLabel: isRestaurant ? 'Réservation' : 'Séjour',
      // Affichage uniquement (aucun recalcul) : portefeuille déjà déduit du total
      walletDeduction: booking.walletDeduction ?? 0,
      promoDiscount: promoDiscountFor(booking.totalAmount + (booking.walletDeduction ?? 0), promo),
      promoCode: promo?.code,
      customerPhone: booking.client.phone ?? undefined,
      professionalName:
        booking.property.owner?.professionalProfile?.businessName
        || `${booking.property.owner?.firstName ?? ''} ${booking.property.owner?.lastName ?? ''}`.trim()
        || undefined,
      professionalAddress: [booking.property.street, booking.property.city].filter(Boolean).join(', ') || undefined,
      quantity: isRestaurant ? booking.guests : nights,
      unitLabel: isRestaurant ? 'couvert' : 'nuit',
    });

    await prisma.booking.update({ where: { id: bookingId }, data: { invoiceUrl: url } });
    return url;
  } catch (err) {
    logger.warn(`Échec génération facture réservation ${bookingId}`, err);
    return null;
  }
}

// Génère la facture (si nécessaire) puis l'envoie au client par email (lien + PDF
// en pièce jointe). Idempotent côté génération (réutilise booking.invoiceUrl).
export async function emailBookingInvoice(bookingId: string): Promise<void> {
  const url = await ensureBookingInvoice(bookingId);
  if (!url) return;
  const booking = await prisma.booking.findUnique({
    where: { id: bookingId },
    include: {
      client: { select: { firstName: true, lastName: true, email: true } },
      property: { select: { title: true } },
    },
  });
  if (!booking?.client?.email) return;
  const issueDate = booking.confirmedAt ?? booking.createdAt ?? new Date();
  await sendBookingInvoiceEmail({
    to: [{ email: booking.client.email, name: `${booking.client.firstName} ${booking.client.lastName}`.trim() }],
    firstName: booking.client.firstName,
    propertyTitle: booking.property.title,
    invoiceRef: formatBookingInvoiceRef(issueDate, bookingId),
    invoiceUrl: url,
  }).catch((err) => logger.warn(`Envoi email facture échoué pour ${bookingId}`, err));
}

// ── Availability blocking ─────────────────────────────────────────────────────

async function blockAvailability(propertyId: string, startDate: Date, endDate: Date): Promise<void> {
  const dates: Date[] = [];
  const current = new Date(startDate);
  while (current < endDate) {
    dates.push(new Date(current));
    current.setDate(current.getDate() + 1);
  }

  await Promise.all(
    dates.map((date) =>
      prisma.availability.upsert({
        where: { propertyId_date: { propertyId, date } },
        update: { status: 'booked' },
        create: { propertyId, date, status: 'booked' },
      }),
    ),
  );
}

// ── Notification helpers ──────────────────────────────────────────────────────

async function notifyBookingConfirmed(bookingId: string): Promise<void> {
  const booking = await prisma.booking.findUnique({
    where: { id: bookingId },
    include: {
      client: { select: { id: true, firstName: true, lastName: true, email: true, phone: true } },
      property: {
        select: {
          title: true,
          ownerId: true,
          propertyType: true,
          street: true,
          city: true,
          latitude: true,
          longitude: true,
          owner: { select: { id: true, firstName: true, lastName: true, email: true, phone: true } },
        },
      },
    },
  });
  if (!booking) return;

  const startStr = booking.startDate.toLocaleDateString('fr-CI');
  const endStr = booking.endDate.toLocaleDateString('fr-CI');
  const clientName = `${booking.client.firstName} ${booking.client.lastName}`;
  const ownerName = `${booking.property.owner.firstName} ${booking.property.owner.lastName}`;

  // Générer la facture PDF (stockée sur la réservation) avant d'envoyer les emails
  const invoiceUrl = (await ensureBookingInvoice(bookingId)) ?? undefined;

  // Notifications in-app persistées (visibles dans l'application)
  await prisma.notification
    .create({
      data: {
        userId: booking.clientId,
        type: 'booking_confirmed',
        title: 'Réservation confirmée',
        body: `Votre réservation à ${booking.property.title} (${startStr} → ${endStr}) est confirmée.`,
        data: { bookingId, type: 'booking_confirmed' } as never,
      },
    })
    .catch((err) => logger.warn('In-app notification (client) failed', err));

  await prisma.notification
    .create({
      data: {
        userId: booking.property.ownerId,
        type: 'new_booking',
        title: 'Nouvelle réservation',
        body: `Nouvelle réservation pour ${booking.property.title} par ${clientName} (${startStr}).`,
        data: { bookingId, type: 'new_booking' } as never,
      },
    })
    .catch((err) => logger.warn('In-app notification (owner) failed', err));

  // Email to client — récapitulatif complet (total, déjà payé, solde, voyageurs)
  await sendBookingConfirmationEmail({
    to: [{ email: booking.client.email, name: clientName }],
    firstName: booking.client.firstName,
    bookingId,
    propertyTitle: booking.property.title,
    startDate: startStr,
    endDate: endStr,
    totalAmount: booking.totalAmount,
    amountPaid: booking.onlinePaidAmount,
    balanceDue: booking.remainingCashAmount,
    guests: booking.guests,
    invoiceUrl,
    directions: directionsLink(booking.property),
  }).catch((err) => logger.warn('Booking confirmation email to client failed', err));

  // Email dédié « facture » au client : lien + PDF en pièce jointe (indépendant
  // du template Brevo, donc garanti de contenir la facture).
  await emailBookingInvoice(bookingId).catch((err) => logger.warn('Booking invoice email failed', err));

  // Email to professional (nouvelle réservation reçue — template pro dédié)
  await sendTemplateEmail(
    [{ email: booking.property.owner.email, name: ownerName }],
    brevoConfig.templates.bookingConfirmationPro,
    {
      firstName: ownerName,
      bookingId,
      propertyTitle: booking.property.title,
      clientName,
      startDate: startStr,
      endDate: endStr,
      totalAmount: booking.totalAmount,
      guests: booking.guests,
      bookingUrl: `${env.FRONTEND_URL ?? 'https://primeo.ci'}/professional/bookings/${bookingId}`,
    },
  ).catch((err) => logger.warn('Booking notification email to professional failed', err));

  // Push to client
  await sendPushNotification({
    externalUserIds: [booking.clientId],
    headings: { en: 'Booking Confirmed', fr: 'Réservation confirmée' },
    contents: {
      en: `Your booking at ${booking.property.title} (${startStr} → ${endStr}) is confirmed.`,
      fr: `Votre réservation à ${booking.property.title} (${startStr} → ${endStr}) est confirmée.`,
    },
    data: { type: 'booking_confirmed', bookingId },
  }).catch((err) => logger.warn('Push to client failed', err));

  // Push to professional
  await sendPushNotification({
    externalUserIds: [booking.property.ownerId],
    headings: { en: 'New Booking', fr: 'Nouvelle réservation' },
    contents: {
      en: `New booking for ${booking.property.title} from ${clientName} (${startStr}).`,
      fr: `Nouvelle réservation pour ${booking.property.title} par ${clientName} (${startStr}).`,
    },
    data: { type: 'new_booking', bookingId },
  }).catch((err) => logger.warn('Push to professional failed', err));

  // SMS to professional if phone available
  if (booking.property.owner.phone) {
    await sendSms(
      booking.property.owner.phone,
      `PRIMEO: Nouvelle réservation confirmée pour ${booking.property.title} du ${startStr} au ${endStr} par ${clientName}. Montant: ${booking.totalAmount.toLocaleString('fr-CI')} FCFA.`,
    ).catch((err) => logger.warn('SMS to professional failed', err));
  }

  // SMS au client si téléphone disponible
  if (booking.client.phone) {
    await sendSms(
      booking.client.phone,
      `PRIMEO: Votre réservation à ${booking.property.title} du ${startStr} au ${endStr} est confirmée. Réf: ${bookingId.slice(0, 8).toUpperCase()}.`,
    ).catch((err) => logger.warn('SMS to client failed', err));
  }
}

async function notifyBookingCancelled(bookingId: string): Promise<void> {
  const booking = await prisma.booking.findUnique({
    where: { id: bookingId },
    include: {
      client: { select: { id: true, firstName: true, email: true } },
      property: {
        select: {
          title: true,
          ownerId: true,
          owner: { select: { id: true, firstName: true, email: true } },
        },
      },
    },
  });
  if (!booking) return;

  const startStr = booking.startDate.toLocaleDateString('fr-CI');

  // Email to client
  await sendTemplateEmail(
    [{ email: booking.client.email, name: booking.client.firstName }],
    brevoConfig.templates.bookingCancellation,
    {
      firstName: booking.client.firstName,
      propertyTitle: booking.property.title,
      startDate: startStr,
      reason: 'Échec du paiement',
    },
  ).catch((err) => logger.warn('Cancellation email failed', err));

  // Push to client
  await sendPushNotification({
    externalUserIds: [booking.clientId],
    headings: { en: 'Booking Cancelled', fr: 'Réservation annulée' },
    contents: {
      en: `Your booking at ${booking.property.title} was cancelled due to payment failure.`,
      fr: `Votre réservation à ${booking.property.title} a été annulée suite à un échec de paiement.`,
    },
    data: { type: 'booking_cancelled', bookingId },
  }).catch((err) => logger.warn('Push cancellation to client failed', err));
}

// Prévient le client que son paiement a été encaissé mais que la réservation n'a
// pas pu être confirmée, et que le montant est disponible sur son portefeuille.
async function notifyPaymentRecredited(bookingId: string, amount: number, reason: string): Promise<void> {
  const booking = await prisma.booking.findUnique({
    where: { id: bookingId },
    include: {
      client: { select: { id: true, firstName: true, email: true } },
      property: { select: { title: true } },
    },
  });
  if (!booking) return;

  const amountStr = `${amount.toLocaleString('fr-CI')} FCFA`;
  const body = `${reason}. Les ${amountStr} payés ont été recrédités sur votre portefeuille Primeo.`;

  await prisma.notification
    .create({
      data: {
        userId: booking.clientId,
        type: 'booking_cancelled',
        title: 'Réservation non confirmée — paiement recrédité',
        body: `${booking.property.title} : ${body}`,
        data: { bookingId, type: 'booking_cancelled' } as never,
      },
    })
    .catch((err) => logger.warn('In-app notification (paiement recrédité) failed', err));

  await sendTemplateEmail(
    [{ email: booking.client.email, name: booking.client.firstName }],
    brevoConfig.templates.bookingCancellation,
    {
      firstName: booking.client.firstName,
      propertyTitle: booking.property.title,
      startDate: booking.startDate.toLocaleDateString('fr-CI'),
      reason: body,
    },
  ).catch((err) => logger.warn('Email paiement recrédité failed', err));

  await sendPushNotification({
    externalUserIds: [booking.clientId],
    headings: { en: 'Booking not confirmed', fr: 'Réservation non confirmée' },
    contents: {
      en: `${booking.property.title}: your payment of ${amountStr} was credited back to your wallet.`,
      fr: `${booking.property.title} : ${body}`,
    },
    data: { type: 'booking_cancelled', bookingId },
  }).catch((err) => logger.warn('Push paiement recrédité failed', err));
}

// ── Traitement partagé (webhook + réconciliation par sondage) ──────────────────

// Applique un paiement réussi de manière idempotente : transaction, réservation,
// disponibilités, facture et notifications. Réutilisé par le webhook et le polling.
export async function processSuccessfulPayment(
  tx: Transaction,
  paidAmount: number,
  data?: Record<string, unknown>,
  feeInfo?: GeniusPayFeeInfo,
): Promise<void> {
  if (tx.status === 'success') {
    logger.info(`Paiement déjà traité : tx=${tx.id}`);
    return;
  }

  // Frais de transaction : instantané figé (frais réels Genius Pay si communiqués, sinon
  // grille selon le moyen de paiement utilisé). Le montant payé par le client ne change pas.
  const feeSnapshot = tx.geniusPayTransactionId
    ? await transactionFeesService.snapshotForPayment(tx, paidAmount, feeInfo ?? extractGeniusPayFeeInfo(data))
    : null;

  // Issue du traitement, décidée dans la transaction :
  //   confirmed  → réservation confirmée (ou paiement hors réservation appliqué)
  //   recredited → réservation non confirmable, montant payé recrédité au client
  //   duplicate  → paiement déjà traité par un autre appel (webhook / sondage / cron)
  let outcome: 'confirmed' | 'recredited' | 'duplicate' = 'confirmed';
  let recreditReason = '';

  await prisma.$transaction(async (p) => {
    // Prise atomique de la transaction : le webhook, le sondage côté client et les
    // jobs de rattrapage peuvent traiter le même paiement en même temps. Seul
    // celui qui fait passer le statut à « success » poursuit ; les autres
    // s'arrêtent (l'ancien contrôle sur un statut lu avant l'appel laissait
    // passer les deux : double confirmation, double notification, double boost).
    const claimed = await p.transaction.updateMany({
      where: { id: tx.id, status: { not: 'success' } },
      data: {
        status: 'success',
        completedAt: new Date(),
        webhookReceived: data ? true : tx.webhookReceived,
        ...(data ? { webhookPayload: data as never } : {}),
        // Écrit en même temps que la prise : une seule fois, jamais recalculé ensuite.
        ...transactionFeesService.toTransactionData(feeSnapshot),
      },
    });
    if (claimed.count !== 1) {
      outcome = 'duplicate';
      return;
    }

    if (!tx.bookingId) return;

    const booking = await p.booking.findUnique({
      where: { id: tx.bookingId },
      select: {
        clientId: true,
        propertyId: true,
        startDate: true,
        endDate: true,
        property: { select: { propertyType: true } },
      },
    });
    if (!booking) return;

    // Verrou par propriété : deux paiements simultanés pour les mêmes dates sont
    // traités l'un après l'autre ; le second voit la confirmation du premier.
    await bookingRepository.lockPropertyCalendar(booking.propertyId, p);

    // Statut relu sous verrou (la réservation a pu être annulée ou confirmée entre-temps)
    const current = await p.booking.findUnique({ where: { id: tx.bookingId }, select: { status: true } });
    const status = current?.status ?? 'pending_payment';

    if (status === 'confirmed' || status === 'completed') {
      // Déjà confirmée (ex. validée à la main par le professionnel) : on enregistre
      // simplement le montant réellement payé en ligne.
      await p.booking.update({ where: { id: tx.bookingId }, data: { onlinePaidAmount: paidAmount } });
      return;
    }

    const propertyType = booking.property?.propertyType ?? '';
    const isStay = propertyType !== 'restaurant' && !propertyType.startsWith('immobilier');
    const conflicts = isStay
      ? await bookingRepository.findOverlapping(booking.propertyId, booking.startDate, booking.endDate, tx.bookingId, p)
      : [];

    if (status !== 'pending_payment' || conflicts.length > 0) {
      // La réservation ne peut pas être confirmée :
      //   - dates prises entre-temps par une autre réservation confirmée, ou
      //   - réservation annulée avant l'arrivée du paiement (expiration, annulation).
      // Le paiement, lui, a bien été encaissé : on le recrédite au client.
      recreditReason =
        conflicts.length > 0
          ? 'Ces dates ont été réservées par un autre client pendant votre paiement'
          : 'Votre paiement est arrivé après l\'annulation de la réservation';

      if (status === 'pending_payment') {
        await p.booking.update({
          where: { id: tx.bookingId },
          data: {
            status: 'cancelled_by_client',
            cancelledAt: new Date(),
            cancellationReason: 'Dates déjà réservées au moment du paiement — montant recrédité',
            cancelledBy: 'system',
          },
        });
        await bookingCreditsService.release(tx.bookingId, p);
      }

      if (paidAmount > 0) {
        await walletService.credit(booking.clientId, paidAmount, p);
        await p.transaction.create({
          data: {
            userId: booking.clientId,
            bookingId: tx.bookingId,
            type: 'refund',
            amount: paidAmount,
            fee: 0,
            netAmount: paidAmount,
            status: 'success',
            completedAt: new Date(),
            notes: `Paiement recrédité sur le portefeuille — ${recreditReason} (transaction ${tx.id})`,
          },
        });
      }
      outcome = 'recredited';
      return;
    }

    await p.booking.update({
      where: { id: tx.bookingId },
      data: {
        status: 'confirmed',
        confirmedAt: new Date(),
        onlinePaidAmount: paidAmount,
      },
    });
    // Incrémenter bookingsCount sur la propriété
    await p.property.update({
      where: { id: booking.propertyId },
      data: { bookingsCount: { increment: 1 } },
    });
  });

  // TypeScript ne suit pas les affectations faites dans la fonction de transaction
  const finalOutcome = outcome as 'confirmed' | 'recredited' | 'duplicate';

  if (finalOutcome === 'duplicate') {
    logger.info(`Paiement déjà traité (appel concurrent) : tx=${tx.id}`);
    return;
  }

  if (finalOutcome === 'recredited') {
    logger.warn(`Paiement encaissé mais réservation non confirmable — recrédité : tx=${tx.id} booking=${tx.bookingId} (${recreditReason})`);
    if (tx.bookingId) {
      await notifyPaymentRecredited(tx.bookingId, paidAmount, recreditReason).catch((err) =>
        logger.warn('Notification de paiement recrédité échouée', err),
      );
    }
    return;
  }

  // Effets de bord post-succès (best-effort, non critiques)
  if (tx.bookingId) {
    const booking = await prisma.booking.findUnique({
      where: { id: tx.bookingId },
      select: { clientId: true, propertyId: true, startDate: true, endDate: true },
    });
    if (booking) {
      await blockAvailability(booking.propertyId, booking.startDate, booking.endDate).catch((err) =>
        logger.warn('Failed to block availability dates', err),
      );
      // Message structuré d'ouverture de la conversation après confirmation de paiement.
      // Pour les réservations immédiates (restaurant/cash), ce message est créé à la création
      // du booking. Pour les paiements en ligne, il est créé ici après validation du paiement.
      void messagingService.saveAutoBookingMessage(tx.bookingId).catch((err) =>
        logger.warn(`Auto-message post-paiement échoué pour booking ${tx.bookingId}`, err),
      );
    }
    await notifyBookingConfirmed(tx.bookingId).catch((err) =>
      logger.warn('Failed to send booking confirmation notifications', err),
    );
  }

  if (tx.type === 'boost_purchase') {
    await boostsService.activatePaidBoost(tx.id).catch((err) =>
      logger.warn('Failed to activate paid boost', err),
    );
    logger.info(`Paid boost activated: txId=${tx.id}`);
  }

  if (tx.type === 'subscription_payment') {
    if ((tx.notes ?? '').startsWith('renewal:')) {
      // Renouvellement mensuel payé via le lien envoyé à l'échéance
      await subscriptionsService.applyRenewalPayment(tx.id).catch((err) =>
        logger.warn('Failed to apply subscription renewal', err),
      );
      logger.info(`Subscription renewal applied: txId=${tx.id}`);
    } else if ((tx.notes ?? '').startsWith('extra_slots:')) {
      // Achat de publications supplémentaires (500 FCFA/slot/mois) — activer les slots.
      await subscriptionsService.activatePurchasedSlots(tx.id).catch((err) =>
        logger.warn('Failed to activate purchased slots', err),
      );
      logger.info(`Extra publication slots activated: txId=${tx.id}`);
    } else {
      // Changement de formule payant initié depuis l'espace pro : on applique le plan
      // une fois le paiement validé (les renouvellements automatiques sont gérés par le cron).
      await subscriptionsService.applyPaidPlanChange(tx.id).catch((err) =>
        logger.warn('Failed to apply paid plan change', err),
      );
      logger.info(`Subscription plan change applied: txId=${tx.id}`);
    }
  }

  if (tx.type === 'market_report_purchase') {
    analyticsService.generateMarketReport(tx.id).catch((err) =>
      logger.warn('Failed to generate market report', err),
    );
    logger.info(`Market report generation triggered: txId=${tx.id}`);
  }

  logger.info(`Paiement réussi traité : type=${tx.type}, tx=${tx.id}`);
}

// Applique un paiement échoué/refusé de manière idempotente : transaction,
// annulation de la réservation et notifications.
export async function processFailedPayment(
  tx: Transaction,
  data?: Record<string, unknown>,
): Promise<void> {
  if (tx.status === 'failed') {
    logger.info(`Échec de paiement déjà traité : tx=${tx.id}`);
    return;
  }

  await prisma.transaction.update({
    where: { id: tx.id },
    data: {
      status: 'failed',
      webhookReceived: data ? true : tx.webhookReceived,
      ...(data ? { webhookPayload: data as never } : {}),
    },
  });

  if (tx.bookingId) {
    // Ne pas écraser une réservation déjà confirmée/annulée
    const booking = await prisma.booking.findUnique({
      where: { id: tx.bookingId },
      select: { status: true, paymentOption: true },
    });
    // Une réservation « 100 % sur place » n'est jamais annulée par un échec de paiement en ligne
    if (booking && booking.status === 'pending_payment' && booking.paymentOption !== 'zero_online') {
      const bookingId = tx.bookingId;
      // Annulation + restitution du crédit portefeuille et du code promo prélevés
      // à la création, dans la même transaction.
      await prisma.$transaction(async (p) => {
        await p.booking.update({
          where: { id: bookingId },
          data: {
            status: 'cancelled_by_client',
            cancelledAt: new Date(),
            cancellationReason: 'Paiement refusé par Genius Pay',
            cancelledBy: 'system',
          },
        });
        await bookingCreditsService.release(bookingId, p);
      });

      await notifyBookingCancelled(tx.bookingId).catch((err) =>
        logger.warn('Failed to send cancellation notifications', err),
      );
    }
  }

  // Abonnement : l'état actuel est conservé (le délai de grâce continue) ; le pro est prévenu.
  // (un lien simplement expiré ou abandonné ne déclenche pas d'alerte : un nouveau lien est envoyé)
  const gpStatus = String((data ?? {})['status'] ?? '');
  if (tx.type === 'subscription_payment' && tx.userId && gpStatus !== 'expired' && gpStatus !== 'cancelled') {
    const planKey = ((tx.notes ?? '').match(/(starter|business|entreprise)/) ?? [])[1];
    const planName = planKey ? planKey.charAt(0).toUpperCase() + planKey.slice(1) : 'Primeo';
    await notificationsService.notify({
      type: 'payment_failed',
      recipientId: tx.userId,
      data: { planName },
    }).catch((err: unknown) => logger.warn('Notification d’échec de paiement d’abonnement échouée', err));
  }

  logger.warn(`Échec de paiement traité : tx=${tx.id}`);
}

// ── Event handlers (webhook) ───────────────────────────────────────────────────

export async function handlePaymentSuccess(data: Record<string, unknown>): Promise<void> {
  const reference = data['reference'] as string | undefined;
  if (!reference) {
    logger.warn('Genius Pay payment.success: missing reference');
    return;
  }

  const tx = await prisma.transaction.findFirst({
    where: { geniusPayTransactionId: reference },
  });

  if (!tx) {
    logger.warn(`Genius Pay payment.success: no transaction found for reference ${reference}`);
    return;
  }

  // Genius Pay envoie le montant en nombre ou en chaîne (« 7000.00 »)
  const rawAmount = Number(data['amount']);
  const paidAmount = Number.isFinite(rawAmount) && rawAmount > 0 ? rawAmount : tx.amount;
  await processSuccessfulPayment(tx, paidAmount, data);
}

export async function handlePaymentFailed(data: Record<string, unknown>): Promise<void> {
  const reference = data['reference'] as string | undefined;
  if (!reference) {
    logger.warn('Genius Pay payment.failed: missing reference');
    return;
  }

  const tx = await prisma.transaction.findFirst({
    where: { geniusPayTransactionId: reference },
  });

  if (!tx) {
    logger.warn(`Genius Pay payment.failed: no transaction found for reference ${reference}`);
    return;
  }

  await processFailedPayment(tx, data);
}

export async function handlePaymentRefunded(data: Record<string, unknown>): Promise<void> {
  const reference = data['reference'] as string | undefined;
  if (!reference) {
    logger.warn('Genius Pay payment.refunded: missing reference');
    return;
  }

  const tx = await prisma.transaction.findFirst({
    where: { geniusPayTransactionId: reference },
  });

  if (!tx) {
    logger.warn(`Genius Pay payment.refunded: no transaction found for reference ${reference}`);
    return;
  }

  await prisma.transaction.update({
    where: { id: tx.id },
    data: { status: 'refunded', webhookReceived: true, webhookPayload: data as never },
  });

  logger.info(`Payment refunded: reference=${reference}`);
}

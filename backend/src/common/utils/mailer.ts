// Client email — API transactionnelle Brevo v3 (HTTP) avec templates HTML locaux.
// N'utilise pas SMTP : la clé API (BREVO_API_KEY) suffit, aucun credential SMTP requis.
import axios from 'axios';
import { brevoConfig } from '../../config/brevo.config';
import { EMAILS, mailboxLabel } from '../../config/emails.config';
import { env } from '../../config/env.config';
import { logger } from './logger';
import { prisma } from '../../database/prisma.service';
import { renderLocalTemplate } from '../email/templates';
// Réexporté pour compatibilité : certains modules historiques importent
// renderLocalTemplate depuis le mailer plutôt que depuis common/email/templates.
export { renderLocalTemplate };
import {
  renderEmail,
  heading,
  greeting,
  paragraph,
  button,
  alertBox,
  codeBlock,
  muted,
  divider,
} from '../email/layout';

interface EmailRecipient {
  email: string;
  name?: string;
}

/** Pièce jointe Brevo : soit une URL publique, soit un contenu base64. */
export interface EmailAttachment {
  url?: string;       // URL publique (Brevo télécharge le fichier)
  content?: string;   // contenu base64
  name: string;       // nom du fichier (ex: Facture-FAC-2026-06-A3F2.pdf)
}

interface SendEmailOptions {
  to: EmailRecipient[];
  subject: string;
  htmlContent?: string;
  templateId?: number;
  params?: Record<string, unknown>;
  attachment?: EmailAttachment[];
  /** Expéditeur spécifique (ex. support@primeo.ci pour les réponses du support). Défaut : EMAIL_FROM (contact@). */
  from?: EmailRecipient;
  /** Adresse de réponse. Défaut : EMAIL_REPLY_TO (contact@) ; omise si identique à l'expéditeur. */
  replyTo?: EmailRecipient;
}


const isPrimeoAddress = (email: string) => {
  const domain = brevoConfig.senderEmail.split('@')[1]?.toLowerCase();
  return !!domain && email.trim().toLowerCase().endsWith(`@${domain}`);
};

// ─── Envoi via l'API transactionnelle Brevo v3 ────────────────────────────────

async function sendViaBrevoApi(
  to: EmailRecipient[],
  subject: string,
  htmlContent: string,
  attachment?: EmailAttachment[],
  from?: EmailRecipient,
  replyTo?: EmailRecipient,
): Promise<string | null> {
  const apiKey = brevoConfig.apiKey;
  if (!apiKey) {
    logger.warn('BREVO_API_KEY absent — email ignoré');
    return null;
  }

  // Brevo refuse (400) une pièce jointe par URL dont le chemin n'a pas d'extension
  // (cas des liens signés /api/downloads/invoice?t=…) : on télécharge le fichier et
  // on le joint en base64. En cas d'échec, l'email part sans pièce jointe (le lien
  // de téléchargement reste dans le corps du message).
  const resolvedAttachment = attachment && attachment.length
    ? (await Promise.all(attachment.map(async (a) => {
        if (a.content || !a.url) return a;
        try {
          const res = await axios.get<ArrayBuffer>(a.url, { responseType: 'arraybuffer', timeout: 15_000 });
          return { name: a.name, content: Buffer.from(res.data).toString('base64') };
        } catch (err) {
          logger.warn(`Pièce jointe ignorée (${a.name}) : téléchargement impossible`, err);
          return null;
        }
      }))).filter((a): a is EmailAttachment => a !== null)
    : undefined;

  const defaultSender = { email: brevoConfig.senderEmail, name: brevoConfig.senderName };
  const reply = replyTo?.email
    ? { email: replyTo.email, name: replyTo.name ?? replyTo.email }
    : { email: brevoConfig.replyTo, name: 'Primeo' };
  // Règle Primeo : l'email part de la boîte qui reçoit les réponses (réclamation@, facturation@…).
  // « Répondre » y mène directement, sans en-tête Reply-To ni ligne « Répondre à » dans Gmail.
  // Un Reply-To externe (visiteur, client — emails internes à l'équipe) garde l'expéditeur
  // Primeo : on ne peut pas envoyer au nom d'une adresse d'un autre domaine.
  const sender = isPrimeoAddress(reply.email)
    ? { email: reply.email, name: replyTo?.name ?? mailboxLabel(reply.email) }
    : from?.email
      ? { email: from.email, name: from.name ?? brevoConfig.senderName }
      : defaultSender;

  const post = (s: { email: string; name: string }) => {
    const sameAsSender = reply.email.trim().toLowerCase() === s.email.trim().toLowerCase();
    return axios.post<{ messageId?: string }>(
      `${brevoConfig.baseUrl}/smtp/email`,
      {
        sender: s,
        ...(sameAsSender ? {} : { replyTo: reply }),
        to: to.map(r => ({ email: r.email, name: r.name ?? r.email })),
        subject,
        htmlContent,
        ...(resolvedAttachment && resolvedAttachment.length ? { attachment: resolvedAttachment } : {}),
      },
      {
        headers: { 'api-key': apiKey, 'Content-Type': 'application/json' },
        timeout: 15_000,
      },
    );
  };

  let res;
  try {
    res = await post(sender);
  } catch (err) {
    // Expéditeur refusé par Brevo (non déclaré) : l'email part quand même, depuis
    // l'expéditeur par défaut avec Reply-To vers la bonne boîte — aucune réponse perdue.
    const status = axios.isAxiosError(err) ? err.response?.status : undefined;
    if (status === 400 && sender.email.toLowerCase() !== defaultSender.email.toLowerCase()) {
      logger.warn(`Expéditeur ${sender.email} refusé par Brevo — envoi depuis ${defaultSender.email}`);
      res = await post(defaultSender);
    } else {
      throw err;
    }
  }
  // Identifiant Brevo : relie les événements du webhook (délivré, ouvert, bounce) au journal
  return res.data?.messageId ?? null;
}

// ─── Habillage systématique aux couleurs de Primeo ─────────────────────────────

/**
 * Garantit que tout email envoyé porte la charte Primeo (logo, bandeau, pied de page
 * avec coordonnées, réseaux et liens légaux). Un contenu déjà mis en page par
 * renderEmail est conservé tel quel ; un contenu HTML simple est enveloppé.
 */
export const PRIMEO_LAYOUT_MARKER = 'x-primeo-layout';

export function ensureBrandedEmail(html: string, subject: string): string {
  // Déjà mis en page par renderEmail (gabarit actuel ou précédent) : on n'enveloppe jamais deux fois
  if (!html || html.includes(PRIMEO_LAYOUT_MARKER) || html.includes('primeo-card')) return html;
  const bodyMatch = html.match(/<body[^>]*>([\s\S]*)<\/body>/i);
  let inner = (bodyMatch ? bodyMatch[1]! : html).replace(/<!DOCTYPE[^>]*>/gi, '').trim();
  // Un titre en tête du contenu devient le titre du bandeau (pas de titre en double)
  let title = subject.replace(/^\[?Primeo\]?\s*[—:-]?\s*/i, '').trim() || 'Primeo';
  const lead = inner.match(/^(?:<div[^>]*>\s*)?<h[1-3][^>]*>([\s\S]*?)<\/h[1-3]>/i);
  if (lead) {
    const text = lead[1]!.replace(/<[^>]+>/g, '').trim();
    if (text && !/^bonjour/i.test(text)) { title = text; inner = inner.replace(lead[0], lead[0].startsWith('<div') ? lead[0].replace(/<h[1-3][\s\S]*$/i, '') : ''); }
  }
  // Signature unique : seulement si le contenu n'en contient pas déjà une
  const signed = /l['’]équipe primeo/i.test(inner);
  return renderEmail({
    title,
    preheader: title,
    body:
      heading(title) +
      `<div class="txt" style="font-family:Arial,Helvetica,sans-serif;font-size:13px;line-height:1.55;color:#333333;">${inner}</div>` +
      (signed ? '' : `<p class="muted" style="margin:12px 0 14px;font-family:Arial,sans-serif;font-size:12.5px;color:#6B7280;">L’équipe Primeo</p>`),
  });
}

// ─── Client bas niveau ────────────────────────────────────────────────────────

export async function sendEmail(options: SendEmailOptions): Promise<void> {
  if (!brevoConfig.apiKey) {
    logger.warn('BREVO_API_KEY absent — email ignoré');
    return;
  }

  let htmlContent = options.htmlContent ?? '';
  let subject = options.subject;

  if (options.templateId) {
    const rendered = renderLocalTemplate(options.templateId, options.params ?? {});
    htmlContent = rendered.html;
    if (!subject) subject = rendered.subject;
  }

  const finalSubject = subject || 'Notification Primeo';
  htmlContent = ensureBrandedEmail(htmlContent, finalSubject);

  for (const recipient of options.to) {
    // Vérifie si l'adresse a déjà bouncé
    try {
      const user = await prisma.user.findUnique({
        where: { email: recipient.email },
        select: { emailBounced: true },
      });
      if (user?.emailBounced) {
        logger.warn(`Email ignoré — bounce : ${recipient.email}`);
        await prisma.emailLog.create({
          data: {
            recipient: recipient.email,
            subject: finalSubject,
            templateId: options.templateId ?? null,
            status: 'failed',
            errorMessage: 'Adresse marquée comme invalide (bounce précédent)',
          },
        });
        continue;
      }
    } catch {
      // Utilisateur externe ou non trouvé — continuer
    }

    let logId: string | null = null;
    try {
      const log = await prisma.emailLog.create({
        data: { recipient: recipient.email, subject: finalSubject, templateId: options.templateId ?? null, status: 'sent' },
      });
      logId = log.id;
    } catch (logErr) {
      logger.warn('emailLog : échec création pre-send', logErr);
    }

    try {
      const messageId = await sendViaBrevoApi([recipient], finalSubject, htmlContent, options.attachment, options.from, options.replyTo);
      logger.debug(`Email Brevo envoyé à ${recipient.email}`);
      if (logId && messageId) {
        await prisma.emailLog.update({ where: { id: logId }, data: { messageId } })
          .catch((updateErr) => logger.warn('emailLog : échec enregistrement messageId', updateErr));
      }
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : String(err);
      logger.error(`Échec envoi email Brevo à ${recipient.email}`, err);

      if (logId) {
        await prisma.emailLog.update({
          where: { id: logId },
          data: { status: 'failed', errorMessage },
        }).catch((updateErr) => logger.warn('emailLog : échec mise à jour status failed', updateErr));
      }

      throw err;
    }
  }
}

export async function sendTemplateEmail(
  to: EmailRecipient[],
  templateId: number,
  params: Record<string, unknown>,
  opts: Pick<SendEmailOptions, 'from' | 'replyTo'> = {},
): Promise<void> {
  return sendEmail({ to, templateId, params, subject: '', ...opts });
}

// ─── Validation au démarrage ──────────────────────────────────────────────────

export async function validateSmtpConnection(): Promise<void> {
  if (!brevoConfig.apiKey) {
    logger.warn('Brevo : BREVO_API_KEY absent — envois email désactivés');
    return;
  }
  try {
    await axios.get(`${brevoConfig.baseUrl}/account`, {
      headers: { 'api-key': brevoConfig.apiKey },
      timeout: 5_000,
    });
    logger.info('Brevo API : connexion vérifiée ✓');
  } catch (err) {
    logger.error('Brevo API : échec de connexion au démarrage', err);
    return;
  }
  await ensureBrevoSenders().catch((err) => logger.warn('Brevo : vérification des expéditeurs impossible', err));
}

/** Boîtes Primeo utilisées comme expéditeur (l'email part de la boîte qui reçoit les réponses). */
export function senderMailboxes(): Array<{ email: string; name: string }> {
  const boxes = [
    EMAILS.from, EMAILS.replyTo, EMAILS.support, EMAILS.reclamation, EMAILS.billing,
    EMAILS.professional, EMAILS.partnership, EMAILS.careers, EMAILS.dpo, EMAILS.legal, EMAILS.press,
  ];
  const seen = new Set<string>();
  return boxes
    .map((e) => e.trim().toLowerCase())
    .filter((e) => isPrimeoAddress(e) && !seen.has(e) && seen.add(e))
    .map((email) => ({ email, name: mailboxLabel(email) }));
}

/**
 * Déclare dans Brevo les expéditeurs manquants (idempotent, au démarrage). L'API Brevo
 * n'accepte que les IP autorisées du compte : l'appel part donc du serveur Primeo.
 */
export async function ensureBrevoSenders(): Promise<string[]> {
  const headers = { 'api-key': brevoConfig.apiKey!, accept: 'application/json', 'content-type': 'application/json' };
  const { data } = await axios.get<{ senders?: Array<{ email: string }> }>(`${brevoConfig.baseUrl}/senders`, { headers, timeout: 10_000 });
  const existing = new Set((data.senders ?? []).map((s) => s.email.toLowerCase()));
  const created: string[] = [];
  for (const box of senderMailboxes()) {
    if (existing.has(box.email)) continue;
    try {
      await axios.post(`${brevoConfig.baseUrl}/senders`, box, { headers, timeout: 10_000 });
      created.push(box.email);
      logger.info(`Brevo : expéditeur déclaré — ${box.name} <${box.email}>`);
    } catch (err) {
      logger.warn(`Brevo : déclaration de l'expéditeur ${box.email} impossible`, err);
    }
  }
  if (!created.length) logger.info('Brevo : tous les expéditeurs Primeo sont déclarés ✓');
  return created;
}

// ─── Emails métier ────────────────────────────────────────────────────────────

export async function sendPasswordResetEmail(opts: {
  to: EmailRecipient[];
  firstName: string;
  resetUrl: string;
  expiresInMinutes: number;
}): Promise<void> {
  const html = renderEmail({
    title: 'Réinitialisation de mot de passe',
    accent: 'primary',
    preheader: 'Réinitialisez votre mot de passe Primeo.',
    body:
      heading('🔑 Réinitialisation de mot de passe') +
      greeting(opts.firstName) +
      paragraph(
        'Nous avons reçu une demande de réinitialisation de mot de passe pour votre compte Primeo. Cliquez sur le bouton ci-dessous pour en créer un nouveau.',
      ) +
      button(opts.resetUrl, 'Réinitialiser mon mot de passe', 'primary') +
      muted(`⏱ Ce lien est valable <strong>${opts.expiresInMinutes} minutes</strong>. Si vous n'êtes pas à l'origine de cette demande, ignorez cet email — votre mot de passe restera inchangé.`) +
      divider() +
      muted(`Le bouton ne fonctionne pas ? Copiez ce lien : <a href="${opts.resetUrl}" style="color:#0055FF;word-break:break-all;">${opts.resetUrl}</a>`),
  });

  await sendEmail({
    to: opts.to,
    subject: 'Réinitialisation de votre mot de passe Primeo',
    htmlContent: html,
  });
}

// Code OTP de vérification (inscription professionnelle) — envoyé par email
// car le canal SMS (Orange) n'est pas encore configuré.
export async function sendOtpEmail(opts: {
  to: EmailRecipient[];
  firstName: string;
  code: string;
  expiresInMinutes: number;
}): Promise<void> {
  const html = renderEmail({
    title: 'Code de vérification Primeo',
    accent: 'primary',
    preheader: `Votre code de vérification Primeo : ${opts.code}`,
    body:
      heading('🔐 Vérification de votre compte') +
      greeting(opts.firstName) +
      paragraph('Voici votre code de vérification pour activer votre compte professionnel Primeo :') +
      `<div style="text-align:center;margin:12px 0 14px;">
         <span style="display:inline-block;font-size:26px;font-weight:800;letter-spacing:6px;color:#0055FF;background:#EFF4FF;border:1px solid #D6E2FF;border-radius:10px;padding:10px 18px;">${opts.code}</span>
       </div>` +
      muted(`⏱ Ce code est valable <strong>${opts.expiresInMinutes} minutes</strong>. Si vous n'êtes pas à l'origine de cette demande, ignorez cet email.`),
  });

  await sendEmail({
    to: opts.to,
    subject: 'Votre code de vérification Primeo',
    htmlContent: html,
  });
}

export async function sendWelcomeEmail(opts: {
  to: EmailRecipient[];
  firstName: string;
  isClient: boolean;
}): Promise<void> {
  const templateId = opts.isClient
    ? brevoConfig.templates.welcomeClient
    : brevoConfig.templates.welcomeProfessional;

  await sendTemplateEmail(opts.to, templateId, {
    firstName: opts.firstName,
    appUrl: 'https://primeo.ci',
  });
}

export async function sendBookingConfirmationEmail(opts: {
  to: EmailRecipient[];
  firstName: string;
  bookingId: string;
  propertyTitle: string;
  startDate: string;
  endDate: string;
  totalAmount: number;
  amountPaid?: number;
  balanceDue?: number;
  guests?: number;
  reservationTime?: string;
  mode?: 'stay' | 'table' | 'interest';
  invoiceUrl?: string;
  /** Itinéraire Google Maps vers le bien (cf. directionsLink) */
  directions?: { directionsUrl: string; directionsLabel: string; address: string } | null;
}): Promise<void> {
  // Les montants sont transmis en valeur numérique : le template les formate
  // (et masque les lignes nulles). On n'inclut payé/solde que s'ils sont > 0.
  const money = (n?: number) => (typeof n === 'number' && n > 0 ? n : undefined);
  await sendTemplateEmail(opts.to, brevoConfig.templates.bookingConfirmation, {
    firstName: opts.firstName,
    bookingId: opts.bookingId,
    propertyTitle: opts.propertyTitle,
    startDate: opts.startDate,
    endDate: opts.endDate,
    totalAmount: opts.totalAmount,
    ...(money(opts.amountPaid) !== undefined ? { amountPaid: opts.amountPaid } : {}),
    ...(money(opts.balanceDue) !== undefined ? { balanceDue: opts.balanceDue } : {}),
    ...(opts.guests ? { guests: opts.guests } : {}),
    ...(opts.reservationTime ? { reservationTime: opts.reservationTime } : {}),
    ...(opts.mode === 'table' || opts.mode === 'interest' ? { mode: opts.mode } : {}),
    ...(opts.directions ?? {}),
    bookingUrl: `${env.FRONTEND_URL ?? 'https://primeo.ci'}/bookings/${opts.bookingId}`,
    invoiceUrl: opts.invoiceUrl ?? '',
  });
}

/**
 * Email dédié « facture » : HTML inline (entièrement contrôlé par le code, donc
 * indépendant des templates Brevo) avec lien de téléchargement ET la facture PDF
 * en pièce jointe. Envoyé à chaque confirmation de réservation.
 */
export async function sendBookingInvoiceEmail(opts: {
  to: EmailRecipient[];
  firstName: string;
  propertyTitle: string;
  invoiceRef: string;
  invoiceUrl: string;
}): Promise<void> {
  if (!opts.invoiceUrl) return;
  const html = renderEmail({
    title: 'Votre facture Primeo',
    accent: 'primary',
    preheader: `Facture ${opts.invoiceRef} — ${opts.propertyTitle}`,
    body:
      heading('🧾 Votre facture est disponible') +
      greeting(opts.firstName) +
      paragraph(
        `Voici votre facture <strong>${opts.invoiceRef}</strong> pour votre réservation ` +
        `« <strong>${opts.propertyTitle}</strong> ». Elle est jointe à cet email (PDF) et ` +
        `téléchargeable via le bouton ci-dessous.`,
      ) +
      button(opts.invoiceUrl, '📄 Télécharger la facture PDF') +
      divider() +
      muted(
        'Vous pouvez retrouver cette facture à tout moment depuis « Mes réservations » ' +
        'dans l\'application Primeo.',
      ),
  });

  await sendEmail({
    to: opts.to,
    subject: `Facture ${opts.invoiceRef} — Primeo`,
    htmlContent: html,
    replyTo: { email: EMAILS.billing, name: 'Primeo Facturation' },
    attachment: [{ url: opts.invoiceUrl, name: `Facture-${opts.invoiceRef}.pdf` }],
  });
}

export async function sendCollaboratorInviteEmail(opts: {
  to: EmailRecipient[];
  inviterName: string;
  businessName: string;
  role: string;
  token: string;
  invitedUserExists: boolean;
}): Promise<void> {
  const roleLabels: Record<string, string> = {
    admin: 'Administrateur (tous les droits)',
    editor: 'Éditeur (modifier les annonces et gérer les réservations)',
    reader: 'Lecteur (consultation uniquement)',
  };
  const roleDisplay = roleLabels[opts.role] ?? opts.role;
  const registerUrl = `${env.FRONTEND_URL ?? 'https://primeo.ci'}/register`;

  const html = renderEmail({
    title: 'Invitation co-gérant Primeo',
    accent: 'primary',
    preheader: `${opts.inviterName} vous invite à co-gérer ${opts.businessName} sur Primeo.`,
    body:
      heading('🤝 Invitation à co-gérer un espace pro') +
      paragraph(
        `<strong>${opts.inviterName}</strong> vous invite à co-gérer l'espace <strong>${opts.businessName}</strong> sur Primeo.`,
      ) +
      alertBox(`<strong>Rôle assigné :</strong> ${roleDisplay}`, 'primary') +
      (!opts.invitedUserExists
        ? paragraph("Vous n'avez pas encore de compte Primeo. Créez-en un d'abord, puis acceptez l'invitation.") +
          button(registerUrl, 'Créer un compte', 'secondary')
        : '') +
      paragraph(
        opts.invitedUserExists
          ? "Connectez-vous à l'application Primeo et acceptez l'invitation avec le code ci-dessous :"
          : "Une fois connecté, acceptez l'invitation avec ce code dans l'application :",
      ) +
      codeBlock(opts.token) +
      muted('Cette invitation expire dans 7 jours.'),
  });

  await sendEmail({
    to: opts.to,
    subject: `${opts.inviterName} vous invite à co-gérer ${opts.businessName} sur Primeo`,
    htmlContent: html,
  });
}

// ─── Email de test (prévisualisation admin) ───────────────────────────────────

/**
 * Envoie un email de test pour un template donné, avec des données d'exemple
 * réalistes. Utilisé par l'endpoint admin de prévisualisation des templates.
 */
export async function sendTestEmail(opts: {
  to: EmailRecipient[];
  templateId: number;
  params?: Record<string, unknown>;
}): Promise<void> {
  const sample: Record<string, unknown> = {
    firstName: 'Awa',
    name: 'Awa Koné',
    clientName: 'Awa Koné',
    senderName: 'Awa Koné',
    refereeName: 'Moussa Diallo',
    propertyTitle: 'Villa Cocody Premium',
    startDate: '15 juillet 2026',
    endDate: '20 juillet 2026',
    reservationTime: '20h00',
    guests: '4',
    totalAmount: 250000,
    amountPaid: 25000,
    balanceDue: 225000,
    amount: 25000,
    rewardAmount: 1000,
    bookingId: 'a1b2c3d4e5f6',
    planName: 'Entreprise',
    nextBillingDate: '14 juillet 2026',
    reason: 'Document illisible — merci de renvoyer une photo nette.',
    rating: 5,
    comment: 'Séjour parfait, accueil chaleureux et logement impeccable !',
    replyText: 'Merci beaucoup pour votre retour, au plaisir de vous accueillir à nouveau !',
    duration: '7 jours',
    expiresAt: '21 juillet 2026 à 23h59',
    contactPhone: '+225 07 00 00 00 00',
    contactEmail: 'awa.kone@example.ci',
    messagePreview: 'Bonjour, le bien est-il toujours disponible ce week-end ?',
    otp: '482913',
    ...opts.params,
  };

  await sendTemplateEmail(opts.to, opts.templateId, sample);
}

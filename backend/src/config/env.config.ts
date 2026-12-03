// Centralised environment validation — fails fast on startup if required vars are missing
import { z } from 'zod';

// Parse cloudinary://api_key:api_secret@cloud_name into its components
function parseCloudinaryUrl(raw: string | undefined): { cloudName: string; apiKey: string; apiSecret: string } | null {
  if (!raw) return null;
  try {
    const url = new URL(raw);
    return {
      apiKey: url.username,
      apiSecret: url.password,
      cloudName: url.hostname,
    };
  } catch {
    return null;
  }
}

const envSchema = z.object({
  // Server
  NODE_ENV: z.enum(['development', 'test', 'staging', 'production']).default('development'),
  PORT: z.coerce.number().default(4000),

  // Nombre de proxys de confiance devant l'API (Express « trust proxy »).
  // Détermine req.ip, donc la clé du rate limiting : trop bas, tous les clients
  // partagent l'IP du proxy ; trop haut, un client peut usurper son IP via
  // X-Forwarded-For. 1 = un proxy (cas de Render). Vérifiable une fois déployé
  // avec GET /api/admin/client-ip (doit renvoyer votre IP publique).
  TRUST_PROXY: z.coerce.number().int().min(0).max(10).default(1),

  // Database (Supabase PostgreSQL)
  DATABASE_URL: z.string().min(1),
  DIRECT_URL: z.string().min(1).optional(),

  // App URLs
  PUBLIC_URL: z.string().url().default('http://localhost:4000'),
  BACKEND_URL: z.string().url().default('http://localhost:4000'),
  FRONTEND_URL: z.string().url().optional(),

  // Supabase Auth
  SUPABASE_URL: z.string().url(),
  SUPABASE_ANON_KEY: z.string().min(1),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(1),
  // Clé « secret » (sb_secret_…) : facultative. Avec l'option « IP Address Forwarding » activée
  // dans Supabase, elle permet de transmettre l'IP réelle de l'utilisateur (sb-forwarded-for).
  SUPABASE_SECRET_KEY: z.string().min(1).optional(),

  // Admin seed
  ADMIN_EMAIL: z.string().email().optional(),
  // Adresses professionnelles (voir config/emails.config.ts — valeurs par défaut @primeo.ci)
  EMAIL_FROM: z.string().email().optional(),
  EMAIL_FROM_NAME: z.string().optional(),
  EMAIL_REPLY_TO: z.string().email().optional(),
  EMAIL_SUPPORT_FROM: z.string().email().optional(),
  SUPPORT_EMAIL: z.string().email().optional(),
  CONTACT_EMAIL: z.string().email().optional(),
  RECLAMATION_EMAIL: z.string().email().optional(),
  LEGAL_EMAIL: z.string().email().optional(),
  DPO_EMAIL: z.string().email().optional(),
  PRESS_EMAIL: z.string().email().optional(),
  PARTNERSHIP_EMAIL: z.string().email().optional(),
  CAREERS_EMAIL: z.string().email().optional(),
  BILLING_EMAIL: z.string().email().optional(),
  SECURITY_EMAIL: z.string().email().optional(),
  DIRECTION_EMAIL: z.string().email().optional(),
  PROFESSIONAL_EMAIL: z.string().email().optional(),
  INVESTOR_EMAIL: z.string().email().optional(),
  ADMIN_PASSWORD: z.string().optional(),
  ALLOW_DEV_ADMIN_SEED: z.string().transform(v => v === 'true').default('false'),
  // Destinataires des rapports admin (emails séparés par des virgules).
  // À défaut, on retombe sur ADMIN_EMAIL.
  ADMIN_EMAILS: z.string().optional(),

  // OTP bypass — set to "true" to skip SMS/OTP check (testing only, never in real production)
  SKIP_OTP_VERIFICATION: z.string().transform(v => v === 'true').default('false'),

  // Mode maintenance — force le 503 sur toute l'API dès le démarrage (la bascule
  // à chaud se fait via platform_config['maintenance_mode'], endpoint admin)
  MAINTENANCE_MODE: z.string().transform(v => v === 'true').default('false'),

  // Cookies
  COOKIE_SECURE: z.string().transform(v => v === 'true').default('true'),
  COOKIE_SAMESITE: z.enum(['strict', 'lax', 'none']).default('none'),
  COOKIE_DOMAIN: z.string().optional(),

  // Genius Pay
  GENIUS_PAY_API_KEY: z.string().optional(),
  GENIUS_PAY_SECRET_API_KEY: z.string().optional(),
  GENIUS_PAY_WEBHOOK_SECRET: z.string().optional(),
  GENIUS_PAY_API_URL: z.string().url().optional(),

  // Brevo (email)
  BREVO_API_KEY: z.string().optional(),
  BREVO_SMTP_HOST: z.string().optional(),
  BREVO_SMTP_PORT: z.coerce.number().optional(),
  BREVO_SMTP_USER: z.string().optional(),
  BREVO_SMTP_PASS: z.string().optional(),
  BREVO_WEBHOOK_SECRET: z.string().optional(),
  // Logo officiel affiché dans les emails transactionnels (URL Cloudinary)
  EMAIL_LOGO_URL: z.string().optional(),

  // OneSignal (push notifications)
  ONESIGNAL_APP_ID: z.string().optional(),
  ONESIGNAL_REST_API_KEY: z.string().optional(),
  // Shared secret for verifying X-OneSignal-Signature on incoming webhook events.
  // Configure the same value in the OneSignal dashboard under Webhooks → Headers.
  ONESIGNAL_WEBHOOK_SECRET: z.string().optional(),

  // Orange SMS (OTP)
  ORANGE_CLIENT_ID: z.string().optional(),
  ORANGE_CLIENT_SECRET: z.string().optional(),
  ORANGE_SENDER: z.string().optional(),
  // Secret partagé pour vérifier les callbacks de livraison Orange (callbackData)
  ORANGE_WEBHOOK_SECRET: z.string().optional(),

  // Cloudinary (media) — soit via CLOUDINARY_URL (cloudinary://key:secret@cloud),
  // soit via les 3 variables séparées ci-dessous (prioritaires si présentes).
  CLOUDINARY_URL: z.string().optional(),
  CLOUDINARY_CLOUD_NAME: z.string().optional(),
  CLOUDINARY_API_KEY: z.string().optional(),
  CLOUDINARY_API_SECRET: z.string().optional(),

  // Norasend — canaux WhatsApp Business et Telegram (envois et diffusions admin)
  NORASEND_API_KEY: z.string().optional(),
  NORASEND_API_URL: z.string().url().default('https://api.norasend.com'),
  // Schéma d'authentification : « bearer » (Authorization: Bearer <clé>) ou
  // « x-api-key » (en-tête X-Api-Key) — Norasend accepte les deux.
  NORASEND_AUTH_SCHEME: z.enum(['bearer', 'x-api-key']).default('bearer'),

  // Geoapify (maps)
  GEOAPIFY_API_KEY: z.string().optional(),
  GEOAPIFY_URL: z.string().optional(),

  // Google Analytics 4 du site vitrine et du site légal (ID de mesure public « G-XXXXXXX »).
  // Transmis aux sites par /website/public-config ; chargé uniquement après consentement cookies.
  GA4_MEASUREMENT_ID: z.string().regex(/^G-[A-Z0-9]+$/, 'Format attendu : G-XXXXXXXXXX').optional(),

  // Upstash Redis (rate limiting, caching)
  UPSTASH_REDIS_REST_URL: z.string().url().optional(),
  UPSTASH_REDIS_REST_TOKEN: z.string().optional(),
  // Limite globale de requêtes par minute et par IP (réseaux mobiles : beaucoup
  // d'utilisateurs partagent la même IP publique). 300 par défaut.
  RATE_LIMIT_GLOBAL_MAX: z.coerce.number().int().min(10).max(10_000).default(300),
  REDIS_URL: z.string().optional(),
  // Set to "true" on multi-instance deployments to enable Socket.io Redis adapter
  SOCKET_IO_REDIS_ENABLED: z.coerce.boolean().default(false),

  // ExchangeRate API (currency conversion)
  EXCHANGERATE_API_KEY: z.string().optional(),
  EXCHANGERATE_BASE_CURRENCY: z.string().default('XOF'),

  // CORS — comma-separated list of allowed origins; supports wildcards (*.netlify.app)
  // Production origins: vitrine (primeo.ci), admin + all Render services (*.onrender.com)
  CORS_ORIGINS: z.string().default('http://localhost:3001,http://localhost:3000,http://localhost:5173,https://primeo.ci,https://www.primeo.ci,*.onrender.com,*.netlify.app,*.vercel.app'),

  // Sentry (error tracking — backend)
  SENTRY_DSN: z.string().url().optional(),

  // Logtail / Better Stack (centralised structured logs)
  LOGTAIL_SOURCE_TOKEN: z.string().optional(),

  // Slack (ops alerts — high error rate, service outage)
  SLACK_WEBHOOK_URL: z.string().url().optional(),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error('❌ Invalid environment variables:');
  const errors = parsed.error.flatten().fieldErrors;
  for (const [key, msgs] of Object.entries(errors)) {
    console.error(`  ${key}: ${msgs?.join(', ')}`);
  }
  process.exit(1);
}

export const env = parsed.data;

// ─── Sécurité : le bypass OTP est INTERDIT en production ──────────────────────
// SKIP_OTP_VERIFICATION ne doit jamais court-circuiter la vérification SMS en
// production. Si la variable est positionnée à true en prod, on l'ignore et on
// force la vérification, avec un avertissement bien visible dans les logs.
if (env.NODE_ENV === 'production' && env.SKIP_OTP_VERIFICATION) {
  // eslint-disable-next-line no-console
  console.error(
    '[SÉCURITÉ] SKIP_OTP_VERIFICATION=true est IGNORÉ en production — la vérification OTP est forcée.',
  );
  env.SKIP_OTP_VERIFICATION = false;
}

// Identifiants Cloudinary résolus : on privilégie les 3 variables séparées
// (CLOUDINARY_CLOUD_NAME / API_KEY / API_SECRET) si elles sont toutes définies,
// sinon on retombe sur le parsing de CLOUDINARY_URL. Aucun breaking change pour
// les environnements existants qui utilisent CLOUDINARY_URL (ex. Render).
export const cloudinaryParsed =
  env.CLOUDINARY_CLOUD_NAME && env.CLOUDINARY_API_KEY && env.CLOUDINARY_API_SECRET
    ? { cloudName: env.CLOUDINARY_CLOUD_NAME, apiKey: env.CLOUDINARY_API_KEY, apiSecret: env.CLOUDINARY_API_SECRET }
    : parseCloudinaryUrl(env.CLOUDINARY_URL);

// ─── Audit de configuration au démarrage ──────────────────────────────────────
// Les variables CRITIQUES (DATABASE_URL + Supabase Auth) sont déjà requises par
// le schéma zod ci-dessus : leur absence interrompt le démarrage (process.exit
// plus haut). Les intégrations tierces sont OPTIONNELLES — leur absence ne bloque
// pas le démarrage (les services concernés se dégradent proprement : mailer/push/
// sms renvoient null + log d'avertissement), mais elle est signalée explicitement
// ici pour la visibilité opérationnelle (ex. déploiement Render sans clé Brevo).
interface IntegrationGroup {
  name: string;
  vars: string[];
}

const OPTIONAL_INTEGRATIONS: IntegrationGroup[] = [
  { name: 'Genius Pay — paiements en ligne',    vars: ['GENIUS_PAY_API_KEY', 'GENIUS_PAY_SECRET_API_KEY', 'GENIUS_PAY_API_URL'] },
  { name: 'Genius Pay — vérification webhook',  vars: ['GENIUS_PAY_WEBHOOK_SECRET'] },
  { name: 'Brevo — emails transactionnels',     vars: ['BREVO_API_KEY'] },
  { name: 'OneSignal — notifications push',     vars: ['ONESIGNAL_APP_ID', 'ONESIGNAL_REST_API_KEY'] },
  { name: 'Orange — SMS (facultatif)',                vars: ['ORANGE_CLIENT_ID', 'ORANGE_CLIENT_SECRET', 'ORANGE_SENDER'] },
  // Cloudinary est vérifié séparément (cf. cloudinaryParsed) car il accepte deux
  // formes de configuration (CLOUDINARY_URL OU les 3 variables séparées).
  { name: 'Geoapify — géolocalisation',         vars: ['GEOAPIFY_API_KEY'] },
  { name: 'Norasend — WhatsApp / Telegram',      vars: ['NORASEND_API_KEY'] },
  { name: 'Upstash Redis — cache / rate-limit', vars: ['UPSTASH_REDIS_REST_URL', 'UPSTASH_REDIS_REST_TOKEN'] },
];

/**
 * Signale au démarrage les intégrations tierces dont la configuration est
 * incomplète. N'INTERROMPT JAMAIS le démarrage : la fonctionnalité concernée est
 * simplement désactivée/dégradée. À appeler une fois au bootstrap (main.ts).
 */
export function reportEnvReadiness(): void {
  const incomplete: string[] = [];
  for (const group of OPTIONAL_INTEGRATIONS) {
    const missing = group.vars.filter((v) => {
      const val = process.env[v];
      return val === undefined || val.trim() === '';
    });
    if (missing.length > 0) {
      incomplete.push(`  • ${group.name} — variable(s) manquante(s) : ${missing.join(', ')}`);
    }
  }

  // Cloudinary : OK si les 3 variables séparées OU CLOUDINARY_URL sont fournies.
  if (!cloudinaryParsed) {
    incomplete.push('  • Cloudinary — stockage médias — variable(s) manquante(s) : CLOUDINARY_CLOUD_NAME + CLOUDINARY_API_KEY + CLOUDINARY_API_SECRET (ou CLOUDINARY_URL)');
  }

  if (incomplete.length === 0) {
    // eslint-disable-next-line no-console
    console.info('[CONFIG] Toutes les intégrations tierces sont configurées.');
    return;
  }

  const body =
    '[CONFIG] Intégrations tierces incomplètes — démarrage NON bloqué, fonctionnalité dégradée :\n' +
    incomplete.join('\n');

  // En production, on remonte au niveau erreur (visible dans Sentry/Logtail) sans
  // pour autant arrêter le service ; en dev/staging, simple avertissement.
  // eslint-disable-next-line no-console
  if (env.NODE_ENV === 'production') console.error(body);
  // eslint-disable-next-line no-console
  else console.warn(body);
}

export type Env = typeof env;

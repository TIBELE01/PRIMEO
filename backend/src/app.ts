// Express application factory — registers all middleware and routes
import './common/utils/bigint-json';
import { readableZodMessage } from './common/validators/zod-fr';
import { requestContextMiddleware } from './common/context/request-context';
import express, { Application, Request, Response } from 'express';
import * as Sentry from '@sentry/node';
import { applyHelmet } from './common/middleware/helmet.middleware';
import { applyCors } from './common/middleware/cors.middleware';
import { applyCompression } from './common/middleware/compression.middleware';
import { applyLogger } from './common/middleware/logger.middleware';
import { applyRateLimit } from './common/middleware/rate-limit.middleware';
import { applyRawBody } from './common/middleware/raw-body.middleware';
import { applyRequestId } from './common/middleware/request-id.middleware';
import { maintenanceGate, getMaintenanceState } from './common/middleware/maintenance.middleware';
import { handleHttpError, HttpError } from './common/handlers/http-error.handler';
import { handlePrismaError } from './common/handlers/prisma-error.handler';
import { errorAlertMiddleware, isExpectedError } from './common/middleware/error-alert.middleware';
import { healthRouter } from './modules/health/health.router';
import { env } from './config/env.config';
import swaggerUi from 'swagger-ui-express';
import { swaggerSpec } from './config/swagger.config';

// Module routers
import { authRouter } from './modules/auth/auth.router';
import { usersRouter } from './modules/users/users.router';
import { propertiesRouter } from './modules/properties/properties.router';
import { bookingsRouter } from './modules/bookings/bookings.router';
import { paymentsRouter } from './modules/payments/payments.router';
import { availabilitiesRouter } from './modules/availabilities/availabilities.router';
import { reviewsRouter } from './modules/reviews/reviews.router';
import { messagesRouter } from './modules/messaging/messaging.router';
import { notificationsRouter } from './modules/notifications/notifications.router';
import { subscriptionsRouter } from './modules/subscriptions/subscriptions.router';
import { renewalLinkRouter } from './modules/subscriptions/renewal-link.router';
import { professionalRouter } from './modules/professional/professional.router';
import { adminRouter } from './modules/admin/admin.router';
import { adminAuthRouter } from './modules/admin/admin-auth.router';
import { boostsRouter } from './modules/boosts/boosts.router';
import { disputesRouter } from './modules/disputes/disputes.router';
import { analyticsRouter } from './modules/analytics/analytics.router';
import { favoritesRouter } from './modules/favorites/favorites.router';
import { mediaRouter } from './modules/media/media.router';
import { promosRouter } from './modules/promos/promos.router';
import { referralsRouter } from './modules/referrals/referrals.router';
import { supportRouter } from './modules/support/support.router';
import { webhooksRouter } from './modules/webhooks/webhooks.router';
import { currenciesRouter } from './modules/currencies/currencies.router';
import { clientRatingsRouter } from './modules/client-ratings/client-ratings.router';
import { collaboratorsRouter } from './modules/collaborators/collaborators.router';
import { websiteRouter } from './modules/website/website.router';
import { foodOrdersRouter } from './modules/restaurant/food-orders.router';
import { featureFlagsRouter } from './modules/feature-flags/feature-flags.router';
import { exportsRouter } from './modules/exports/exports.router';
import { downloadsRouter } from './modules/downloads/downloads.router';
import { restaurantMeRouter } from './modules/restaurant/restaurant-me.router';
import { payoutsRouter } from './modules/payouts/payouts.router';
import { transactionFeesRouter } from './modules/transaction-fees/transaction-fees.router';
import { walletsRouter } from './modules/wallets/wallets.router';
import { sectorsConfigRouter } from './modules/sectors/sectors.router';
import { ZodError } from 'zod';

export function createApp(): Application {
  const app = express();

  // Derrière le proxy de l'hébergeur, req.ip doit refléter le client réel et non
  // l'adresse du proxy : sinon tous les utilisateurs partagent un seul quota de
  // rate limiting. Le nombre de sauts de confiance est borné (jamais `true`),
  // pour qu'un client ne puisse pas choisir son IP via X-Forwarded-For.
  app.set('trust proxy', env.TRUST_PROXY ?? 1);

  // Request ID first so all subsequent middleware/logs can reference it
  applyRequestId(app);
  // IP réelle du client accessible partout (transmise à Supabase Auth)
  app.use(requestContextMiddleware);

  // Security & transport middlewares
  applyHelmet(app);
  applyCors(app);
  applyCompression(app);
  applyLogger(app);

  // Raw body must be parsed before JSON for webhook signature verification
  applyRawBody(app);
  app.use(express.json({ limit: '10mb' }));
  app.use(express.urlencoded({ extended: true }));

  // Global rate limiting (tighter limits applied per-route for auth endpoints)
  applyRateLimit(app);

  // Static assets (error pages, public files)
  app.use(express.static('public'));

  // Root liveness probe
  app.get('/', (_req: Request, res: Response) => {
    res.json({ success: true, message: 'Primeo API is running', environment: env.NODE_ENV });
  });

  // Health / readiness checks — no auth required
  // GET /api/health       → fast liveness (used by load balancers)
  // GET /api/health/ready → full readiness (DB, Redis, Genius Pay, Brevo)
  app.use('/api/health', healthRouter);

  // Maintenance status — public, consumed by mobile app and vitrine
  app.get('/api/maintenance', async (_req: Request, res: Response) => {
    const state = await getMaintenanceState();
    res.json(state);
  });

  // Maintenance gate: 503 on all API routes when mode is active
  // (exempt: health, maintenance, admin, docs, webhooks)
  app.use(maintenanceGate);

  // Documentation OpenAPI (Swagger UI) : elle détaille tout le modèle économique (formules, boosts,
  // tarifs) ; elle n'est donc plus publique en production (activable via ENABLE_API_DOCS=true).
  if (process.env['NODE_ENV'] !== 'production' || process.env['ENABLE_API_DOCS'] === 'true') {
    app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(swaggerSpec, { customSiteTitle: 'Primeo API — Docs' }));
    // Spécification brute (utile pour la génération de clients)
    app.get('/api-docs.json', (_req: Request, res: Response) => {
      res.json(swaggerSpec);
    });
  }

  // API routes
  app.use('/api/auth', authRouter);
  app.use('/api/users', usersRouter);
  app.use('/api/properties', propertiesRouter);
  app.use('/api/bookings', bookingsRouter);
  app.use('/api/payments', paymentsRouter);
  app.use('/api/availabilities', availabilitiesRouter);
  app.use('/api/reviews', reviewsRouter);
  app.use('/api/messages', messagesRouter);
  app.use('/api/notifications', notificationsRouter);
  // Lien public des emails de renouvellement (jeton signé, sans session)
  app.use('/api/subscription-renewal', renewalLinkRouter);
  app.use('/api/subscriptions', subscriptionsRouter);
  app.use('/api/professional', professionalRouter);
  app.use('/api/admin/auth', adminAuthRouter); // public admin auth — must precede protected admin router
  app.use('/api/admin', adminRouter);
  app.use('/api/boosts', boostsRouter);
  app.use('/api/disputes', disputesRouter);
  app.use('/api/analytics', analyticsRouter);
  app.use('/api/favorites', favoritesRouter);
  app.use('/api/media', mediaRouter);
  app.use('/api/promos', promosRouter);
  app.use('/api/referrals', referralsRouter);
  app.use('/api/support', supportRouter);
  app.use('/api/webhooks', webhooksRouter);
  app.use('/api/currencies', currenciesRouter);
  app.use('/api/client-ratings', clientRatingsRouter);
  app.use('/api/collaborators', collaboratorsRouter);
  app.use('/api/website', websiteRouter);
  app.use('/api/food-orders', foodOrdersRouter);
  app.use('/api/feature-flags', featureFlagsRouter);
  app.use('/api/exports', exportsRouter);
  app.use('/api/restaurant', restaurantMeRouter); // compte = 1 restaurant (ID auto-résolu)
  app.use('/api/downloads', downloadsRouter);
  app.use('/api/payouts', payoutsRouter);
  app.use('/api/transaction-fees', transactionFeesRouter);
  app.use('/api/wallet', walletsRouter);
  app.use('/api/config', sectorsConfigRouter); // secteurs activés (cartes de l'accueil)

  // Route d'API inconnue : réponse JSON en français (au lieu de la page HTML « Cannot GET » d'Express)
  app.use('/api', (_req: express.Request, res: express.Response) => {
    res.status(404).json({ error: 'Ressource introuvable' });
  });

  // Validation Zod levée directement dans un contrôleur (`Schema.parse(req.body)`) :
  // c'est une erreur du client (400), pas une panne serveur — convertie AVANT Sentry
  // pour ne pas remonter de fausses erreurs 500.
  app.use((err: Error, _req: express.Request, _res: express.Response, next: express.NextFunction) => {
    if (err instanceof ZodError) {
      return next(new HttpError(400, readableZodMessage(err), err.flatten().fieldErrors));
    }
    next(err);
  });

  // Erreurs Prisma converties en HttpError AVANT Sentry : une donnée mal formée (400),
  // un doublon (409) ou un élément absent (404) ne sont pas des pannes serveur.
  // Les vraies erreurs base (500 / 503) restent remontées à Sentry.
  app.use(handlePrismaError);

  // Sentry error handler — must come AFTER all routes and BEFORE custom error handlers
  if (env.SENTRY_DSN) {
    Sentry.setupExpressErrorHandler(app, {
      shouldHandleError: (error) => !isExpectedError(error),
    });
  }

  // Error rate tracking + Slack alerts — after Sentry, before formatters
  app.use(errorAlertMiddleware);

  // Custom error handler (must be last)
  app.use(handleHttpError);

  return app;
}

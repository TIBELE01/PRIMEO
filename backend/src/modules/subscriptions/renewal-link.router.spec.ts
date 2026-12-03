// GET /api/subscription-renewal/:token — lien « Payer mon abonnement » des emails
jest.mock('../../config/env.config', () => ({
  env: { SUPABASE_SERVICE_ROLE_KEY: 'cle-de-test', FRONTEND_URL: 'https://app.test', BACKEND_URL: 'https://api.test' },
}));
const prismaMock = {
  subscription: { findUnique: jest.fn() },
  transaction: { findFirst: jest.fn() },
};
jest.mock('../../database/prisma.service', () => ({ prisma: prismaMock }));
const createRenewalCheckout = jest.fn();
jest.mock('../../jobs/subscription.job', () => ({ createRenewalCheckout: (...a: unknown[]) => createRenewalCheckout(...a) }));

import express from 'express';
import request from 'supertest';
import { renewalLinkRouter } from './renewal-link.router';
import { createRenewalToken } from './renewal-link';

const app = express();
app.use('/api/subscription-renewal', renewalLinkRouter);

const token = () => createRenewalToken({ subscriptionId: 'sub_1', planType: 'premium', amount: 15000, issuedAt: Date.now() });
const sub = { id: 'sub_1', userId: 'u1', status: 'grace_period', user: { email: 'pro@test.ci', firstName: 'A', lastName: 'B', phone: '+2250700000000' } };

beforeEach(() => jest.clearAllMocks());

describe('lien de renouvellement', () => {
  it('jeton invalide → 410 « Lien de paiement expiré »', async () => {
    const r = await request(app).get('/api/subscription-renewal/abc.def');
    expect(r.status).toBe(410);
    expect(r.text).toContain('Lien de paiement expiré');
  });

  it('jeton valide → paiement Genius Pay neuf + redirection immédiate', async () => {
    prismaMock.subscription.findUnique.mockResolvedValue(sub);
    prismaMock.transaction.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce(null);
    createRenewalCheckout.mockResolvedValue('https://geniuspay.ci/checkout/MTX-NEUF');
    const r = await request(app).get(`/api/subscription-renewal/${token()}`);
    expect(r.status).toBe(302);
    expect(r.headers.location).toBe('https://geniuspay.ci/checkout/MTX-NEUF');
    expect(r.headers['cache-control']).toBe('no-store');
    expect(createRenewalCheckout).toHaveBeenCalledWith(expect.objectContaining({ id: 'sub_1' }), 'premium', 15000);
  });

  it('page créée il y a moins de 15 min → réutilisée (pas de double paiement)', async () => {
    prismaMock.subscription.findUnique.mockResolvedValue(sub);
    prismaMock.transaction.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce({ checkoutUrl: 'https://geniuspay.ci/checkout/MTX-RECENT' });
    const r = await request(app).get(`/api/subscription-renewal/${token()}`);
    expect(r.headers.location).toBe('https://geniuspay.ci/checkout/MTX-RECENT');
    expect(createRenewalCheckout).not.toHaveBeenCalled();
  });

  it('déjà payé → retour à l\'écran Abonnement', async () => {
    prismaMock.subscription.findUnique.mockResolvedValue(sub);
    prismaMock.transaction.findFirst.mockResolvedValueOnce({ id: 'tx' });
    const r = await request(app).get(`/api/subscription-renewal/${token()}`);
    expect(r.status).toBe(302);
    expect(r.headers.location).toBe('https://app.test/MainTabs/TabSettings/Subscriptions?renewal=paid');
  });

  it('abonnement résilié → 404', async () => {
    prismaMock.subscription.findUnique.mockResolvedValue({ ...sub, status: 'cancelled' });
    const r = await request(app).get(`/api/subscription-renewal/${token()}`);
    expect(r.status).toBe(404);
  });

  it('Genius Pay indisponible → 503 avec message clair', async () => {
    prismaMock.subscription.findUnique.mockResolvedValue(sub);
    prismaMock.transaction.findFirst.mockResolvedValue(null);
    createRenewalCheckout.mockRejectedValue(new Error('timeout'));
    const r = await request(app).get(`/api/subscription-renewal/${token()}`);
    expect(r.status).toBe(503);
    expect(r.text).toContain('Paiement momentanément indisponible');
  });
});

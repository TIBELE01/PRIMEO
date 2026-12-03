jest.mock('../../config/env.config', () => ({
  env: { SUPABASE_SERVICE_ROLE_KEY: 'cle-de-test', FRONTEND_URL: 'https://app.test', BACKEND_URL: 'https://api.test' },
}));

import { createRenewalToken, verifyRenewalToken, renewalLinkUrl, appSubscriptionsUrl } from './renewal-link';

const base = { subscriptionId: 'sub_1', planType: 'premium', amount: 15000, issuedAt: Date.now() };

describe('lien de renouvellement signé', () => {
  it('vérifie un jeton valide et restitue son contenu', () => {
    expect(verifyRenewalToken(createRenewalToken(base))).toEqual(base);
  });

  it('rejette un jeton dont le contenu a été modifié (montant changé)', () => {
    const [, sig] = createRenewalToken(base).split('.');
    const forged = Buffer.from(JSON.stringify(['sub_1', 'premium', 1, base.issuedAt])).toString('base64url');
    expect(verifyRenewalToken(`${forged}.${sig}`)).toBeNull();
  });

  it('rejette un jeton mal formé', () => {
    expect(verifyRenewalToken('')).toBeNull();
    expect(verifyRenewalToken('abc')).toBeNull();
    expect(verifyRenewalToken('abc.def')).toBeNull();
  });

  it('expire après 45 jours, reste valable avant', () => {
    const token = createRenewalToken(base);
    expect(verifyRenewalToken(token, base.issuedAt + 44 * 86_400_000)).not.toBeNull();
    expect(verifyRenewalToken(token, base.issuedAt + 46 * 86_400_000)).toBeNull();
  });

  it('construit les URL API et application', () => {
    expect(renewalLinkUrl(base)).toMatch(/^https:\/\/api\.test\/api\/subscription-renewal\/[\w-]+\.[\w-]+$/);
    expect(appSubscriptionsUrl('?renewal=paid')).toBe('https://app.test/MainTabs/TabSettings/Subscriptions?renewal=paid');
  });
});

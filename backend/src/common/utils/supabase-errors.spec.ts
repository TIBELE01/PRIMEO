import { isSupabaseRateLimited } from './supabase-errors';
import { requestContextMiddleware, getRequestIp } from '../context/request-context';

describe('isSupabaseRateLimited', () => {
  it('reconnaît le 429 de Supabase Auth', () => {
    expect(isSupabaseRateLimited({ status: 429, message: 'Request rate limit reached' })).toBe(true);
    expect(isSupabaseRateLimited({ code: 'over_request_rate_limit' })).toBe(true);
  });
  it('ne confond pas un mauvais mot de passe avec une limite', () => {
    expect(isSupabaseRateLimited({ status: 400, code: 'invalid_credentials', message: 'Invalid login credentials' })).toBe(false);
    expect(isSupabaseRateLimited(null)).toBe(false);
  });
});

describe('contexte de requête', () => {
  it('expose l’IP du client pendant la requête (IPv4 encapsulée normalisée)', (done) => {
    expect(getRequestIp()).toBeUndefined();
    requestContextMiddleware({ ip: '::ffff:41.202.10.7' } as never, {} as never, () => {
      setImmediate(() => { expect(getRequestIp()).toBe('41.202.10.7'); done(); });
    });
  });
});

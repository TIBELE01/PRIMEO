// Supabase clients — admin (service role) and auth (anon) for user-facing operations
import { createClient } from '@supabase/supabase-js';
import { env } from './env.config';
import { getRequestIp } from '../common/context/request-context';

// Admin client — service role key, used for user management and JWT verification
export const supabaseAdmin = createClient(
  env.SUPABASE_URL,
  env.SUPABASE_SERVICE_ROLE_KEY,
  { auth: { autoRefreshToken: false, persistSession: false } },
);

// Les connexions et renouvellements de session passent tous par ce serveur : sans transmission de
// l'IP de l'utilisateur, Supabase applique ses limites (ex. 30 connexions en rafale) à l'IP unique
// du serveur, donc à TOUS les utilisateurs à la fois. Avec une clé secrète (SUPABASE_SECRET_KEY) et
// l'option « IP Address Forwarding » activée dans Supabase, l'IP du client est transmise dans
// l'en-tête `sb-forwarded-for`. Sans clé secrète : comportement inchangé (clé anon, pas d'en-tête).
const forwardingFetch: typeof fetch = (input, init) => {
  const ip = getRequestIp();
  if (!env.SUPABASE_SECRET_KEY || !ip) return fetch(input, init);
  const headers = new Headers(init?.headers);
  headers.set('sb-forwarded-for', ip);
  return fetch(input, { ...init, headers });
};

// Auth client — used for signInWithPassword and refreshSession
export const supabaseAuth = createClient(
  env.SUPABASE_URL,
  env.SUPABASE_SECRET_KEY ?? env.SUPABASE_ANON_KEY,
  { auth: { autoRefreshToken: false, persistSession: false }, global: { fetch: forwardingFetch } },
);

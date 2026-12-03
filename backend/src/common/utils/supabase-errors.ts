// Limite de requêtes Supabase atteinte (HTTP 429 « over_request_rate_limit ») : ce n'est pas un
// mot de passe erroné — on renvoie un 429 explicite au lieu d'« Email ou mot de passe incorrect ».
export function isSupabaseRateLimited(err: unknown): boolean {
  const e = err as { status?: number; code?: string; message?: string } | null;
  return !!e && (e.status === 429 || e.code === 'over_request_rate_limit' || /rate limit/i.test(e.message ?? ''));
}

// Signal temps réel « statistiques modifiées ».
//
// Après chaque écriture en base sur une table qui alimente un tableau de bord
// (réservations, biens, utilisateurs, transactions, avis…), on prévient les
// clients concernés via le canal Socket.io authentifié (/chat) :
//   • la salle `role:admin`        → tableau de bord administrateur
//   • la salle `user:<id>`         → espace personnel du professionnel concerné
//
// Le message ne contient AUCUNE donnée : seulement l'ordre de rafraîchir. Le
// client relit ensuite ses statistiques via l'API, qui applique ses propres
// contrôles d'accès. Les émissions sont regroupées (anti-rebond) pour éviter
// les rafraîchissements en rafale lors d'opérations successives.

export const ADMIN_STATS_ROOM = 'role:admin';
export const STATS_CHANGED_EVENT = 'stats:changed';
const DEBOUNCE_MS = 1500;

interface Emitter {
  to(room: string): { emit(event: string, payload: unknown): unknown };
}

let emitter: Emitter | null = null;
const timers = new Map<string, NodeJS.Timeout>();
const pendingScopes = new Map<string, Set<string>>();

export function setStatsEmitter(e: Emitter | null): void {
  emitter = e;
}

function schedule(room: string, scope: string): void {
  if (!emitter) return;
  let scopes = pendingScopes.get(room);
  if (!scopes) {
    scopes = new Set();
    pendingScopes.set(room, scopes);
  }
  scopes.add(scope);
  if (timers.has(room)) return;
  const t = setTimeout(() => {
    timers.delete(room);
    const s = [...(pendingScopes.get(room) ?? [])];
    pendingScopes.delete(room);
    try {
      emitter?.to(room).emit(STATS_CHANGED_EVENT, { scopes: s, at: new Date().toISOString() });
    } catch {
      // Le temps réel est un confort : un échec d'émission ne doit jamais casser une écriture.
    }
  }, DEBOUNCE_MS);
  t.unref?.();
  timers.set(room, t);
}

/** Prévient l'admin et, le cas échéant, les utilisateurs dont les statistiques changent. */
export function notifyStatsChanged(scope: string, userIds: Array<string | null | undefined> = []): void {
  schedule(ADMIN_STATS_ROOM, scope);
  for (const id of new Set(userIds.filter((x): x is string => typeof x === 'string' && x.length > 0))) {
    schedule(`user:${id}`, scope);
  }
}

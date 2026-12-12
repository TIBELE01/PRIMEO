'use client';
// Rafraîchissement automatique des statistiques admin.
//
// Le backend émet `stats:changed` (canal Socket.io authentifié /chat, salle
// réservée aux administrateurs) après chaque écriture qui modifie un chiffre du
// tableau de bord. Ce signal ne transporte aucune donnée : on invalide simplement
// les requêtes React Query concernées, qui relisent l'API (contrôles d'accès inclus).
//
// Une seule connexion est ouverte pour tout l'onglet, quel que soit le nombre de
// composants abonnés. En cas d'échec du temps réel, les requêtes gardent leur
// rafraîchissement de secours (intervalle + retour sur l'onglet).
import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import Cookies from 'js-cookie';
import { io, Socket } from 'socket.io-client';
import { API_BASE } from '@/lib/api';
import { STORAGE_KEYS } from '@/lib/cookies';

export const LIVE_STATS_QUERY_KEYS = [
  ['admin-dashboard'],
  ['admin-dashboard-advanced'],
] as const;

let socket: Socket | null = null;
let subscribers = 0;
const listeners = new Set<() => void>();

function ensureSocket(): void {
  if (socket) return;
  const token = Cookies.get(STORAGE_KEYS.ACCESS_TOKEN);
  if (!token) return;
  // API_BASE se termine par /api ; le serveur Socket.io est à la racine du domaine.
  const origin = API_BASE.replace(/\/api\/?$/, '');
  socket = io(`${origin}/chat`, {
    auth: { token },
    transports: ['websocket', 'polling'],
    reconnectionAttempts: 10,
    reconnectionDelay: 3000,
  });
  socket.on('stats:changed', () => listeners.forEach((fn) => fn()));
  // À la reconnexion, on relit les chiffres : des changements ont pu être manqués.
  socket.io.on('reconnect', () => listeners.forEach((fn) => fn()));
}

export function useLiveStats(): void {
  const queryClient = useQueryClient();

  useEffect(() => {
    const refresh = () => {
      for (const key of LIVE_STATS_QUERY_KEYS) {
        void queryClient.invalidateQueries({ queryKey: [...key] });
      }
    };
    listeners.add(refresh);
    subscribers += 1;
    ensureSocket();
    return () => {
      listeners.delete(refresh);
      subscribers -= 1;
      if (subscribers <= 0 && socket) {
        socket.disconnect();
        socket = null;
        subscribers = 0;
      }
    };
  }, [queryClient]);
}

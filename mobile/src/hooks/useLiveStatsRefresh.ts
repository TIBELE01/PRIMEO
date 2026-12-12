// Rafraîchissement automatique des statistiques d'un espace professionnel.
//
// Deux déclencheurs, sans rechargement manuel :
//   1. retour sur l'écran (focus) ;
//   2. signal temps réel `stats:changed` émis par l'API après une écriture qui
//      touche les chiffres de ce professionnel (réservation, annonce, avis…).
//      Le signal ne contient aucune donnée : l'écran relit simplement l'API.
// Les appels sont regroupés : au plus un rafraîchissement toutes les 2 secondes.
import { useCallback, useEffect, useRef } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { socketService } from '../services/socket/socketService';

const MIN_INTERVAL_MS = 2000;

export function useLiveStatsRefresh(reload: () => void | Promise<void>): void {
  const reloadRef = useRef(reload);
  reloadRef.current = reload;
  const lastRun = useRef(0);
  const pending = useRef<ReturnType<typeof setTimeout> | null>(null);
  const firstFocus = useRef(true);

  const trigger = useCallback(() => {
    const wait = Math.max(0, lastRun.current + MIN_INTERVAL_MS - Date.now());
    if (pending.current) return;
    pending.current = setTimeout(() => {
      pending.current = null;
      lastRun.current = Date.now();
      void reloadRef.current();
    }, wait);
  }, []);

  // 1. Retour sur l'écran (le premier affichage est géré par l'écran lui-même)
  useFocusEffect(
    useCallback(() => {
      if (firstFocus.current) {
        firstFocus.current = false;
        return;
      }
      trigger();
    }, [trigger]),
  );

  // 2. Signal temps réel
  useEffect(() => {
    let cancelled = false;
    let attached: ReturnType<typeof socketService.getSocket> = null;
    const onChange = () => trigger();
    void socketService.connect().then(() => {
      if (cancelled) return;
      attached = socketService.getSocket();
      attached?.on('stats:changed', onChange);
    });
    return () => {
      cancelled = true;
      attached?.off('stats:changed', onChange);
      if (pending.current) clearTimeout(pending.current);
    };
  }, [trigger]);
}

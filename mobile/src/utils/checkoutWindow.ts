// Ouverture de la page de paiement Genius Pay (boosts, abonnement, publications supplémentaires).
//
// Web : les navigateurs (Safari iOS en particulier) bloquent un window.open appelé APRÈS une
// requête réseau, car le geste de l'utilisateur est « consommé ». On ouvre donc un onglet
// d'attente dès le clic (beginCheckout), puis on y charge le lien une fois reçu de l'API.
// Si l'onglet n'a pas pu s'ouvrir, la page de paiement remplace l'onglet courant.
// Natif : ouverture dans le navigateur du téléphone.
import { Platform, Linking, Alert } from 'react-native';

export interface CheckoutHandle {
  /** Charge la page de paiement (lien Genius Pay tout juste créé par l'API). */
  open: (url: string) => void;
  /** Abandon (erreur, paiement inutile) : ferme l'onglet d'attente. */
  cancel: () => void;
}

const WAITING_HTML = `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Paiement — Primeo</title></head>
<body style="margin:0;font-family:system-ui,Arial,sans-serif;display:flex;min-height:100vh;align-items:center;justify-content:center;background:#F3F4F6;color:#374151">
<p style="font-size:16px">Ouverture de la page de paiement sécurisée…</p></body></html>`;

function openNative(url: string) {
  Linking.openURL(url).catch(() => {
    Alert.alert('Erreur', "Impossible d'ouvrir la page de paiement.");
  });
}

/** À appeler au tout début du gestionnaire de clic, AVANT l'appel à l'API. */
export function beginCheckout(): CheckoutHandle {
  if (Platform.OS !== 'web' || typeof window === 'undefined') {
    return { open: openNative, cancel: () => {} };
  }
  let win: Window | null = null;
  try {
    win = window.open('', '_blank');
    if (win) {
      win.document.write(WAITING_HTML);
      win.document.close();
    }
  } catch {
    win = null;
  }
  return {
    open: (url: string) => {
      if (win && !win.closed) {
        try {
          win.opener = null;
          win.location.replace(url);
          return;
        } catch {
          /* onglet inaccessible : repli ci-dessous */
        }
      }
      window.location.assign(url);
    },
    cancel: () => {
      try { if (win && !win.closed) win.close(); } catch { /* ignoré */ }
    },
  };
}

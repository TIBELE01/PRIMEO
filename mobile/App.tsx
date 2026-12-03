// Application root — providers, session hydration, navigation container
import 'react-native-gesture-handler';
import './src/utils/webAlertPolyfill'; // Alert.alert → modale stylée (web + natif)
import * as Sentry from '@sentry/react-native';
import React, { useEffect, useRef, useState, Component, ReactNode } from 'react';

Sentry.init({
  dsn: process.env['EXPO_PUBLIC_SENTRY_DSN'],
  // Disable in dev to avoid polluting Sentry with local errors
  enabled: !__DEV__ && !!process.env['EXPO_PUBLIC_SENTRY_DSN'],
  environment: process.env['EXPO_PUBLIC_ENV'] ?? (__DEV__ ? 'development' : 'production'),
  tracesSampleRate: 0.1,
  beforeSend(event) {
    // Strip auth tokens from captured request headers
    if (event.request?.headers) {
      delete (event.request.headers as Record<string, unknown>)['Authorization'];
      delete (event.request.headers as Record<string, unknown>)['authorization'];
    }
    return event;
  },
});
import { Platform, View, Text, Alert, TouchableOpacity, ActivityIndicator } from 'react-native';
import { NavigationContainer } from '@react-navigation/native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { StatusBar } from 'expo-status-bar';
import * as SplashScreen from 'expo-splash-screen';
import AsyncStorage from '@react-native-async-storage/async-storage';
import NetInfo from '@react-native-community/netinfo';

import { ThemeProvider, useTheme } from './src/theme/ThemeProvider';
import { AlertHost } from './src/components/ui/AlertHost';
import { RootNavigator } from './src/navigation/RootNavigator';
import { useAuthStore } from './src/store/authStore';
import { useMaintenanceStore } from './src/store/maintenanceStore';
import MaintenanceScreen from './src/screens/common/MaintenanceScreen';
import AnalyticsConsentBanner from './src/components/common/AnalyticsConsentBanner';
import { useCurrencyStore } from './src/store/currencyStore';
import { currenciesApi } from './src/services/api/endpoints/currencies';
import { syncQueue } from './src/services/offline/syncQueue';
import { apiClient } from './src/services/api/client';
import { usePushNotifications } from './src/hooks/usePushNotifications';
import { navigationRef } from './src/navigation/navigationRef';

// Deep-link mapping
// Supabase password-reset redirects to:
//   - native : primeo://reset-password#access_token=xxx&type=recovery
//   - web    : https://app.primeo.ci/reset-password#access_token=xxx&type=recovery
//     (FRONTEND_URL de l'API ; l'ancienne adresse Render reste acceptée pour les liens déjà envoyés)
const WEB_ORIGIN = 'https://app.primeo.ci';
const LEGACY_WEB_ORIGIN = 'https://primeo-mobile-web-xt9o.onrender.com';
const linking = {
  prefixes: ['primeo://', WEB_ORIGIN, LEGACY_WEB_ORIGIN],
  config: {
    screens: {
      PublicTabs: {
        screens: {
          Connexion: {
            screens: {
              ResetPassword: {
                path: 'reset-password',
                parse: {
                  // Token is extracted from the URL fragment in getStateFromPath below
                  recoveryToken: (_: string) => '',
                },
              },
            },
          },
        },
      },
    },
  },
  getStateFromPath(path: string, options?: object) {
    // Supabase appends tokens in fragment or query-string:
    //   /reset-password#access_token=xxx&type=recovery  (native deep link / web initial URL)
    //   /reset-password?access_token=xxx&type=recovery  (query-string variant)
    // On web, React Navigation strips the hash before calling this function in some
    // scenarios, so also read window.location.hash directly as a fallback.
    const webHash =
      typeof window !== 'undefined' ? (window.location.hash ?? '').replace(/^#/, '') : '';
    const [pathPart, fragmentOrQuery] = path.split(/[#?]/);
    const params = new URLSearchParams(fragmentOrQuery || webHash);
    const accessToken = params.get('access_token');
    const type = params.get('type');

    if (pathPart.replace(/^\//, '') === 'reset-password' && accessToken && type === 'recovery') {
      // ResetPassword lives deep in the tree:
      // RootStack → PublicTabs (tab index 2: Connexion) → ConnexionStack → ResetPassword
      // The state must mirror this hierarchy or React Navigation falls back to home.
      return {
        routes: [
          {
            name: 'PublicTabs',
            state: {
              index: 2,
              routes: [
                { name: 'Accueil' },
                { name: 'Recherche' },
                {
                  name: 'Connexion',
                  state: {
                    routes: [{ name: 'ResetPassword', params: { recoveryToken: accessToken } }],
                  },
                },
              ],
            },
          },
        ],
      };
    }

    // Retour de la page de paiement Genius Pay (success_url / error_url) :
    // /bookings/<id>/payment-status → détail de la réservation (statut du paiement à jour).
    const payReturn = pathPart.replace(/^\//, '').match(/^bookings\/([A-Za-z0-9_-]+)\/payment-status\/?$/);
    if (payReturn && useAuthStore.getState().user?.role === 'client') {
      return {
        routes: [{
          name: 'MainTabs',
          state: { routes: [{ name: 'Réservations', state: { index: 1, routes: [{ name: 'MyBookings' }, { name: 'BookingDetail', params: { bookingId: payReturn[1] } }] } }] },
        }],
      };
    }

    // Invitation à laisser un avis (email du lendemain du départ) :
    // /bookings/<id>/review → formulaire d'avis de la réservation (client connecté).
    const reviewLink = pathPart.replace(/^\//, '').match(/^bookings\/([A-Za-z0-9_-]+)\/review\/?$/);
    // Visiteur non connecté : le lien est gardé et rouvert juste après la connexion.
    if (reviewLink && !useAuthStore.getState().user) pendingReviewBookingId = reviewLink[1];
    if (reviewLink && useAuthStore.getState().user?.role === 'client') {
      return {
        routes: [{
          name: 'MainTabs',
          state: { routes: [{ name: 'Réservations', state: { index: 1, routes: [{ name: 'MyBookings' }, { name: 'WriteReview', params: { bookingId: reviewLink[1], propertyId: '' } }] } }] },
        }],
      };
    }

    // Lien de parrainage partagé : /register?ref=CODE → écran d'inscription, code prérempli.
    // Un utilisateur déjà connecté est simplement ramené à son accueil.
    if (pathPart.replace(/^\//, '').toLowerCase() === 'register') {
      const ref = (params.get('ref') ?? '').trim().toUpperCase().slice(0, 12);
      if (useAuthStore.getState().user) return { routes: [{ name: 'MainTabs' }] };
      return {
        routes: [
          {
            name: 'PublicTabs',
            state: {
              index: 2,
              routes: [
                { name: 'Accueil' },
                { name: 'Recherche' },
                {
                  name: 'Connexion',
                  state: {
                    index: 1,
                    routes: [{ name: 'Welcome' }, { name: 'Register', params: ref ? { ref } : {} }],
                  },
                },
              ],
            },
          },
        ],
      };
    }

    // Fallback to default React Navigation linking handler
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { getStateFromPath: defaultParser } = require('@react-navigation/native');
    const parsed = defaultParser(path, options);
    // Web : le bouton « Retour » du navigateur ramène à des adresses de l'état précédent
    // (/Welcome après la connexion, /MainTabs… après la déconnexion) qui n'existent pas dans
    // le navigateur courant — React Navigation plantait (« reading 'routes' »). On retombe
    // alors proprement sur l'accueil du contexte actuel.
    const root = useAuthStore.getState().user ? 'MainTabs' : 'PublicTabs';
    if (parsed && parsed.routes?.length && parsed.routes[0].name === root && parsed.routes[0].state) {
      return parsed;
    }
    // Les écrans de l'application ne sont pas décrits dans `config` : on relit
    // l'adresse générée par React Navigation (/MainTabs/<onglet>/<écran>?params)
    // pour rouvrir le bon onglet et le bon écran après un rechargement ou un
    // lien direct. Les noms inconnus sont ignorés par React Navigation, qui
    // retombe alors sur l'écran initial de l'onglet.
    const segs = pathPart.split('/').filter(Boolean).map((s) => { try { return decodeURIComponent(s); } catch { return s; } });
    if (segs[0] === root && segs.length > 1) {
      const query = new URLSearchParams(fragmentOrQuery ?? '');
      const leafParams: Record<string, string> = {};
      query.forEach((v, k) => { leafParams[k] = v; });
      const names = segs.slice(1, 3); // onglet, puis écran de la pile de l'onglet
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let child: any;
      for (let i = names.length - 1; i >= 0; i--) {
        const isLeaf = i === names.length - 1;
        child = { name: names[i], ...(isLeaf && Object.keys(leafParams).length ? { params: leafParams } : {}), ...(child ? { state: { routes: [child] } } : {}) };
      }
      return { routes: [{ name: root, state: { routes: [child] } }] };
    }
    return { routes: [{ name: root }] };
  },
};

// SplashScreen only makes sense on native — skip it on web to avoid blank screen
if (Platform.OS !== 'web') {
  SplashScreen.preventAutoHideAsync().catch(() => null);
}

// ── Error boundary — catches JS crashes and shows a message instead of blank ──

interface EBState { hasError: boolean; message: string; stack: string; resetKey: number }

// Erreurs de réconciliation DOM (web) : le DOM a été modifié hors de React (traduction
// automatique, extension du navigateur…). Récupérables en ré-affichant l'arbre.
const isRecoverableDomError = (err: Error) =>
  Platform.OS === 'web' && /removeChild|insertBefore|NotFoundError|not a child of this node/i.test(`${err?.name} ${err?.message}`);

class ErrorBoundary extends Component<{ children: ReactNode }, EBState> {
  state: EBState = { hasError: false, message: '', stack: '', resetKey: 0 };
  private recoveries: number[] = [];

  static getDerivedStateFromError(err: Error): Partial<EBState> {
    return { hasError: true, message: err?.message ?? String(err), stack: '' };
  }

  componentDidCatch(err: Error, info: { componentStack?: string | null }) {
    const componentStack = info?.componentStack ?? '';
    try { Sentry.captureException(err, { contexts: { react: { componentStack } } }); } catch { /* Sentry indisponible */ }

    // Récupération automatique (max 3 fois en 30 s pour éviter une boucle)
    if (isRecoverableDomError(err)) {
      const now = Date.now();
      this.recoveries = this.recoveries.filter((t) => now - t < 30_000);
      if (this.recoveries.length < 3) {
        this.recoveries.push(now);
        this.setState((s) => ({ hasError: false, message: '', stack: '', resetKey: s.resetKey + 1 }));
        return;
      }
    }
    this.setState({ stack: componentStack });
  }

  private retry = () => {
    this.recoveries = [];
    this.setState((s) => ({ hasError: false, message: '', stack: '', resetKey: s.resetKey + 1 }));
  };

  render() {
    if (this.state.hasError) {
      return (
        <View style={{ flex: 1, backgroundColor: '#1a1a1a', padding: 20 }}>
          <View style={{ backgroundColor: '#e53e3e', borderRadius: 8, padding: 16, marginTop: 60, marginBottom: 16 }}>
            <Text style={{ color: '#fff', fontWeight: 'bold', fontSize: 16, marginBottom: 4 }}>
              💥 CRASH — copie ce message
            </Text>
            <Text style={{ color: '#fff', fontSize: 13, fontFamily: 'monospace' }}>
              {this.state.message}
            </Text>
          </View>
          <TouchableOpacity
            onPress={this.retry}
            accessibilityRole="button"
            accessibilityLabel="Réessayer"
            style={{ backgroundColor: '#1056E0', borderRadius: 10, paddingVertical: 12, alignItems: 'center', marginBottom: 16 }}
          >
            <Text style={{ color: '#fff', fontWeight: '700', fontSize: 15 }}>Réessayer</Text>
          </TouchableOpacity>
          <View style={{ backgroundColor: '#2d2d2d', borderRadius: 8, padding: 12, flex: 1 }}>
            <Text style={{ color: '#ff9', fontSize: 10, fontFamily: 'monospace' }}>
              {this.state.stack.slice(0, 1200)}
            </Text>
          </View>
        </View>
      );
    }
    // La clé permet de remonter proprement tout l'arbre après une récupération
    return <React.Fragment key={this.state.resetKey}>{this.props.children}</React.Fragment>;
  }
}

/** Formulaire d'avis demandé par un lien d'email avant la connexion (rouvert après) */
let pendingReviewBookingId: string | null = null;

function openPendingReview(): void {
  const bookingId = pendingReviewBookingId;
  if (!bookingId || useAuthStore.getState().user?.role !== 'client' || !navigationRef.isReady()) return;
  pendingReviewBookingId = null;
  (navigationRef as any).navigate('MainTabs', {
    screen: 'Réservations',
    params: { screen: 'WriteReview', params: { bookingId, propertyId: '' } },
  });
}

// ── Inner app ─────────────────────────────────────────────────────────────────

function InnerApp() {
  const { theme } = useTheme();
  const hydrate         = useAuthStore((s) => s.hydrate);
  const isAuthenticated = useAuthStore((s) => !!s.user);
  const setCurrency = useCurrencyStore(s => s.setCurrency);
  const setRates    = useCurrencyStore(s => s.setRates);
  const maintenanceActive  = useMaintenanceStore((s) => s.active);
  const refreshMaintenance = useMaintenanceStore((s) => s.refresh);
  const wasOffline  = useRef(false);

  // Push notification registration + listeners
  usePushNotifications();

  // La navigation n'est montée qu'une fois la session restaurée : sinon, au
  // rechargement d'une page (web), l'adresse est lue alors que l'utilisateur
  // paraît déconnecté, réécrite, et l'écran demandé est perdu (retour à
  // l'accueil / au tableau de bord). Sécurité : 5 s au plus.
  const [sessionReady, setSessionReady] = useState(false);
  useEffect(() => {
    const guard = setTimeout(() => setSessionReady(true), 5000);
    hydrate().finally(() => {
      clearTimeout(guard);
      setSessionReady(true);
      if (Platform.OS !== 'web') {
        SplashScreen.hideAsync().catch(() => null);
      }
    });
    // Vérification du mode maintenance au démarrage (l'intercepteur API couvre
    // ensuite toute bascule en cours de session via les réponses 503)
    refreshMaintenance().catch(() => null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    AsyncStorage.getItem('@primeo_currency')
      .then(v => { if (v) setCurrency(v); })
      .catch(() => null);
    currenciesApi.getRates()
      .then(res => {
        const d = res.data?.data ?? res.data;
        if (d?.rates) setRates(d.rates, d.updatedAt ?? new Date().toISOString());
      })
      .catch(() => null);
  }, [setCurrency, setRates]);

  // Offline queue auto-flush on reconnection
  useEffect(() => {
    const unsubscribe = NetInfo.addEventListener(async (state) => {
      const isConnected = !!(state.isConnected && state.isInternetReachable !== false);

      if (!isConnected) {
        wasOffline.current = true;
        return;
      }

      if (!wasOffline.current) return; // was already online — nothing to flush
      wasOffline.current = false;

      const hasPending = await syncQueue.hasPending().catch(() => false);
      if (!hasPending) return;

      try {
        const { synced, failed } = await syncQueue.flush(apiClient);

        if (synced > 0 && failed === 0) {
          Alert.alert(
            'Synchronisation réussie',
            `${synced} action${synced > 1 ? 's' : ''} synchronisée${synced > 1 ? 's' : ''} avec succès.`,
          );
        } else if (synced > 0 && failed > 0) {
          Alert.alert(
            'Synchronisation partielle',
            `${synced} action${synced > 1 ? 's' : ''} synchronisée${synced > 1 ? 's' : ''}` +
            `, ${failed} en échec (sera réessayé${failed > 1 ? 's' : ''} à la prochaine connexion).`,
          );
        } else if (failed > 0) {
          Alert.alert(
            'Synchronisation échouée',
            `${failed} action${failed > 1 ? 's' : ''} n'ont pas pu être synchronisée${failed > 1 ? 's' : ''}. ` +
            'Elles seront réessayées à la prochaine connexion.',
          );
        }
      } catch (err) {
        console.warn('[SyncQueue] flush error:', err);
      }
    });

    return unsubscribe;
  }, []);

  // The key forces NavigationContainer to fully remount when the user logs
  // in or out.  Without this, React Navigation tries to reuse its internal
  // navigation state when swapping MainTabs ↔ PublicTabs, which causes the
  // navigator to appear frozen (the auth-state change is silently ignored).
  // Mode maintenance : remplace toute l'application par l'écran dédié
  if (maintenanceActive) {
    return <MaintenanceScreen />;
  }

  if (!sessionReady) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.colors.background as string }}>
        <ActivityIndicator size="large" color="#1056E0" />
      </View>
    );
  }

  return (
    <NavigationContainer ref={navigationRef} key={isAuthenticated ? 'main' : 'auth'} linking={linking} onReady={openPendingReview}>
      <StatusBar style={(theme.colors.statusBar as string) === 'light-content' ? 'light' : 'dark'} />
      <RootNavigator />
      {/* Hôte global des modales d'alerte stylées (remplace les dialogues système) */}
      <AlertHost />
      {/* Consentement analytics — affiché une seule fois, au premier lancement */}
      <AnalyticsConsentBanner />
    </NavigationContainer>
  );
}

// ── Root component ────────────────────────────────────────────────────────────

function App() {
  return (
    <ErrorBoundary>
      <GestureHandlerRootView style={{ flex: 1 }}>
        <SafeAreaProvider>
          <ThemeProvider>
            <InnerApp />
          </ThemeProvider>
        </SafeAreaProvider>
      </GestureHandlerRootView>
    </ErrorBoundary>
  );
}

export default Sentry.wrap(App);

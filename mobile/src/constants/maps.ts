// Clé Geoapify (clé publique de navigateur, déjà servie au client) — variable de build prioritaire.
export const GEOAPIFY_KEY =
  process.env.EXPO_PUBLIC_GEOAPIFY_KEY || '45a2f3027d5c444c91b3dd6c1cdd38cd';

export const GEOAPIFY_TILE_URL =
  `https://maps.geoapify.com/v1/tile/osm-bright/{z}/{x}/{y}.png?apiKey=${GEOAPIFY_KEY}`;

/** Centre par défaut (Abidjan) quand aucun point n'est encore placé. */
export const DEFAULT_MAP_CENTER = { latitude: 5.3484, longitude: -4.0166 };

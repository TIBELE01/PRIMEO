// Confidentialité de l'adresse d'un bien.
//
// Le public (recherche, favoris, fiche avant réservation) ne reçoit qu'une zone :
// coordonnées arrondies au centième de degré (≈ 1,1 km, maille fixe — un même bien
// renvoie toujours le même point, on ne peut donc pas le trianguler par appels
// successifs), sans la rue. L'adresse exacte est servie au propriétaire, à l'admin
// et au client dont la réservation est confirmée ou terminée. Les restaurants sont
// des lieux ouverts au public : leur adresse est toujours exacte.

export type LocationPrecision = 'exact' | 'approximate';

/** Rayon (m) du cercle à dessiner autour du point approximatif : couvre toute la maille. */
export const APPROXIMATE_RADIUS_M = 900;

/** Statuts de réservation donnant accès à l'adresse exacte (même règle que le détail de réservation). */
export const EXACT_LOCATION_BOOKING_STATUSES = ['confirmed', 'completed'] as const;

const round2 = (v: unknown): unknown =>
  typeof v === 'number' && Number.isFinite(v) ? Math.round(v * 100) / 100 : v;

/** Quartier affichable : champ `district`, sinon la partie de la rue après la 1re virgule. */
export function publicDistrict(p: { district?: unknown; street?: unknown }): string | null {
  if (typeof p.district === 'string' && p.district.trim()) return p.district.trim();
  if (typeof p.street !== 'string') return null;
  const parts = p.street.split(',').map((s) => s.trim()).filter(Boolean);
  return parts.length > 1 ? parts.slice(1).join(', ') : null;
}

export function isAlwaysExact(p: { propertyType?: unknown }): boolean {
  return p.propertyType === 'restaurant';
}

/** Applique la règle de précision à un bien sérialisé. */
export function applyLocationPrivacy<T extends Record<string, unknown>>(property: T, exact: boolean): T {
  const isExact = exact || isAlwaysExact(property);
  const district = publicDistrict(property);
  if (isExact) {
    return { ...property, district, locationPrecision: 'exact' as LocationPrecision };
  }
  return {
    ...property,
    street: null,
    district,
    latitude: round2(property.latitude),
    longitude: round2(property.longitude),
    locationPrecision: 'approximate' as LocationPrecision,
    approximateRadius: APPROXIMATE_RADIUS_M,
  };
}

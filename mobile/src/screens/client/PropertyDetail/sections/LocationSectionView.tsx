// Section « Localisation » de la fiche : carte interactive (Leaflet + tuiles Geoapify).
// La précision est décidée par l'API (`locationPrecision`) :
//  - approximate : zone (cercle) + quartier et ville, sans la rue — avant réservation ;
//  - exact       : repère + adresse complète — propriétaire, admin, réservation confirmée
//                  ou terminée, et restaurants (lieux ouverts au public).
import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Linking, Platform } from 'react-native';
import { InteractiveMap } from '../../../../components/map/InteractiveMap';

interface Props {
  latitude: number | null;
  longitude: number | null;
  city: string;
  district?: string | null;
  street?: string | null;
  precision?: 'exact' | 'approximate';
  radius?: number | null;
  color?: string;
}

export function LocationSection({
  latitude, longitude, city, district, street, precision = 'approximate', radius, color = '#1056E0',
}: Props) {
  const exact = precision === 'exact';
  const area = [district, city].filter(Boolean).join(', ');
  const hasPoint = typeof latitude === 'number' && typeof longitude === 'number'
    && Number.isFinite(latitude) && Number.isFinite(longitude);

  const openDirections = () => {
    if (!hasPoint) return;
    const url = Platform.OS === 'ios'
      ? `http://maps.apple.com/?daddr=${latitude},${longitude}`
      : `https://www.google.com/maps/dir/?api=1&destination=${latitude},${longitude}`;
    Linking.openURL(url).catch(() => {});
  };

  return (
    <View style={styles.wrap}>
      <Text style={styles.subtitle}>
        {exact
          ? '📍 Adresse exacte'
          : "🔒 Zone approximative — l'adresse exacte est communiquée après confirmation de la réservation"}
      </Text>

      {hasPoint ? (
        <InteractiveMap
          latitude={latitude as number}
          longitude={longitude as number}
          mode={exact ? 'exact' : 'approximate'}
          radius={radius ?? 900}
          color={color}
          height={240}
          accessibilityLabel={exact ? `Carte : ${street ?? area}` : `Carte : zone de ${area || city}`}
        />
      ) : (
        <View style={styles.noMap}>
          <Text style={styles.noMapIcon}>📍</Text>
          <Text style={styles.noMapText}>{area || city}</Text>
          <Text style={styles.noMapSub}>Carte non disponible</Text>
        </View>
      )}

      <View style={styles.footer}>
        <Text style={[styles.footerDot, { color }]}>●</Text>
        <Text style={styles.footerText}>
          {exact && street ? `${street}${street.includes(city) ? '' : `, ${city}`}` : (area || city)}
        </Text>
      </View>

      {exact && hasPoint && (
        <TouchableOpacity onPress={openDirections} style={[styles.dirBtn, { borderColor: color }]} accessibilityRole="link">
          <Text style={[styles.dirText, { color }]}>Itinéraire</Text>
        </TouchableOpacity>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap:       { paddingHorizontal: 16, paddingBottom: 14 },
  subtitle:   { fontSize: 12, color: '#6B7280', marginBottom: 10, lineHeight: 17 },
  footer:     { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 10 },
  footerDot:  { fontSize: 8 },
  footerText: { fontSize: 13, color: '#374151', fontWeight: '500', flex: 1 },
  dirBtn:     { alignSelf: 'flex-start', marginTop: 10, borderWidth: 1, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 6 },
  dirText:    { fontSize: 13, fontWeight: '700' },
  noMap:      { backgroundColor: '#F9FAFB', borderRadius: 14, padding: 24, alignItems: 'center', gap: 4 },
  noMapIcon:  { fontSize: 28 },
  noMapText:  { fontSize: 15, fontWeight: '600', color: '#111827' },
  noMapSub:   { fontSize: 13, color: '#9CA3AF' },
});

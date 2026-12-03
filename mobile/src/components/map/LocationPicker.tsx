// Sélecteur de l'emplacement exact d'un bien (formulaire professionnel).
// 1. « Localiser l'adresse » géocode la rue + ville (Geoapify) et recentre la carte ;
// 2. le professionnel ajuste le repère en touchant la carte ou en le faisant glisser ;
// 3. latitude / longitude restent modifiables à la main (coordonnées relevées sur place).
// Ces coordonnées exactes ne sont montrées aux clients qu'après confirmation d'une réservation.
import React, { useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, StyleSheet, ActivityIndicator } from 'react-native';
import { InteractiveMap } from './InteractiveMap';
import { DEFAULT_MAP_CENTER, GEOAPIFY_KEY } from '../../constants/maps';

interface Props {
  latitude?: number | null;
  longitude?: number | null;
  street?: string;
  city?: string;
  onChange: (latitude: number | undefined, longitude: number | undefined) => void;
  color?: string;
  error?: string;
}

const fmt = (v?: number | null) => (typeof v === 'number' && Number.isFinite(v) ? String(v) : '');
const parse = (v: string): number | undefined => {
  const n = Number(v.replace(',', '.').trim());
  return v.trim() === '' || !Number.isFinite(n) ? undefined : n;
};

export function LocationPicker({ latitude, longitude, street, city, onChange, color = '#1056E0', error }: Props) {
  const hasPoint = typeof latitude === 'number' && typeof longitude === 'number';
  const [latText, setLatText] = useState(fmt(latitude));
  const [lngText, setLngText] = useState(fmt(longitude));
  const [recenter, setRecenter] = useState(0);
  const [busy, setBusy] = useState(false);
  const [info, setInfo] = useState<string | null>(null);

  const setPoint = (lat?: number, lng?: number, moveMap = false) => {
    onChange(lat, lng);
    setLatText(fmt(lat));
    setLngText(fmt(lng));
    if (moveMap) setRecenter((k) => k + 1);
  };

  const locate = async () => {
    const text = [street, city, "Côte d'Ivoire"].filter(Boolean).join(', ');
    if (!street?.trim() && !city?.trim()) { setInfo("Saisissez d'abord la ville et l'adresse."); return; }
    setBusy(true); setInfo(null);
    try {
      const url = `https://api.geoapify.com/v1/geocode/search?text=${encodeURIComponent(text)}`
        + `&filter=countrycode:ci&lang=fr&limit=1&format=json&apiKey=${GEOAPIFY_KEY}`;
      const res = await fetch(url);
      const json = await res.json();
      const r = json?.results?.[0];
      if (r && Number.isFinite(r.lat) && Number.isFinite(r.lon)) {
        setPoint(Math.round(r.lat * 1e6) / 1e6, Math.round(r.lon * 1e6) / 1e6, true);
        setInfo("Adresse trouvée. Ajustez le repère sur l'entrée exacte du bien.");
      } else {
        setInfo("Adresse introuvable : placez le repère directement sur la carte.");
      }
    } catch {
      setInfo('Recherche impossible pour le moment : placez le repère sur la carte.');
    } finally {
      setBusy(false);
    }
  };

  const commitTyped = (latS: string, lngS: string) => {
    const lat = parse(latS); const lng = parse(lngS);
    if (lat !== undefined && lng !== undefined && Math.abs(lat) <= 90 && Math.abs(lng) <= 180) {
      onChange(lat, lng);
      setRecenter((k) => k + 1);
    } else if (latS.trim() === '' && lngS.trim() === '') {
      onChange(undefined, undefined);
    }
  };

  return (
    <View style={styles.wrap}>
      <Text style={styles.label}>Emplacement exact (GPS)</Text>
      <Text style={styles.help}>
        Visible par le client uniquement après confirmation de sa réservation. Avant, la fiche affiche une zone approximative.
      </Text>

      <TouchableOpacity
        style={[styles.locateBtn, { backgroundColor: color }]}
        onPress={locate}
        disabled={busy}
        accessibilityRole="button"
        accessibilityLabel="Localiser l'adresse sur la carte"
      >
        {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.locateText}>📍 Localiser l'adresse</Text>}
      </TouchableOpacity>
      {!!info && <Text style={styles.info}>{info}</Text>}

      <InteractiveMap
        latitude={hasPoint ? (latitude as number) : DEFAULT_MAP_CENTER.latitude}
        longitude={hasPoint ? (longitude as number) : DEFAULT_MAP_CENTER.longitude}
        empty={!hasPoint}
        mode="picker"
        color={color}
        height={260}
        recenterKey={recenter}
        onPick={(lat, lng) => setPoint(lat, lng)}
        accessibilityLabel="Carte : touchez pour placer le bien"
      />

      <View style={styles.row}>
        <View style={styles.col}>
          <Text style={styles.smallLabel}>Latitude</Text>
          <TextInput
            style={styles.input}
            value={latText}
            onChangeText={setLatText}
            onBlur={() => commitTyped(latText, lngText)}
            placeholder="5.3600"
            keyboardType="numbers-and-punctuation"
            accessibilityLabel="Latitude"
          />
        </View>
        <View style={styles.col}>
          <Text style={styles.smallLabel}>Longitude</Text>
          <TextInput
            style={styles.input}
            value={lngText}
            onChangeText={setLngText}
            onBlur={() => commitTyped(latText, lngText)}
            placeholder="-3.9500"
            keyboardType="numbers-and-punctuation"
            accessibilityLabel="Longitude"
          />
        </View>
      </View>
      {!!error && <Text style={styles.error}>{error}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap:       { marginBottom: 16, gap: 8 },
  label:      { fontSize: 14, fontWeight: '700', color: '#111827' },
  help:       { fontSize: 12, color: '#6B7280', lineHeight: 17 },
  locateBtn:  { alignSelf: 'flex-start', borderRadius: 10, paddingHorizontal: 14, paddingVertical: 9, minWidth: 170, alignItems: 'center' },
  locateText: { color: '#fff', fontWeight: '700', fontSize: 13 },
  info:       { fontSize: 12, color: '#374151' },
  row:        { flexDirection: 'row', gap: 10 },
  col:        { flex: 1 },
  smallLabel: { fontSize: 12, color: '#6B7280', marginBottom: 4 },
  input:      { borderWidth: 1, borderColor: '#E5E7EB', borderRadius: 10, paddingHorizontal: 12, paddingVertical: 9, fontSize: 14, color: '#111827', backgroundColor: '#fff' },
  error:      { fontSize: 12, color: '#DC2626' },
});

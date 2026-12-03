import React, { useMemo, useRef } from 'react';
import { View, StyleSheet } from 'react-native';
import { WebView } from 'react-native-webview';
import { buildLeafletHtml, LeafletOptions, MAP_MESSAGE_TYPE } from './leafletHtml';

export interface InteractiveMapProps extends LeafletOptions {
  height?: number;
  onPick?: (latitude: number, longitude: number) => void;
  /** Change cette valeur pour recentrer la carte sur latitude/longitude (picker). */
  recenterKey?: string | number;
  accessibilityLabel?: string;
}

export function InteractiveMap({ height = 240, onPick, recenterKey, accessibilityLabel, ...opts }: InteractiveMapProps) {
  const pickRef = useRef(onPick);
  pickRef.current = onPick;
  const deps = opts.mode === 'picker'
    ? [opts.mode, opts.color, recenterKey]
    : [opts.mode, opts.color, opts.latitude, opts.longitude, opts.radius];
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const html = useMemo(() => buildLeafletHtml(opts), deps);

  return (
    <View style={[styles.wrap, { height }]} accessibilityLabel={accessibilityLabel}>
      <WebView
        originWhitelist={['*']}
        source={{ html, baseUrl: 'https://app.primeo.ci' }}
        javaScriptEnabled
        scrollEnabled={false}
        nestedScrollEnabled
        onMessage={(e) => {
          try {
            const d = JSON.parse(e.nativeEvent.data);
            if (d?.type === MAP_MESSAGE_TYPE && Number.isFinite(d.lat) && Number.isFinite(d.lng)) pickRef.current?.(d.lat, d.lng);
          } catch { /* ignoré */ }
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { borderRadius: 16, overflow: 'hidden', backgroundColor: '#E5E7EB', width: '100%' },
});

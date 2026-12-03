import React, { useEffect, useMemo, useRef } from 'react';
import { View, StyleSheet } from 'react-native';
import { buildLeafletHtml, LeafletOptions, MAP_MESSAGE_TYPE } from './leafletHtml';

export interface InteractiveMapProps extends LeafletOptions {
  height?: number;
  onPick?: (latitude: number, longitude: number) => void;
  /** Change cette valeur pour recentrer la carte sur latitude/longitude (picker). */
  recenterKey?: string | number;
  accessibilityLabel?: string;
}

export function InteractiveMap({ height = 240, onPick, recenterKey, accessibilityLabel, ...opts }: InteractiveMapProps) {
  const frame = useRef<HTMLIFrameElement | null>(null);
  const pickRef = useRef(onPick);
  pickRef.current = onPick;

  // En mode picker, la page n'est reconstruite que sur recentrage explicite (sinon
  // chaque appui rechargerait la carte) ; en lecture, à chaque changement de point.
  const deps = opts.mode === 'picker'
    ? [opts.mode, opts.color, recenterKey]
    : [opts.mode, opts.color, opts.latitude, opts.longitude, opts.radius];
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const html = useMemo(() => buildLeafletHtml(opts), deps);

  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (!frame.current || e.source !== frame.current.contentWindow) return;
      try {
        const d = typeof e.data === 'string' ? JSON.parse(e.data) : e.data;
        if (d?.type === MAP_MESSAGE_TYPE && Number.isFinite(d.lat) && Number.isFinite(d.lng)) pickRef.current?.(d.lat, d.lng);
      } catch { /* message étranger */ }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  return (
    <View style={[styles.wrap, { height }]}>
      {React.createElement('iframe', {
        ref: frame,
        srcDoc: html,
        title: accessibilityLabel ?? 'Carte',
        sandbox: 'allow-scripts',
        style: { border: 0, width: '100%', height: '100%', display: 'block' },
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { borderRadius: 16, overflow: 'hidden', backgroundColor: '#E5E7EB', width: '100%' },
});

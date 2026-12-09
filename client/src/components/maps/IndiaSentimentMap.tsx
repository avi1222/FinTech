import React, { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import { useTheme } from '../../context/ThemeContext';
import { INDIA_STATES_GEOJSON } from '../../data/indiaStatesGeoJson';

function resolveTileConfig(isDark: boolean): { url: string; attribution: string; subdomains?: string } {
  const cartoKey = (import.meta as unknown as { env?: Record<string, string> }).env?.VITE_CARTO_API_KEY;
  if (cartoKey) {
    return {
      url: isDark
        ? `https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png?api_key=${cartoKey}`
        : `https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png?api_key=${cartoKey}`,
      attribution: '&copy; OpenStreetMap contributors &copy; CARTO',
      subdomains: 'abcd',
    };
  }
  return {
    url: isDark
      ? 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}'
      : 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}',
    attribution: '&copy; OpenStreetMap contributors &copy; Esri / CARTO fallback',
  };
}

export interface CitySentimentPoint {
  city: string;
  state: string;
  lat: number;
  lng: number;
  sampleSize: number;
  smallSampleWarning?: boolean;
  avgSentiment: number;
  positiveCount: number;
  neutralCount: number;
  negativeCount: number;
  positivePct?: number;
  neutralPct?: number;
  negativePct?: number;
  hardshipCount: number;
  topReason: string;
  label?: 'Positive' | 'Neutral' | 'Negative' | 'Mixed';
  mood: 'POSITIVE' | 'NEUTRAL' | 'NEGATIVE' | 'MIXED';
  trendDelta30d?: number | null;
}

export function IndiaSentimentMap({
  cities,
  selectedCity,
  onSelectCity,
}: {
  cities: CitySentimentPoint[];
  selectedCity: string | null;
  onSelectCity: (city: CitySentimentPoint) => void;
}) {
  const { theme } = useTheme();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const tileRef = useRef<L.TileLayer | null>(null);
  const vectorRef = useRef<L.GeoJSON | null>(null);
  const layerRef = useRef<L.LayerGroup | null>(null);
  const [vectorFallback, setVectorFallback] = useState(false);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const map = L.map(containerRef.current, {
      center: [20.0, 76.8],
      zoom: 4,
      scrollWheelZoom: false,
    });
    map.fitBounds([
      [9.5, 69.5],
      [29.2, 81.2],
    ]);

    const vectorLayer = L.geoJSON(INDIA_STATES_GEOJSON, {
      style: {
        color: theme === 'dark' ? '#334155' : '#94a3b8',
        weight: 1.2,
        fillColor: theme === 'dark' ? '#0f172a' : '#f1f5f9',
        fillOpacity: 0.25,
      },
    }).addTo(map);
    vectorRef.current = vectorLayer;

    const tileCfg = resolveTileConfig(theme === 'dark');
    const tiles = L.tileLayer(tileCfg.url, {
      ...(tileCfg.subdomains ? { subdomains: tileCfg.subdomains } : {}),
      maxZoom: 18,
      attribution: tileCfg.attribution,
    });

    tiles.on('tileerror', () => {
      setVectorFallback(true);
      vectorLayer.setStyle({
        color: theme === 'dark' ? '#475569' : '#64748b',
        weight: 1.5,
        fillColor: theme === 'dark' ? '#111C2B' : '#e2e8f0',
        fillOpacity: 0.85,
      });
      if (map.hasLayer(tiles)) {
        map.removeLayer(tiles);
      }
    });

    tiles.addTo(map);
    tileRef.current = tiles;
    const layer = L.layerGroup().addTo(map);
    mapRef.current = map;
    layerRef.current = layer;

    return () => {
      map.remove();
      mapRef.current = null;
      tileRef.current = null;
      vectorRef.current = null;
      layerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (tileRef.current && !vectorFallback) {
      tileRef.current.setUrl(resolveTileConfig(theme === 'dark').url);
    }
    if (vectorRef.current) {
      vectorRef.current.setStyle({
        color: theme === 'dark' ? '#334155' : '#94a3b8',
        weight: vectorFallback ? 1.5 : 1,
        fillColor: theme === 'dark' ? '#111C2B' : '#e2e8f0',
        fillOpacity: vectorFallback ? 0.85 : 0.25,
      });
    }
  }, [theme, vectorFallback]);

  useEffect(() => {
    const layer = layerRef.current;
    if (!layer) return;
    layer.clearLayers();

    for (const c of cities) {
      const label = c.label || (c.avgSentiment > 0.2 ? 'Positive' : c.avgSentiment < -0.2 ? 'Negative' : 'Neutral');
      const color =
        label === 'Positive'
          ? '#0D7A5F'
          : label === 'Negative'
            ? '#C0362C'
            : label === 'Mixed'
              ? '#6366F1'
              : '#C47B1B';
      const radius = Math.min(26, Math.max(9, 8 + Math.sqrt(c.sampleSize) * 1.8));
      const isSelected = selectedCity === c.city;
      const trendText =
        c.trendDelta30d !== null && c.trendDelta30d !== undefined
          ? `${c.trendDelta30d >= 0 ? '+' : ''}${c.trendDelta30d} vs prev 30d`
          : 'Baseline 30d';

      const marker = L.circleMarker([c.lat, c.lng], {
        radius,
        color: isSelected ? '#0F2942' : color,
        weight: isSelected ? 3 : 1.5,
        fillColor: color,
        fillOpacity: 0.78,
      });

      marker.bindTooltip(
        `<div style="font-size:12px">
          <strong>${c.city}, ${c.state}</strong><br/>
          Label: <b>${label}</b> (score ${c.avgSentiment})<br/>
          Sample size: n=${c.sampleSize}${c.smallSampleWarning ? ' <b>(Small sample)</b>' : ''}<br/>
          30d trend: ${trendText}<br/>
          Top reason: ${c.topReason}
        </div>`,
        { direction: 'top' }
      );
      marker.on('click', () => onSelectCity(c));
      marker.addTo(layer);
    }
  }, [cities, selectedCity, onSelectCity]);

  return (
    <div className="relative">
      <div
        ref={containerRef}
        className="w-full h-[380px] rounded-xl border border-slate-200 dark:border-[#223247] overflow-hidden bg-slate-100 dark:bg-[#0B131E]"
      />
      {vectorFallback && (
        <span className="absolute top-2 right-2 z-[400] px-2 py-0.5 rounded bg-slate-900/80 text-white text-[10px] font-medium">
          Offline India Vector Layer
        </span>
      )}
    </div>
  );
}

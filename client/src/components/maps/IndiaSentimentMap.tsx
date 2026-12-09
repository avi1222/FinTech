import React, { useEffect, useRef } from 'react';
import L from 'leaflet';

export interface CitySentimentPoint {
  city: string;
  state: string;
  lat: number;
  lng: number;
  sampleSize: number;
  avgSentiment: number;
  positiveCount: number;
  neutralCount: number;
  negativeCount: number;
  hardshipCount: number;
  topReason: string;
  mood: 'POSITIVE' | 'NEUTRAL' | 'NEGATIVE';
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
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerRef = useRef<L.LayerGroup | null>(null);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const map = L.map(containerRef.current, {
      center: [21.0, 77.2],
      zoom: 5,
      scrollWheelZoom: false,
    });
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
    }).addTo(map);
    const layer = L.layerGroup().addTo(map);
    mapRef.current = map;
    layerRef.current = layer;

    return () => {
      map.remove();
      mapRef.current = null;
      layerRef.current = null;
    };
  }, []);

  useEffect(() => {
    const layer = layerRef.current;
    if (!layer) return;
    layer.clearLayers();

    for (const c of cities) {
      const color =
        c.avgSentiment >= 0.15
          ? '#0D7A5F'
          : c.avgSentiment <= -0.15
            ? '#C0362C'
            : '#C47B1B';
      const radius = Math.min(26, Math.max(9, 8 + Math.sqrt(c.sampleSize) * 1.8));
      const isSelected = selectedCity === c.city;

      const marker = L.circleMarker([c.lat, c.lng], {
        radius,
        color: isSelected ? '#0F2942' : color,
        weight: isSelected ? 3 : 1.5,
        fillColor: color,
        fillOpacity: 0.72,
      });

      marker.bindTooltip(
        `<div style="font-size:12px">
          <strong>${c.city}, ${c.state}</strong><br/>
          Mood: <b>${c.mood}</b> (${c.avgSentiment})<br/>
          Sample size: ${c.sampleSize} notes<br/>
          Top reason: ${c.topReason}
        </div>`,
        { direction: 'top' }
      );
      marker.on('click', () => onSelectCity(c));
      marker.addTo(layer);
    }
  }, [cities, selectedCity, onSelectCity]);

  return (
    <div
      ref={containerRef}
      className="w-full h-[380px] rounded-xl border border-slate-200 dark:border-[#223247] overflow-hidden"
    />
  );
}

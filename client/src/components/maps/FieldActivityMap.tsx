import React, { useEffect, useRef } from 'react';
import L from 'leaflet';

export interface FieldCheckinPoint {
  id: string;
  caseId: string;
  lat: number;
  lng: number;
  distanceMeters: number;
  flaggedDistance: number;
  outcome: string;
  borrowerName: string;
  city: string;
  state: string;
  agentName: string | null;
}

export function FieldActivityMap({ checkins }: { checkins: FieldCheckinPoint[] }) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerRef = useRef<L.LayerGroup | null>(null);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const map = L.map(containerRef.current, {
      center: [20.5, 77.2],
      zoom: 5,
      scrollWheelZoom: false,
    });
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
    }).addTo(map);
    layerRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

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

    for (const v of checkins) {
      const flagged = v.flaggedDistance === 1;
      const color = flagged ? '#C0362C' : '#0D7A5F';
      L.circleMarker([v.lat, v.lng], {
        radius: flagged ? 8 : 6,
        color,
        weight: 2,
        fillColor: color,
        fillOpacity: 0.75,
      })
        .bindTooltip(
          `<div style="font-size:12px">
            <strong>${v.borrowerName}</strong> (${v.city})<br/>
            Agent: ${v.agentName || 'Field Agent'}<br/>
            Outcome: ${v.outcome} · ${v.distanceMeters}m ${flagged ? '<b>[FLAGGED &gt;500m]</b>' : ''}
          </div>`
        )
        .addTo(layer);
    }
  }, [checkins]);

  return (
    <div
      ref={containerRef}
      className="w-full h-[300px] rounded-xl border border-slate-200 dark:border-[#223247] overflow-hidden"
    />
  );
}

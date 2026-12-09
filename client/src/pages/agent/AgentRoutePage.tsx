import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import L from 'leaflet';
import { Navigation, RefreshCw, Clock, IndianRupee, MapPin } from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { formatINR } from '../../lib/format';
import { useTheme } from '../../context/ThemeContext';
import { INDIA_STATES_GEOJSON } from '../../data/indiaStatesGeoJson';
import { SkeletonCard } from '../../components/ui/Skeleton';
import { ErrorBanner } from '../../components/ui/EmptyState';

interface RouteStop {
  stopNumber: number;
  caseId: string;
  borrowerName: string;
  city: string;
  pincode: string;
  lat: number;
  lng: number;
  priorityScore: number;
  riskScore: number;
  overdueAmount: number;
  dpd: number;
  distanceFromPrevKm: number;
  travelMins: number;
  etaIst: string;
  expectedRecoveryInr: number;
}

interface DayRoutePlan {
  stops: RouteStop[];
  totalStops: number;
  totalDistanceKm: number;
  totalTravelMins: number;
  totalExpectedRecoveryInr: number;
  windowLabel: string;
  generatedAt: string;
}

export function AgentRoutePage() {
  const { theme } = useTheme();
  const [plan, setPlan] = useState<DayRoutePlan | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [replanning, setReplanning] = useState(false);

  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerRef = useRef<L.LayerGroup | null>(null);

  const loadRoute = async (customCoords?: { lat: number; lng: number }) => {
    setError(null);
    if (!plan) setLoading(true);
    else setReplanning(true);
    try {
      const qs = customCoords
        ? `?lat=${customCoords.lat}&lng=${customCoords.lng}&maxStops=10`
        : '?maxStops=10';
      const res = await apiFetch<DayRoutePlan>(`/api/cases/agent/route${qs}`);
      setPlan(res);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
      setReplanning(false);
    }
  };

  useEffect(() => {
    loadRoute();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!mapContainerRef.current || mapRef.current) return;
    const map = L.map(mapContainerRef.current, {
      center: [18.52, 73.85],
      zoom: 12,
      scrollWheelZoom: false,
    });
    const vectorLayer = L.geoJSON(INDIA_STATES_GEOJSON, {
      style: {
        color: theme === 'dark' ? '#334155' : '#94a3b8',
        weight: 1,
        fillOpacity: 0.15,
      },
    }).addTo(map);

    const tileUrl =
      theme === 'dark'
        ? 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}'
        : 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}';
    const tiles = L.tileLayer(tileUrl, {
      maxZoom: 18,
      attribution: '&copy; OpenStreetMap contributors &copy; Esri / CARTO fallback',
    });
    tiles.on('tileerror', () => {
      vectorLayer.setStyle({ fillOpacity: 0.8 });
      if (map.hasLayer(tiles)) map.removeLayer(tiles);
    });
    tiles.addTo(map);
    layerRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
      layerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading]);

  useEffect(() => {
    const map = mapRef.current;
    const layer = layerRef.current;
    if (!map || !layer || !plan || plan.stops.length === 0) return;

    layer.clearLayers();
    const latLngs: Array<[number, number]> = plan.stops.map((s) => [s.lat, s.lng]);

    L.polyline(latLngs, {
      color: '#0D7A5F',
      weight: 3,
      dashArray: '6 6',
    }).addTo(layer);

    for (const stop of plan.stops) {
      L.circleMarker([stop.lat, stop.lng], {
        radius: 10,
        color: '#0F2942',
        weight: 2,
        fillColor: stop.stopNumber === 1 ? '#C0362C' : '#0D7A5F',
        fillOpacity: 0.9,
      })
        .bindTooltip(
          `<div style="font-size:12px">
            <strong>#${stop.stopNumber} ${stop.borrowerName}</strong><br/>
            ETA: ${stop.etaIst} · Overdue: ${formatINR(stop.overdueAmount)}<br/>
            Priority ${stop.priorityScore} · ${stop.pincode}
          </div>`
        )
        .addTo(layer);
    }

    map.fitBounds(latLngs, { padding: [24, 24] });
  }, [plan]);

  const handleReplan = () => {
    if (!plan || plan.stops.length === 0) {
      loadRoute();
      return;
    }
    // Re-order from a shifted city location to simulate on-day re-planning after an event
    const mid = plan.stops[Math.min(2, plan.stops.length - 1)];
    loadRoute({ lat: mid.lat + 0.004, lng: mid.lng - 0.004 });
  };

  if (loading) return <SkeletonCard lines={6} />;
  if (error || !plan) return <ErrorBanner message={error || 'Unable to plan route'} onRetry={() => loadRoute()} />;

  return (
    <div className="space-y-3.5">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h1 className="text-lg font-bold text-[#0F2942] dark:text-white flex items-center gap-1.5">
            <Navigation className="w-5 h-5 text-[#0D7A5F]" /> Plan My Day (Field Route)
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Priority-weighted nearest-neighbour · {plan.windowLabel}
          </p>
        </div>
        <button
          onClick={handleReplan}
          disabled={replanning}
          className="px-3 py-1.5 rounded-xl bg-[#0F2942] text-white text-xs font-semibold inline-flex items-center gap-1.5"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${replanning ? 'animate-spin' : ''}`} />
          Re-plan
        </button>
      </div>

      {/* Route KPI Summary */}
      <div className="grid grid-cols-3 gap-2 text-center text-xs">
        <div className="p-2.5 rounded-xl bg-white dark:bg-[#111C2B] border border-slate-200 dark:border-[#223247]">
          <div className="text-[11px] text-slate-500">Stops / Distance</div>
          <div className="font-bold tabular-nums mt-0.5">
            {plan.totalStops} · {plan.totalDistanceKm} km
          </div>
        </div>
        <div className="p-2.5 rounded-xl bg-white dark:bg-[#111C2B] border border-slate-200 dark:border-[#223247]">
          <div className="text-[11px] text-slate-500">Est. Drive Time</div>
          <div className="font-bold tabular-nums mt-0.5">{plan.totalTravelMins} mins</div>
        </div>
        <div className="p-2.5 rounded-xl bg-white dark:bg-[#111C2B] border border-slate-200 dark:border-[#223247]">
          <div className="text-[11px] text-slate-500">Expected Recovery</div>
          <div className="font-bold text-[#0D7A5F] tabular-nums mt-0.5">
            {formatINR(plan.totalExpectedRecoveryInr)}
          </div>
        </div>
      </div>

      {/* Interactive Map */}
      <div
        ref={mapContainerRef}
        className="w-full h-[260px] rounded-xl border border-slate-200 dark:border-[#223247] overflow-hidden bg-slate-100 dark:bg-[#0B131E]"
      />

      {/* Ordered Stops */}
      <div className="space-y-2">
        {plan.stops.map((s) => (
          <Link
            key={s.caseId}
            to={`/agent/cases/${s.caseId}`}
            className="block bg-white dark:bg-[#111C2B] border border-slate-200 dark:border-[#223247] rounded-xl p-3 hover:border-[#0D7A5F] transition text-xs"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-start gap-2.5">
                <span className="w-6 h-6 rounded-full bg-[#0F2942] text-white font-bold flex items-center justify-center shrink-0">
                  {s.stopNumber}
                </span>
                <div>
                  <div className="font-bold text-sm text-[#0F2942] dark:text-white">
                    {s.borrowerName}
                  </div>
                  <div className="text-[11px] text-slate-500 flex items-center gap-2 mt-0.5">
                    <span className="inline-flex items-center gap-0.5">
                      <MapPin className="w-3 h-3" /> {s.pincode} ({s.distanceFromPrevKm} km leg)
                    </span>
                    <span className="inline-flex items-center gap-0.5 font-semibold text-slate-700 dark:text-slate-300">
                      <Clock className="w-3 h-3" /> {s.etaIst}
                    </span>
                  </div>
                </div>
              </div>
              <div className="text-right shrink-0">
                <div className="font-bold text-[#0D7A5F] tabular-nums inline-flex items-center gap-0.5">
                  <IndianRupee className="w-3 h-3" />
                  {s.overdueAmount.toLocaleString('en-IN')}
                </div>
                <div className="text-[10px] text-slate-500">
                  Priority {s.priorityScore} · {s.dpd} DPD
                </div>
              </div>
            </div>
          </Link>
        ))}
      </div>
    </div>
  );
}

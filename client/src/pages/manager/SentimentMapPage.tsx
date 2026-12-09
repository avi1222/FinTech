import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Map, TrendingDown, TrendingUp, AlertCircle } from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { formatDateTime } from '../../lib/format';
import {
  IndiaSentimentMap,
  type CitySentimentPoint,
} from '../../components/maps/IndiaSentimentMap';
import { ChannelBadge, RiskScorePill, StatusBadge } from '../../components/ui/Badge';
import { SkeletonCard } from '../../components/ui/Skeleton';

interface StateSentimentRow {
  state: string;
  sampleSize: number;
  smallSampleWarning: boolean;
  avgSentiment: number;
  positivePct: number;
  neutralPct: number;
  negativePct: number;
  hardshipCount: number;
  label: 'Positive' | 'Neutral' | 'Negative' | 'Mixed';
  trendDelta30d: number | null;
  trend: string;
}

interface DrilldownItem {
  caseId: string;
  borrowerName: string;
  city: string;
  state: string;
  pincode: string;
  status: string;
  riskScore: number;
  channel: string;
  hardshipFlag: number;
  verbatimText: string;
  language: string;
  reasonCategory: string;
  sentiment: number;
  notedAt: string;
}

function LabelPill({ label }: { label: 'Positive' | 'Neutral' | 'Negative' | 'Mixed' }) {
  const cls =
    label === 'Positive'
      ? 'bg-emerald-100 text-emerald-800'
      : label === 'Negative'
        ? 'bg-red-100 text-red-800'
        : label === 'Mixed'
          ? 'bg-indigo-100 text-indigo-800'
          : 'bg-amber-100 text-amber-800';
  return <span className={`px-2 py-0.5 rounded text-[11px] font-bold ${cls}`}>{label}</span>;
}

export function SentimentMapPage() {
  const [cities, setCities] = useState<CitySentimentPoint[]>([]);
  const [states, setStates] = useState<StateSentimentRow[]>([]);
  const [selectedCity, setSelectedCity] = useState<string | null>(null);
  const [selectedState, setSelectedState] = useState<string | null>(null);
  const [drilldown, setDrilldown] = useState<DrilldownItem[]>([]);
  const [loading, setLoading] = useState(true);

  const loadOverview = async () => {
    setLoading(true);
    try {
      const res = await apiFetch<{
        cities: CitySentimentPoint[];
        states: StateSentimentRow[];
      }>('/api/sentiment/overview');
      setCities(res.cities);
      setStates(res.states);
    } finally {
      setLoading(false);
    }
  };

  const loadDrilldown = async (filter: { city?: string; state?: string }) => {
    const params = new URLSearchParams();
    if (filter.city) params.set('city', filter.city);
    if (filter.state) params.set('state', filter.state);
    const res = await apiFetch<{ items: DrilldownItem[] }>(
      `/api/sentiment/drilldown?${params.toString()}`
    );
    setDrilldown(res.items);
  };

  useEffect(() => {
    loadOverview();
    loadDrilldown({});
  }, []);

  if (loading) return <SkeletonCard lines={6} />;

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-[#0F2942] dark:text-white flex items-center gap-2">
            <Map className="w-5 h-5 text-[#0D7A5F]" /> Borrower Repayment Sentiment Map
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Three-way classifier (Positive &gt; +0.2 · Neutral -0.2..+0.2 · Negative &lt; -0.2) across 6 Indian languages.
          </p>
        </div>
        {(selectedCity || selectedState) && (
          <button
            onClick={() => {
              setSelectedCity(null);
              setSelectedState(null);
              loadDrilldown({});
            }}
            className="px-3 py-1.5 rounded-xl border text-xs font-semibold"
          >
            Clear Filter ({selectedCity || selectedState})
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-7 bg-white dark:bg-[#111C2B] border border-slate-200 dark:border-[#223247] rounded-2xl p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-bold">India City Repayment Mood</span>
            <div className="flex items-center gap-3 text-[11px]">
              <span className="inline-flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-full bg-[#0D7A5F]" /> Positive
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-full bg-[#C47B1B]" /> Neutral
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-full bg-[#6366F1]" /> Mixed
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-full bg-[#C0362C]" /> Negative
              </span>
            </div>
          </div>

          <IndiaSentimentMap
            cities={cities}
            selectedCity={selectedCity}
            onSelectCity={(c) => {
              setSelectedCity(c.city);
              setSelectedState(null);
              loadDrilldown({ city: c.city });
            }}
          />

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 pt-1 text-[11px]">
            {cities.slice(0, 6).map((c) => (
              <button
                key={c.city}
                onClick={() => {
                  setSelectedCity(c.city);
                  setSelectedState(null);
                  loadDrilldown({ city: c.city });
                }}
                className="p-2 rounded-xl border border-slate-200 dark:border-[#223247] text-left hover:border-[#0D7A5F]"
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="font-bold truncate" title={c.city}>{c.city}</span>
                  {c.sampleSize < 10 ? (
                    <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 text-[10px] font-semibold">
                      Insufficient data
                    </span>
                  ) : (
                    <LabelPill label={c.label || 'Neutral'} />
                  )}
                </div>
                <div className="text-slate-500 mt-1 tabular-nums">
                  {c.sampleSize < 10 ? `n=${c.sampleSize} (<10)` : `Score ${c.avgSentiment} · n=${c.sampleSize}`}
                  {c.sampleSize >= 10 && c.sampleSize < 30 && ' · Low sample (n<30)'}
                </div>
              </button>
            ))}
          </div>
        </div>

        <div className="lg:col-span-5 bg-white dark:bg-[#111C2B] border border-slate-200 dark:border-[#223247] rounded-2xl p-4 space-y-3">
          <h2 className="text-sm font-bold text-[#0F2942] dark:text-white">
            State Sentiment Ranking (Role-Scoped)
          </h2>
          <div className="space-y-3">
            {states.map((s) => (
              <button
                key={s.state}
                onClick={() => {
                  setSelectedState(s.state);
                  setSelectedCity(null);
                  loadDrilldown({ state: s.state });
                }}
                className={`w-full text-left p-3 rounded-xl border transition ${
                  selectedState === s.state
                    ? 'border-[#0D7A5F] bg-emerald-50/40 dark:bg-emerald-950/20'
                    : 'border-slate-200 dark:border-[#223247] hover:border-slate-300'
                }`}
              >
                <div className="flex items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2">
                    <span className="font-bold">{s.state}</span>
                    <LabelPill label={s.label} />
                    {s.smallSampleWarning && (
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 inline-flex items-center gap-0.5">
                        <AlertCircle className="w-3 h-3" /> Low n
                      </span>
                    )}
                  </div>
                  <span className="font-mono font-semibold tabular-nums">
                    {s.avgSentiment} (n={s.sampleSize})
                  </span>
                </div>
                <div className="mt-2 h-2.5 rounded-full overflow-hidden flex bg-slate-100 dark:bg-slate-800">
                  <div style={{ width: `${s.positivePct}%` }} className="bg-[#0D7A5F]" />
                  <div style={{ width: `${s.neutralPct}%` }} className="bg-[#C47B1B]" />
                  <div style={{ width: `${s.negativePct}%` }} className="bg-[#C0362C]" />
                </div>
                <div className="mt-1.5 flex items-center justify-between text-[11px] text-slate-500">
                  <span>
                    +{s.positivePct}% pos · {s.neutralPct}% neu · {s.negativePct}% neg
                  </span>
                  <span className="inline-flex items-center gap-1 font-medium">
                    {(s.trendDelta30d ?? 0) < 0 ? (
                      <TrendingDown className="w-3 h-3 text-red-600" />
                    ) : (
                      <TrendingUp className="w-3 h-3 text-emerald-600" />
                    )}
                    {s.trend}
                  </span>
                </div>
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Drilldown Table */}
      <div className="bg-white dark:bg-[#111C2B] border border-slate-200 dark:border-[#223247] rounded-2xl overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-[#223247] flex items-center justify-between text-sm font-bold">
          <span>
            Scoped Borrower Notes Drill-Down
            {selectedCity ? ` — ${selectedCity}` : selectedState ? ` — ${selectedState}` : ' (All)'}
          </span>
          <span className="text-xs font-normal text-slate-500">{drilldown.length} recent notes</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 dark:bg-[#0B131E]">
              <tr>
                <th className="py-2.5 px-4">Borrower</th>
                <th className="py-2.5 px-4">Location</th>
                <th className="py-2.5 px-4">Verbatim Borrower Quote</th>
                <th className="py-2.5 px-4">Extracted Insight</th>
                <th className="py-2.5 px-4">Risk / Channel</th>
                <th className="py-2.5 px-4">Recorded</th>
              </tr>
            </thead>
            <tbody className="divide-y dark:divide-[#223247]">
              {drilldown.map((d, idx) => {
                const noteLabel = d.sentiment > 0.2 ? 'Positive' : d.sentiment < -0.2 ? 'Negative' : 'Neutral';
                return (
                  <tr key={`${d.caseId}-${idx}`}>
                    <td className="py-2.5 px-4">
                      <Link
                        to={`/cases/${d.caseId}`}
                        className="font-semibold text-[#0F2942] dark:text-emerald-300 hover:underline"
                      >
                        {d.borrowerName}
                      </Link>
                      <div className="mt-0.5">
                        <StatusBadge status={d.status} />
                      </div>
                    </td>
                    <td className="py-2.5 px-4">
                      {d.city}, {d.state}
                    </td>
                    <td className="py-2.5 px-4 max-w-xs italic text-slate-700 dark:text-slate-200">
                      “{d.verbatimText}”
                      <span className="ml-1.5 not-italic text-[10px] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 uppercase">
                        {d.language}
                      </span>
                    </td>
                    <td className="py-2.5 px-4">
                      <div className="flex items-center gap-1.5">
                        <span className="font-semibold">{d.reasonCategory}</span>
                        <LabelPill label={noteLabel} />
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        Score: {d.sentiment} {d.hardshipFlag ? '· Hardship' : ''}
                      </div>
                    </td>
                    <td className="py-2.5 px-4 space-y-1">
                      <RiskScorePill score={d.riskScore} />
                      <div>
                        <ChannelBadge channel={d.channel} />
                      </div>
                    </td>
                    <td className="py-2.5 px-4 text-[11px] text-slate-500">
                      {formatDateTime(d.notedAt)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

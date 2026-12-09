import React, { useEffect, useState } from 'react';
import { Settings, CheckCircle2, Trash2 } from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { formatDateTime } from '../../lib/format';
import { SkeletonCard } from '../../components/ui/Skeleton';

interface SettingsPayload {
  default_rule: { minMissedEmis: number; minDpd: number; operator: 'OR' | 'AND' };
  channel_config: { fieldRiskThreshold: number; fieldDpdThreshold: number; softTouchOnHardship: boolean };
  compliance_config: {
    quietHoursStart: number;
    quietHoursEnd: number;
    weeklyFrequencyCap: number;
    restructureWeeklyCap: number;
    enforceConsent: boolean;
    enforceDisputeHold: boolean;
    blockHarshOnHardship: boolean;
  };
  escalation_config: { brokenPtpThreshold: number; disputeSlaHours: number };
  retention_config: { retentionMonths: number };
}

export function SettingsPage() {
  const [cfg, setCfg] = useState<SettingsPayload | null>(null);
  const [retentionLogs, setRetentionLogs] = useState<
    Array<{ id: string; run_by: string; retention_months: number; anonymized_count: number; created_at: string }>
  >([]);
  const [msg, setMsg] = useState<string | null>(null);

  const load = async () => {
    const [sRes, rRes] = await Promise.all([
      apiFetch<SettingsPayload>('/api/settings'),
      apiFetch<{ logs: typeof retentionLogs }>('/api/settings/retention/logs'),
    ]);
    setCfg(sRes);
    setRetentionLogs(rRes.logs);
  };

  useEffect(() => {
    load();
  }, []);

  if (!cfg) return <SkeletonCard lines={6} />;

  const saveDefaultRule = async () => {
    const res = await apiFetch<{ liveStats: { defaultCases: number; totalCases: number } }>(
      '/api/settings/default-rule',
      { method: 'PUT', body: JSON.stringify(cfg.default_rule) }
    );
    setMsg(
      `Default rule saved & applied live: ${res.liveStats.defaultCases.toLocaleString('en-IN')} / ${res.liveStats.totalCases.toLocaleString('en-IN')} accounts classified as Default (audit logged).`
    );
  };

  const saveChannel = async () => {
    const res = await apiFetch<{ liveCounts: Record<string, number> }>('/api/settings/channel-config', {
      method: 'PUT',
      body: JSON.stringify(cfg.channel_config),
    });
    setMsg(
      `Channel thresholds applied live: Field ${res.liveCounts.FIELD}, Digital ${res.liveCounts.DIGITAL}, Restructure ${res.liveCounts.ASSISTED_RESTRUCTURE}.`
    );
  };

  const saveCompliance = async () => {
    await apiFetch('/api/settings/compliance-config', {
      method: 'PUT',
      body: JSON.stringify(cfg.compliance_config),
    });
    setMsg('Compliance policy updated and audit logged.');
  };

  const runRetention = async (demoForceClosed: boolean) => {
    await apiFetch('/api/settings/retention-config', {
      method: 'PUT',
      body: JSON.stringify(cfg.retention_config),
    });
    const res = await apiFetch<{ anonymizedCount: number }>('/api/settings/retention/run', {
      method: 'POST',
      body: JSON.stringify({ demoForceClosed }),
    });
    setMsg(`Retention policy job completed: anonymized ${res.anonymizedCount} closed PAID cases.`);
    load();
  };

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-bold text-[#0F2942] dark:text-white flex items-center gap-2">
          <Settings className="w-5 h-5 text-[#0D7A5F]" /> Policy, Classification & Retention Settings
        </h1>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Editable by Level-1 Manager and Executive. Every update takes effect live and writes to the tamper-evident audit chain.
        </p>
      </div>

      {msg && (
        <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{msg}</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 text-xs">
        {/* Default Classification Rule */}
        <div className="bg-white dark:bg-[#111C2B] border border-slate-200 dark:border-[#223247] rounded-2xl p-5 space-y-3">
          <h2 className="text-sm font-bold">Default Classification Rule</h2>
          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className="block font-semibold mb-1">Min Missed EMIs</label>
              <input
                type="number"
                value={cfg.default_rule.minMissedEmis}
                onChange={(e) =>
                  setCfg({
                    ...cfg,
                    default_rule: { ...cfg.default_rule, minMissedEmis: Number(e.target.value) },
                  })
                }
                className="w-full p-2 rounded-xl border dark:bg-[#0B131E] dark:border-[#223247]"
              />
            </div>
            <div>
              <label className="block font-semibold mb-1">Operator</label>
              <select
                value={cfg.default_rule.operator}
                onChange={(e) =>
                  setCfg({
                    ...cfg,
                    default_rule: {
                      ...cfg.default_rule,
                      operator: e.target.value as 'OR' | 'AND',
                    },
                  })
                }
                className="w-full p-2 rounded-xl border dark:bg-[#0B131E] dark:border-[#223247]"
              >
                <option value="OR">OR</option>
                <option value="AND">AND</option>
              </select>
            </div>
            <div>
              <label className="block font-semibold mb-1">Min DPD Days</label>
              <input
                type="number"
                value={cfg.default_rule.minDpd}
                onChange={(e) =>
                  setCfg({
                    ...cfg,
                    default_rule: { ...cfg.default_rule, minDpd: Number(e.target.value) },
                  })
                }
                className="w-full p-2 rounded-xl border dark:bg-[#0B131E] dark:border-[#223247]"
              />
            </div>
          </div>
          <button
            onClick={saveDefaultRule}
            className="px-4 py-2 rounded-xl bg-[#0F2942] text-white font-semibold"
          >
            Save & Apply Live
          </button>
        </div>

        {/* Channel Decision Thresholds */}
        <div className="bg-white dark:bg-[#111C2B] border border-slate-200 dark:border-[#223247] rounded-2xl p-5 space-y-3">
          <h2 className="text-sm font-bold">Channel Decision Thresholds</h2>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold mb-1">Field Risk Score (&ge;)</label>
              <input
                type="number"
                value={cfg.channel_config.fieldRiskThreshold}
                onChange={(e) =>
                  setCfg({
                    ...cfg,
                    channel_config: {
                      ...cfg.channel_config,
                      fieldRiskThreshold: Number(e.target.value),
                    },
                  })
                }
                className="w-full p-2 rounded-xl border dark:bg-[#0B131E] dark:border-[#223247]"
              />
            </div>
            <div>
              <label className="block font-semibold mb-1">Field DPD Days (&ge;)</label>
              <input
                type="number"
                value={cfg.channel_config.fieldDpdThreshold}
                onChange={(e) =>
                  setCfg({
                    ...cfg,
                    channel_config: {
                      ...cfg.channel_config,
                      fieldDpdThreshold: Number(e.target.value),
                    },
                  })
                }
                className="w-full p-2 rounded-xl border dark:bg-[#0B131E] dark:border-[#223247]"
              />
            </div>
          </div>
          <button
            onClick={saveChannel}
            className="px-4 py-2 rounded-xl bg-[#0F2942] text-white font-semibold"
          >
            Re-route Portfolio Channels
          </button>
        </div>

        {/* Compliance Policy */}
        <div className="bg-white dark:bg-[#111C2B] border border-slate-200 dark:border-[#223247] rounded-2xl p-5 space-y-3">
          <h2 className="text-sm font-bold">Compliance Windows & Caps</h2>
          <p className="text-[11px] text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 rounded-lg px-2.5 py-1.5">
            Verify contact windows against the regulator's current circulars
          </p>
          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className="block font-semibold mb-1">Start Hour (IST)</label>
              <input
                type="number"
                value={cfg.compliance_config.quietHoursStart}
                onChange={(e) =>
                  setCfg({
                    ...cfg,
                    compliance_config: {
                      ...cfg.compliance_config,
                      quietHoursStart: Number(e.target.value),
                    },
                  })
                }
                className="w-full p-2 rounded-xl border dark:bg-[#0B131E] dark:border-[#223247]"
              />
            </div>
            <div>
              <label className="block font-semibold mb-1">End Hour (IST)</label>
              <input
                type="number"
                value={cfg.compliance_config.quietHoursEnd}
                onChange={(e) =>
                  setCfg({
                    ...cfg,
                    compliance_config: {
                      ...cfg.compliance_config,
                      quietHoursEnd: Number(e.target.value),
                    },
                  })
                }
                className="w-full p-2 rounded-xl border dark:bg-[#0B131E] dark:border-[#223247]"
              />
            </div>
            <div>
              <label className="block font-semibold mb-1">Weekly Nudge Cap</label>
              <input
                type="number"
                value={cfg.compliance_config.weeklyFrequencyCap}
                onChange={(e) =>
                  setCfg({
                    ...cfg,
                    compliance_config: {
                      ...cfg.compliance_config,
                      weeklyFrequencyCap: Number(e.target.value),
                    },
                  })
                }
                className="w-full p-2 rounded-xl border dark:bg-[#0B131E] dark:border-[#223247]"
              />
            </div>
          </div>
          <button
            onClick={saveCompliance}
            className="px-4 py-2 rounded-xl bg-[#0F2942] text-white font-semibold"
          >
            Save Compliance Policy
          </button>
        </div>

        {/* Data Retention Policy */}
        <div className="bg-white dark:bg-[#111C2B] border border-slate-200 dark:border-[#223247] rounded-2xl p-5 space-y-3">
          <h2 className="text-sm font-bold">Data Retention & PII Anonymisation</h2>
          <div className="flex items-end gap-3">
            <div className="flex-1">
              <label className="block font-semibold mb-1">Auto-anonymise closed PAID cases after (months)</label>
              <input
                type="number"
                value={cfg.retention_config.retentionMonths}
                onChange={(e) =>
                  setCfg({
                    ...cfg,
                    retention_config: { retentionMonths: Number(e.target.value) },
                  })
                }
                className="w-full p-2 rounded-xl border dark:bg-[#0B131E] dark:border-[#223247]"
              />
            </div>
            <button
              onClick={() => runRetention(true)}
              className="px-3.5 py-2 rounded-xl bg-amber-600 text-white font-semibold flex items-center gap-1.5"
            >
              <Trash2 className="w-3.5 h-3.5" /> Run Anonymisation Job
            </button>
          </div>

          {retentionLogs.length > 0 && (
            <div className="pt-2 border-t dark:border-[#223247] space-y-1 max-h-28 overflow-y-auto">
              <div className="font-semibold text-[11px] text-slate-500">Retention Job Log</div>
              {retentionLogs.map((l) => (
                <div key={l.id} className="text-[11px] flex justify-between">
                  <span>
                    Anonymized <strong>{l.anonymized_count}</strong> cases (policy {l.retention_months}m)
                  </span>
                  <span className="text-slate-400">{formatDateTime(l.created_at)}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

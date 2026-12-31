import { useEffect, useState } from 'react';
import { Bell, CheckCircle2 } from 'lucide-react';
import { api } from '../api';
import type { AlertItem, InspectionSummary } from '../types';

export default function AlertsHistory() {
  const [alerts, setAlerts] = useState<AlertItem[]>([]);
  const [history, setHistory] = useState<InspectionSummary[]>([]);

  const load = async () => {
    const [a, h] = await Promise.all([api.getAlerts(), api.getInspectionHistory(50)]);
    setAlerts(a.items);
    setHistory(h.items);
  };

  useEffect(() => {
    load().catch(() => {});
  }, []);

  const ack = async (alertId: string) => {
    await api.acknowledgeAlert(alertId);
    await load();
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-white tracking-tight">Alerts & Inspection History</h1>
        <p className="text-sm text-[#B8C7D9] mt-1">
          Centralized view of simulated telemetry alerts, AI inspection flags, and persisted classification history.
        </p>
      </div>

      <div className="rounded-xl solar-card border border-[#38536B] p-5 space-y-3">
        <h2 className="font-semibold text-white flex items-center gap-2">
          <Bell className="w-4 h-4 text-amber-400" /> Alerts ({alerts.length})
        </h2>
        <div className="space-y-2.5">
          {alerts.map((a) => (
            <div
              key={a.alert_id}
              className={`p-3.5 rounded-lg border flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                a.acknowledged
                  ? 'bg-[#0B2238]/60 border-[#38536B] opacity-65'
                  : 'bg-[#0B2238] border-[#38536B]'
              }`}
            >
              <div>
                <div className="flex items-center gap-2 text-xs">
                  <span className="font-mono text-[#FFB000]">{a.panel_id}</span>
                  <span className="text-[#8296AA]">source: {a.source}</span>
                  <span
                    className={`uppercase text-[10px] font-semibold px-1.5 py-0.5 rounded ${
                      a.severity === 'critical'
                        ? 'bg-rose-500/20 text-rose-300'
                        : 'bg-amber-500/20 text-amber-300'
                    }`}
                  >
                    {a.severity}
                  </span>
                </div>
                <div className="text-sm font-medium text-white mt-0.5">{a.title}</div>
                <div className="text-xs text-[#B8C7D9]">{a.message}</div>
              </div>
              {a.acknowledged ? (
                <span className="text-xs text-emerald-400 flex items-center gap-1 shrink-0">
                  <CheckCircle2 className="w-4 h-4" /> Acknowledged
                </span>
              ) : (
                <button
                  onClick={() => ack(a.alert_id)}
                  className="text-xs px-3 py-1.5 rounded-lg bg-[#163750] hover:bg-[#163750] text-[#F4F7FA] border border-[#38536B] shrink-0"
                >
                  Acknowledge
                </button>
              )}
            </div>
          ))}
        </div>
      </div>

      <div className="rounded-xl solar-card border border-[#38536B] p-5">
        <h2 className="font-semibold text-white mb-4">Full Inspection History ({history.length})</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="text-xs text-[#B8C7D9] uppercase border-b border-[#38536B]">
              <tr>
                <th className="py-2 pr-4">Inspection</th>
                <th className="py-2 pr-4">Panel</th>
                <th className="py-2 pr-4">File</th>
                <th className="py-2 pr-4">InceptionV3</th>
                <th className="py-2 pr-4">IncepViT</th>
                <th className="py-2">Timestamp</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#38536B]/55">
              {history.map((h) => (
                <tr key={h.inspection_id}>
                  <td className="py-2.5 pr-4 font-mono text-xs text-[#FFB000]">{h.inspection_id}</td>
                  <td className="py-2.5 pr-4 font-mono text-xs text-[#F4F7FA]">{h.panel_id || '—'}</td>
                  <td className="py-2.5 pr-4 text-xs text-[#F4F7FA]">{h.filename}</td>
                  <td className="py-2.5 pr-4 text-xs">
                    {h.inception_v3.predicted_class} ({h.inception_v3.confidence_percent.toFixed(1)}%)
                  </td>
                  <td className="py-2.5 pr-4 text-xs text-emerald-300">
                    {h.incep_vit.predicted_class} ({h.incep_vit.confidence_percent.toFixed(1)}%)
                  </td>
                  <td className="py-2.5 text-xs text-[#B8C7D9]">
                    {new Date(h.timestamp).toLocaleString()}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

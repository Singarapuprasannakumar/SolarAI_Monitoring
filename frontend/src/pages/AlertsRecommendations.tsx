import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Bell, CheckCircle2, Lightbulb } from 'lucide-react';
import { api } from '../api';
import type { AlertItem, InspectionSummary } from '../types';

export default function AlertsRecommendations() {
  const [alerts, setAlerts] = useState<AlertItem[]>([]);
  const [inspections, setInspections] = useState<InspectionSummary[]>([]);

  const load = async () => {
    const [a, h] = await Promise.all([
      api.getAlerts(),
      api.getInspectionHistory(12),
    ]);
    setAlerts(a.items);
    setInspections(h.items);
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
        <h1 className="text-2xl font-bold text-[#F4F7FA] tracking-tight">
          Alerts & <span className="text-[#FFB000]">Recommendations</span>
        </h1>
        <p className="text-sm text-[#B8C7D9] mt-1">
          Rule-based alerts (simulated telemetry clearly labeled) and AI-assisted maintenance recommendations requiring human review.
        </p>
      </div>

      {/* Rule-based Alerts */}
      <div className="rounded-xl solar-card border border-[#38536B] p-5 space-y-3">
        <h2 className="font-semibold text-[#F4F7FA] flex items-center gap-2">
          <Bell className="w-4 h-4 text-[#FFB000]" /> Active & Historical Alerts ({alerts.length})
        </h2>
        <div className="space-y-2.5">
          {alerts.length === 0 ? (
            <div className="text-sm text-[#B8C7D9] py-4">No alerts recorded.</div>
          ) : (
            alerts.map((a) => (
              <div
                key={a.alert_id}
                className={`p-3.5 rounded-lg border flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                  a.acknowledged
                    ? 'bg-[#0B2238]/60 border-[#38536B] opacity-65'
                    : 'bg-[#0B2238] border-[#38536B]'
                }`}
              >
                <div>
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-mono text-[#FFB000]">{a.panel_id}</span>
                    <span className="px-1.5 py-0.5 rounded bg-[#163750] text-[#FFC928] text-[10px]">
                      {a.source === 'simulated_telemetry' ? 'SIMULATED DATA' : 'AI CLASSIFICATION'}
                    </span>
                    <span
                      className={`uppercase text-[10px] font-semibold px-1.5 py-0.5 rounded ${
                        a.severity === 'critical'
                          ? 'bg-rose-500/20 text-rose-300'
                          : 'bg-[#FFB000]/20 text-[#FFC928]'
                      }`}
                    >
                      {a.severity}
                    </span>
                  </div>
                  <div className="text-sm font-medium text-[#F4F7FA] mt-1">{a.title}</div>
                  <div className="text-xs text-[#B8C7D9]">{a.message}</div>
                </div>
                {a.acknowledged ? (
                  <span className="text-xs text-emerald-400 flex items-center gap-1 shrink-0">
                    <CheckCircle2 className="w-4 h-4" /> Acknowledged
                  </span>
                ) : (
                  <button
                    onClick={() => ack(a.alert_id)}
                    className="text-xs px-3 py-1.5 rounded-lg bg-[#163750] hover:bg-[#1D4563] text-[#F4F7FA] border border-[#38536B] shrink-0"
                  >
                    Acknowledge
                  </button>
                )}
              </div>
            ))
          )}
        </div>
      </div>

      {/* Latest AI Fault Recommendations Snapshot */}
      <div className="rounded-xl solar-card border border-[#D18A13]/70 p-5 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-semibold text-[#F4F7FA] flex items-center gap-2">
            <Lightbulb className="w-4 h-4 text-[#FFB000]" /> Recent AI-Assisted Inspection Recommendations
          </h2>
          <Link to="/inspection" className="text-xs text-[#FFC928] hover:underline">
            Open AI Fault Classification
          </Link>
        </div>
        <div className="space-y-2.5">
          {inspections.length === 0 ? (
            <div className="text-sm text-[#B8C7D9] py-4">No inspection recommendations yet.</div>
          ) : (
            inspections.slice(0, 6).map((item) => (
              <div
                key={item.inspection_id}
                className="p-3.5 rounded-lg bg-[#0B2238] border border-[#38536B] flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-mono text-[#FFB000]">{item.inspection_id}</span>
                    <span className="font-mono text-[#B8C7D9]">{item.panel_id || 'Unassigned'}</span>
                    <span className="text-[#F4F7FA]">
                      IncV3: {item.inception_v3.predicted_class} ({item.inception_v3.confidence_percent.toFixed(1)}%)
                    </span>
                    <span className="text-[#8296AA]">|</span>
                    <span className="text-[#F4F7FA]">
                      IncepViT: {item.incep_vit.predicted_class} ({item.incep_vit.confidence_percent.toFixed(1)}%)
                    </span>
                  </div>
                  <div className="text-xs text-[#B8C7D9]">{item.recommended_action}</div>
                </div>
                <Link
                  to={`/inspection?inspection=${encodeURIComponent(item.inspection_id)}`}
                  className="shrink-0 text-xs px-3 py-1.5 rounded-lg bg-[#163750] hover:bg-[#1D4563] border border-[#D18A13]/70 text-[#FFC928] font-medium"
                >
                  Review Actions
                </Link>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}

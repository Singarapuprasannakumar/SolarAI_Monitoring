import { useEffect, useState } from 'react';
import { Activity, AlertTriangle } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { api } from '../api';
import type { PredictiveAnalysis } from '../types';

export default function Predictive() {
  const [items, setItems] = useState<PredictiveAnalysis[]>([]);
  const [disclaimer, setDisclaimer] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .getPredictiveOverview()
      .then((res) => {
        setItems(res.items);
        setDisclaimer(res.disclaimer);
      })
      .catch((err) => setError(err.message));
  }, []);

  const chartData = items.slice(0, 10).map((item) => ({
    panel: item.panel_id.replace('PANEL-', 'P'),
    riskIndex: item.maintenance_risk.heuristic_index,
  }));

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-white tracking-tight">Predictive Intelligence</h1>
        <p className="text-sm text-[#B8C7D9] mt-1">
          Threshold-based alerts, statistical anomaly detection, trend tracking, forecasting, and heuristic maintenance risk indices.
        </p>
      </div>

      <div className="rounded-xl bg-amber-500/10 border border-amber-500/25 p-3.5 text-xs text-amber-200 flex items-start gap-2.5">
        <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-400" />
        <span>
          <strong>Academic Demonstration Notice:</strong>{' '}
          {disclaimer ||
            'Telemetry, anomaly detections, forecasts, and risk indices are synthetic demonstration outputs — not live IoT sensor data or field-validated failure probabilities.'}
        </span>
      </div>

      {error && (
        <div className="rounded-lg bg-rose-500/10 border border-rose-500/30 p-3 text-sm text-rose-200">
          {error}
        </div>
      )}

      <div className="rounded-xl solar-card border border-[#38536B] p-5">
        <h2 className="font-semibold text-white mb-4 flex items-center gap-2">
          <Activity className="w-4 h-4 text-[#FFB000]" /> Top 10 Panels by Heuristic Risk Index (Simulated)
        </h2>
        <div className="h-64">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={chartData}>
              <CartesianGrid strokeDasharray="3 3" stroke="#243F59" />
              <XAxis dataKey="panel" stroke="#B8C7D9" fontSize={12} />
              <YAxis domain={[0, 100]} stroke="#B8C7D9" fontSize={12} />
              <Tooltip
                contentStyle={{ backgroundColor: '#102C46', border: '1px solid #D18A13', borderRadius: 8 }}
              />
              <Bar dataKey="riskIndex" fill="#FFC928" radius={[4, 4, 0, 0]} name="Heuristic Risk Index" />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      <div className="overflow-x-auto rounded-xl solar-card border border-[#38536B] p-5">
        <table className="w-full text-sm text-left">
          <thead className="text-xs text-[#B8C7D9] uppercase border-b border-[#38536B]">
            <tr>
              <th className="py-2.5 pr-4">Panel</th>
              <th className="py-2.5 pr-4">Avg Power*</th>
              <th className="py-2.5 pr-4">Peak Temp*</th>
              <th className="py-2.5 pr-4">Trend</th>
              <th className="py-2.5 pr-4">Threshold Alerts</th>
              <th className="py-2.5 pr-4">Anomalies</th>
              <th className="py-2.5">Risk Index</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#38536B]/55">
            {items.map((item) => (
              <tr key={item.panel_id} className="hover:bg-[#163750]/20">
                <td className="py-3 pr-4 font-mono text-[#FFB000] text-xs">{item.panel_id}</td>
                <td className="py-3 pr-4 text-xs text-[#F4F7FA]">
                  {item.summary_metrics?.avg_daytime_power_w ?? 0} W
                </td>
                <td className="py-3 pr-4 text-xs text-[#F4F7FA]">
                  {item.summary_metrics?.peak_panel_temp_c ?? 0}°C
                </td>
                <td className="py-3 pr-4 text-xs capitalize text-[#F4F7FA]">
                  {item.performance_trend.direction} ({item.performance_trend.change_pct}%)
                </td>
                <td className="py-3 pr-4 text-xs text-amber-300">{item.threshold_alerts.length}</td>
                <td className="py-3 pr-4 text-xs text-[#FFB000]">{item.anomalies.length}</td>
                <td className="py-3">
                  <span
                    className={`text-xs font-semibold px-2 py-0.5 rounded-full ${
                      item.maintenance_risk.level === 'critical'
                        ? 'bg-rose-500/20 text-rose-300'
                        : item.maintenance_risk.level === 'high'
                        ? 'bg-amber-500/20 text-amber-300'
                        : item.maintenance_risk.level === 'medium'
                        ? 'bg-[#FFB000]/20 text-[#FFB000]'
                        : 'bg-emerald-500/20 text-emerald-300'
                    }`}
                  >
                    {item.maintenance_risk.heuristic_index}/100 ({item.maintenance_risk.level})
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

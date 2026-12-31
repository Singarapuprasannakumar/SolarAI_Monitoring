import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import type { PanelRecord } from '../types';

export default function SolarFarm() {
  const [panels, setPanels] = useState<PanelRecord[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .getPanels()
      .then((res) => setPanels(res.items))
      .catch((err) => setError(err.message));
  }, []);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-white tracking-tight">Solar Farm Management</h1>
        <p className="text-sm text-[#B8C7D9] mt-1">
          Impeccable Virtual Array A (4 rows × 6 columns, 9.6 kW nominal demo capacity). Telemetry is simulated.
        </p>
      </div>

      {error && (
        <div className="rounded-lg bg-rose-500/10 border border-rose-500/30 p-3 text-sm text-rose-200">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
        {panels.map((p) => (
          <div
            key={p.panel_id}
            className="rounded-xl solar-card border border-[#38536B] p-4 space-y-3 hover:border-[#38536B] transition-colors"
          >
            <div className="flex items-center justify-between">
              <span className="font-mono font-semibold text-white">{p.panel_id}</span>
              <span
                className={`text-[10px] uppercase font-semibold px-2 py-0.5 rounded-full ${
                  p.status === 'critical'
                    ? 'bg-rose-500/20 text-rose-300'
                    : p.status === 'warning'
                    ? 'bg-amber-500/20 text-amber-300'
                    : 'bg-emerald-500/20 text-emerald-300'
                }`}
              >
                {p.status}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-2 text-xs text-[#B8C7D9]">
              <div>Row/Col: <span className="text-[#F4F7FA]">R{p.row_index + 1} C{p.col_index + 1}</span></div>
              <div>Health: <span className="text-[#F4F7FA]">{p.health_score.toFixed(0)}%</span></div>
              <div>Power*: <span className="text-[#F4F7FA]">{p.latest_telemetry?.power_w ?? 0} W</span></div>
              <div>Temp*: <span className="text-[#F4F7FA]">{p.latest_telemetry?.panel_temp_c ?? 0}°C</span></div>
            </div>
            <div className="flex gap-2 pt-1">
              <Link
                to={`/inspection?panel=${encodeURIComponent(p.panel_id)}`}
                className="flex-1 text-center text-xs py-1.5 rounded-lg bg-[#FFB000]/15 hover:bg-[#FFB000]/25 text-[#FFB000] border border-[#D18A13]"
              >
                Inspect
              </Link>
              <Link
                to="/digital-twin"
                className="flex-1 text-center text-xs py-1.5 rounded-lg bg-[#163750] hover:bg-[#163750] text-[#F4F7FA]"
              >
                3D View
              </Link>
            </div>
          </div>
        ))}
      </div>
      <p className="text-[11px] text-[#8296AA]">
        * Electrical and temperature readings are synthetic academic demonstration telemetry — not physical IoT sensor data.
      </p>
    </div>
  );
}

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Droplets,
  Gauge,
  Loader2,
  Moon,
  Plus,
  RefreshCw,
  Sun,
  Thermometer,
  Wind,
  Zap,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { api } from '../api';
import AddPanelModal from '../components/AddPanelModal';
import PanelDataSyncBar from '../components/PanelDataSyncBar';
import SolarArray3DViewer from '../components/SolarArray3DViewer';
import TelemetrySimulationBadge from '../components/TelemetrySimulationBadge';
import { useTelemetryPolling } from '../hooks/useTelemetryPolling';
import type { PanelIntelligenceResponse, PanelRecord, PredictiveAnalysis } from '../types';

export default function PerformanceMonitoring() {
  const [panels, setPanels] = useState<PanelRecord[]>([]);
  const [selectedPanelId, setSelectedPanelId] = useState(
    () => window.localStorage.getItem('impeccable_selected_panel') || 'PANEL-015'
  );
  const [detail, setDetail] = useState<PanelIntelligenceResponse | null>(null);
  const [overview, setOverview] = useState<PredictiveAnalysis[]>([]);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [simulating, setSimulating] = useState(false);
  const [simMessage, setSimMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [addOpen, setAddOpen] = useState(false);

  const {
    activePanels,
    latestByPanel,
    scheduler,
    lastPolledAt,
    error: pollError,
    isStale,
    refreshNow,
  } = useTelemetryPolling(2000);

  useEffect(() => {
    if (activePanels.length === 0) return;
    setPanels(activePanels);
    if (!activePanels.some((p) => p.panel_id === selectedPanelId)) {
      const fallback = activePanels.find((p) => p.panel_id === 'PANEL-015')?.panel_id || activePanels[0].panel_id;
      setSelectedPanelId(fallback);
      window.localStorage.setItem('impeccable_selected_panel', fallback);
    }
  }, [activePanels, selectedPanelId]);

  const handleSelectPanel = (pid: string) => {
    setSelectedPanelId(pid);
    window.localStorage.setItem('impeccable_selected_panel', pid);
  };

  const loadPanelDetail = useCallback(async (pid: string) => {
    setLoadingDetail(true);
    try {
      const [res, ov] = await Promise.all([
        api.getPanelDetail(pid),
        api.getPredictiveOverview(),
      ]);
      setDetail(res);
      setOverview(ov.items);
      setError(null);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to load panel telemetry.');
    } finally {
      setLoadingDetail(false);
    }
  }, []);

  useEffect(() => {
    api
      .getPanels()
      .then((p) => {
        setPanels(p.items);
        if (p.items.length > 0 && !p.items.some((x) => x.panel_id === selectedPanelId)) {
          setSelectedPanelId(p.items[0].panel_id);
        }
      })
      .catch((err: unknown) =>
        setError(err instanceof Error ? err.message : 'Unable to load performance data.')
      );
  }, []);

  useEffect(() => {
    if (!selectedPanelId) return;
    setSimMessage(null);
    loadPanelDetail(selectedPanelId);
  }, [selectedPanelId, loadPanelDetail]);

  const handleSimulateBucket = async () => {
    if (!selectedPanelId) return;
    setSimulating(true);
    setSimMessage(null);
    setError(null);
    try {
      const res = await api.simulatePanelTelemetry(selectedPanelId);
      const tsLabel = new Date(res.reading.timestamp).toLocaleString();
      setSimMessage(
        res.created
          ? `Generated & saved new simulated hour bucket (${tsLabel}) for ${selectedPanelId}.`
          : `Existing hour bucket (${tsLabel}) returned — duplicate prevented.`
      );
      await loadPanelDetail(selectedPanelId);
      await refreshNow();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Simulation failed.');
    } finally {
      setSimulating(false);
    }
  };

  const livePanels = useMemo(
    () =>
      panels.map((p) =>
        latestByPanel[p.panel_id]
          ? { ...p, latest_telemetry: latestByPanel[p.panel_id] }
          : p
      ),
    [panels, latestByPanel]
  );

  const liveTelemetry = useMemo(() => {
    const base = detail?.telemetry || [];
    const polled = latestByPanel[selectedPanelId];
    if (!polled) return base;
    const polledMs = new Date(polled.recorded_at || polled.timestamp).getTime();
    if (base.some((t) => new Date(t.recorded_at || t.timestamp).getTime() === polledMs)) return base;
    return [...base, polled]
      .sort(
        (a, b) =>
          new Date(a.recorded_at || a.timestamp).getTime() -
          new Date(b.recorded_at || b.timestamp).getTime()
      )
      .slice(-48);
  }, [detail?.telemetry, latestByPanel, selectedPanelId]);

  const liveDetail = useMemo(
    () => (detail ? { ...detail, telemetry: liveTelemetry } : null),
    [detail, liveTelemetry]
  );

  const latest = liveTelemetry[liveTelemetry.length - 1];
  const isNighttime = latest !== undefined && latest.irradiance_wm2 <= 0;
  const profile = detail?.simulation_profile;
  const chartRows = liveTelemetry.map((t) => ({
    ...t,
    hour: new Date(t.timestamp).toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    }),
  }));
  const riskChart = overview.slice(0, 10).map((item) => ({
    panel: item.panel_id.replace('PANEL-', 'P'),
    riskIndex: item.maintenance_risk.heuristic_index,
  }));

  const kpis = [
    { label: 'Voltage', value: latest ? `${latest.voltage_v.toFixed(2)} V` : '—', icon: Zap },
    { label: 'Current', value: latest ? `${latest.current_a.toFixed(2)} A` : '—', icon: Gauge },
    { label: 'Power', value: latest ? `${latest.power_w.toFixed(1)} W` : '—', icon: Activity },
    { label: 'Irradiance', value: latest ? `${latest.irradiance_wm2.toFixed(0)} W/m²` : '—', icon: Sun },
    { label: 'Panel Temp', value: latest ? `${latest.panel_temp_c.toFixed(1)} °C` : '—', icon: Thermometer },
    { label: 'Ambient Temp', value: latest ? `${latest.ambient_temp_c.toFixed(1)} °C` : '—', icon: Thermometer },
    { label: 'Humidity', value: latest ? `${latest.humidity_pct.toFixed(1)} %` : '—', icon: Droplets },
    { label: 'Wind Speed', value: latest ? `${latest.wind_speed_ms.toFixed(1)} m/s` : '—', icon: Wind },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#F4F7FA] tracking-tight">
            Performance <span className="text-[#FFB000]">Monitoring</span>
          </h1>
          <p className="text-sm text-[#B8C7D9] mt-1">
            Synthetic electrical and environmental telemetry for virtual solar panels.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="text-xs text-[#B8C7D9]" htmlFor="perf-panel-select">
            Virtual Panel
          </label>
          <select
            id="perf-panel-select"
            value={selectedPanelId}
            onChange={(e) => handleSelectPanel(e.target.value)}
            className="rounded-lg solar-input border px-3 py-2 text-sm focus:outline-none"
          >
            {panels.map((p) => (
              <option key={p.panel_id} value={p.panel_id}>
                {p.panel_id} ({p.status})
              </option>
            ))}
          </select>
          <button
            onClick={handleSimulateBucket}
            disabled={simulating || !selectedPanelId}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg solar-btn-secondary border text-xs font-semibold disabled:opacity-50"
          >
            {simulating ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin text-[#FFB000]" />
            ) : (
              <RefreshCw className="w-3.5 h-3.5 text-[#FFB000]" />
            )}
            <span>Simulate Current Hour</span>
          </button>
          <button
            type="button"
            onClick={() => setAddOpen(true)}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg solar-btn-primary text-xs font-semibold"
          >
            <Plus className="w-3.5 h-3.5" /> Add Panel
          </button>
        </div>
      </div>

      <AddPanelModal
        open={addOpen}
        onClose={() => setAddOpen(false)}
        onCreated={async (panel) => {
          setPanels((prev) => (prev.some((p) => p.panel_id === panel.panel_id) ? prev : [...prev, panel]));
          handleSelectPanel(panel.panel_id);
          await refreshNow();
        }}
      />

      <div className="rounded-xl bg-[#FFB000]/10 border border-[#D18A13] p-3.5 text-xs text-[#FFC928] flex items-start gap-2.5">
        <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-[#FFB000]" />
        <span>
          <strong>SIMULATED DATA:</strong> All voltage, current, power, irradiance, temperature, humidity,
          and wind speed readings below are synthetically generated for academic demonstration. They are
          not live IoT sensor readings and are completely independent from uploaded image predictions.
        </span>
      </div>

      <TelemetrySimulationBadge
        scheduler={scheduler}
        activePanelCount={livePanels.length}
        lastPolledAt={lastPolledAt}
        error={pollError}
        isStale={isStale}
      />

      <PanelDataSyncBar
        panelId={selectedPanelId}
        latestReading={latest}
        scheduler={scheduler}
        lastPolledAt={lastPolledAt}
        error={pollError}
      />

      {simMessage && (
        <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/35 p-3 text-xs text-emerald-200">
          {simMessage}
        </div>
      )}

      {/* Selected Panel Simulation Profile & Timestamp */}
      {latest && (
        <div className="rounded-xl solar-card border border-[#38536B] px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex flex-wrap items-center gap-3 text-[#B8C7D9]">
            <span>
              Latest Stored Bucket:{' '}
              <strong className="text-[#F4F7FA] font-mono">
                {new Date(latest.timestamp).toLocaleString()}
              </strong>
            </span>
            {profile && (
              <>
                <span className="text-[#8296AA]">•</span>
                <span>
                  Rated: <strong className="text-[#FFC928] font-mono">{profile.rated_power_w} W</strong>
                </span>
                <span>
                  Eff. Factor: <strong className="text-[#F4F7FA] font-mono">{profile.efficiency_factor.toFixed(2)}</strong>
                </span>
                <span>
                  Thermal Offset: <strong className="text-[#F4F7FA] font-mono">+{profile.thermal_offset_c.toFixed(1)} °C</strong>
                </span>
              </>
            )}
          </div>
          {isNighttime && (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#163750] border border-[#38536B] text-[#B8C7D9]">
              <Moon className="w-3.5 h-3.5 text-[#FFC928]" /> Nighttime reading — 0 W expected
            </span>
          )}
        </div>
      )}

      {!loadingDetail && detail && detail.telemetry.length === 0 && (
        <div className="rounded-xl solar-card border border-dashed border-[#38536B] p-6 text-center text-sm text-[#B8C7D9]">
          No simulated telemetry records stored for {selectedPanelId} yet. Click{' '}
          <strong className="text-[#FFC928]">Simulate Current Hour</strong> to generate one.
        </div>
      )}

      {error && (
        <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 p-3 text-sm text-rose-200">
          {error}
        </div>
      )}

      {/* 8 Simulated Telemetry KPI Cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        {kpis.map(({ label, value, icon: Icon }) => (
          <div key={label} className="rounded-xl solar-card border border-[#38536B] p-4 space-y-1.5">
            <div className="flex items-center justify-between text-xs text-[#B8C7D9]">
              <span>{label}</span>
              <Icon className="w-4 h-4 text-[#FFB000]" />
            </div>
            <div className="text-xl font-bold text-[#F4F7FA] font-mono">{value}</div>
            <div className="text-[10px] uppercase tracking-wider text-[#FFC928]/85">Simulated Data</div>
          </div>
        ))}
      </div>

      {/* Interactive 3D Virtual Solar Panel Array */}
      {livePanels.length > 0 && (
        <SolarArray3DViewer
          panels={livePanels}
          selectedPanelId={selectedPanelId}
          detail={liveDetail}
          onSelectPanel={handleSelectPanel}
        />
      )}

      {/* Time-Series Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="rounded-xl solar-card border border-[#38536B] p-5">
          <div className="flex items-center justify-between mb-3">
            <div>
              <h2 className="font-semibold text-[#F4F7FA]">Power (W) & Irradiance (W/m²)</h2>
              <p className="text-xs text-[#B8C7D9]">24h simulated profile for {selectedPanelId}</p>
            </div>
            <span className="text-[10px] px-2 py-0.5 rounded-full bg-[#FFB000]/15 text-[#FFC928] border border-[#D18A13]">
              Simulated
            </span>
          </div>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={chartRows}>
                <defs>
                  <linearGradient id="powerGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#FFB000" stopOpacity={0.35} />
                    <stop offset="95%" stopColor="#FFB000" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#243F59" />
                <XAxis dataKey="hour" stroke="#B8C7D9" fontSize={11} />
                <YAxis stroke="#B8C7D9" fontSize={11} />
                <Tooltip
                  contentStyle={{ backgroundColor: '#102C46', border: '1px solid #D18A13', borderRadius: 8 }}
                />
                <Legend />
                <Area type="monotone" dataKey="power_w" name="Power (W)" stroke="#FFB000" fill="url(#powerGrad)" strokeWidth={2} />
                <Line type="monotone" dataKey="irradiance_wm2" name="Irradiance (W/m²)" stroke="#F97316" dot={false} strokeWidth={2} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-xl solar-card border border-[#38536B] p-5">
          <div className="flex items-center justify-between mb-3">
            <div>
              <h2 className="font-semibold text-[#F4F7FA]">Voltage (V) & Current (A)</h2>
              <p className="text-xs text-[#B8C7D9]">24h simulated electrical readings for {selectedPanelId}</p>
            </div>
            <span className="text-[10px] px-2 py-0.5 rounded-full bg-[#FFB000]/15 text-[#FFC928] border border-[#D18A13]">
              Simulated
            </span>
          </div>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={chartRows}>
                <CartesianGrid strokeDasharray="3 3" stroke="#243F59" />
                <XAxis dataKey="hour" stroke="#B8C7D9" fontSize={11} />
                <YAxis stroke="#B8C7D9" fontSize={11} />
                <Tooltip
                  contentStyle={{ backgroundColor: '#102C46', border: '1px solid #D18A13', borderRadius: 8 }}
                />
                <Legend />
                <Line type="monotone" dataKey="voltage_v" name="Voltage (V)" stroke="#FFC928" dot={false} strokeWidth={2} />
                <Line type="monotone" dataKey="current_a" name="Current (A)" stroke="#F97316" dot={false} strokeWidth={2} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-xl solar-card border border-[#38536B] p-5">
          <h2 className="font-semibold text-[#F4F7FA] mb-1">Temperature (°C), Humidity (%) & Wind (m/s)</h2>
          <p className="text-xs text-[#B8C7D9] mb-3">Environmental conditions (simulated)</p>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={chartRows}>
                <CartesianGrid strokeDasharray="3 3" stroke="#243F59" />
                <XAxis dataKey="hour" stroke="#B8C7D9" fontSize={11} />
                <YAxis stroke="#B8C7D9" fontSize={11} />
                <Tooltip
                  contentStyle={{ backgroundColor: '#102C46', border: '1px solid #D18A13', borderRadius: 8 }}
                />
                <Legend />
                <Line type="monotone" dataKey="panel_temp_c" name="Panel Temp (°C)" stroke="#F97316" dot={false} strokeWidth={2} />
                <Line type="monotone" dataKey="ambient_temp_c" name="Ambient Temp (°C)" stroke="#FFC928" dot={false} strokeWidth={2} />
                <Line type="monotone" dataKey="humidity_pct" name="Humidity (%)" stroke="#38BDF8" dot={false} strokeWidth={1.5} />
                <Line type="monotone" dataKey="wind_speed_ms" name="Wind (m/s)" stroke="#34D399" dot={false} strokeWidth={1.5} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-xl solar-card border border-[#38536B] p-5">
          <h2 className="font-semibold text-[#F4F7FA] mb-1">Heuristic Rule-Based Risk Index</h2>
          <p className="text-xs text-[#B8C7D9] mb-3">
            Academic demonstration index (0–100) from simulated telemetry — not validated failure probability.
          </p>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={riskChart}>
                <CartesianGrid strokeDasharray="3 3" stroke="#243F59" />
                <XAxis dataKey="panel" stroke="#B8C7D9" fontSize={11} />
                <YAxis domain={[0, 100]} stroke="#B8C7D9" fontSize={11} />
                <Tooltip
                  contentStyle={{ backgroundColor: '#102C46', border: '1px solid #D18A13', borderRadius: 8 }}
                />
                <Bar dataKey="riskIndex" name="Heuristic Index" fill="#FFB000" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Monitoring Summary Table */}
      <div className="overflow-x-auto rounded-xl solar-card border border-[#38536B] p-5">
        <h2 className="font-semibold text-[#F4F7FA] mb-3">Virtual Panel Monitoring Summary (Simulated)</h2>
        <table className="w-full text-sm text-left">
          <thead className="text-xs text-[#B8C7D9] uppercase border-b border-[#38536B]">
            <tr>
              <th className="py-2 pr-4">Panel</th>
              <th className="py-2 pr-4">Avg Daytime Power*</th>
              <th className="py-2 pr-4">Peak Panel Temp*</th>
              <th className="py-2 pr-4">Trend*</th>
              <th className="py-2 pr-4">Threshold Alerts*</th>
              <th className="py-2">Heuristic Index*</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#38536B]/55">
            {overview.map((item) => (
              <tr
                key={item.panel_id}
                onClick={() => setSelectedPanelId(item.panel_id)}
                className={`cursor-pointer hover:bg-[#163750]/60 ${
                  selectedPanelId === item.panel_id ? 'bg-[#FFB000]/10' : ''
                }`}
              >
                <td className="py-2.5 pr-4 font-mono text-xs text-[#FFB000]">{item.panel_id}</td>
                <td className="py-2.5 pr-4 text-xs text-[#F4F7FA]">
                  {item.summary_metrics?.avg_daytime_power_w ?? 0} W
                </td>
                <td className="py-2.5 pr-4 text-xs text-[#F4F7FA]">
                  {item.summary_metrics?.peak_panel_temp_c ?? 0}°C
                </td>
                <td className="py-2.5 pr-4 text-xs capitalize text-[#B8C7D9]">
                  {item.performance_trend.direction} ({item.performance_trend.change_pct}%)
                </td>
                <td className="py-2.5 pr-4 text-xs text-[#FFC928]">{item.threshold_alerts.length}</td>
                <td className="py-2.5 text-xs">
                  <span
                    className={`px-2 py-0.5 rounded-full font-semibold ${
                      item.maintenance_risk.level === 'critical'
                        ? 'bg-rose-500/20 text-rose-300'
                        : item.maintenance_risk.level === 'high'
                        ? 'bg-[#F97316]/20 text-[#F97316]'
                        : item.maintenance_risk.level === 'medium'
                        ? 'bg-[#FFB000]/20 text-[#FFC928]'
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
        <p className="text-[11px] text-[#8296AA] mt-3">
          * Simulated academic demonstration metrics — not measured from physical solar hardware.
        </p>
      </div>
    </div>
  );
}

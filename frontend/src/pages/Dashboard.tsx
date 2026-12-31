import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Cpu,
  Droplets,
  Gauge,
  ScanSearch,
  Sun,
  Thermometer,
  Wind,
  Wrench,
  Zap,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { api } from '../api';
import PanelDataSyncBar from '../components/PanelDataSyncBar';
import TelemetrySimulationBadge from '../components/TelemetrySimulationBadge';
import { useTelemetryPolling } from '../hooks/useTelemetryPolling';
import type {
  AlertItem,
  InspectionSummary,
  MaintenanceTask,
  ModelsStatusResponse,
  PanelIntelligenceResponse,
  PanelRecord,
  TelemetryPoint,
} from '../types';

export default function Dashboard() {
  const [panels, setPanels] = useState<PanelRecord[]>([]);
  const [inspections, setInspections] = useState<InspectionSummary[]>([]);
  const [alerts, setAlerts] = useState<AlertItem[]>([]);
  const [tasks, setTasks] = useState<MaintenanceTask[]>([]);
  const [modelsStatus, setModelsStatus] = useState<ModelsStatusResponse | null>(null);
  const [samplePanel, setSamplePanel] = useState<PanelIntelligenceResponse | null>(null);
  const [selectedPanelId, setSelectedPanelId] = useState<string>(
    () => window.localStorage.getItem('impeccable_selected_panel') || 'PANEL-015'
  );
  const [liveSeries, setLiveSeries] = useState<TelemetryPoint[]>([]);
  const [error, setError] = useState<string | null>(null);

  const {
    activePanels,
    latestByPanel,
    scheduler,
    lastPolledAt,
    loading: pollLoading,
    error: pollError,
    isStale,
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

  useEffect(() => {
    let mounted = true;
    Promise.all([
      api.getPanels(),
      api.getInspectionHistory(8),
      api.getAlerts(),
      api.getMaintenanceTasks(),
      api.getModelsStatus(),
    ])
      .then(([p, h, a, t, m]) => {
        if (!mounted) return;
        setPanels(p.items);
        setInspections(h.items);
        setAlerts(a.items);
        setTasks(t.items);
        setModelsStatus(m);
        setError(null);
      })
      .catch((err) => {
        if (mounted) setError(err.message || 'Backend service unavailable');
      });
    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    let mounted = true;
    api
      .getPanelDetail(selectedPanelId)
      .then((pd) => {
        if (!mounted) return;
        setSamplePanel(pd);
        setLiveSeries(pd.telemetry);
      })
      .catch((err) => {
        if (mounted) setError(err.message || 'Unable to load panel telemetry');
      });
    return () => {
      mounted = false;
    };
  }, [selectedPanelId]);

  useEffect(() => {
    const polled = latestByPanel[selectedPanelId];
    if (!polled) return;
    const polledMs = new Date(polled.recorded_at || polled.timestamp).getTime();
    setLiveSeries((prev) => {
      if (prev.some((pt) => new Date(pt.recorded_at || pt.timestamp).getTime() === polledMs)) {
        return prev;
      }
      const next = [...prev, polled].sort(
        (a, b) =>
          new Date(a.recorded_at || a.timestamp).getTime() -
          new Date(b.recorded_at || b.timestamp).getTime()
      );
      return next.slice(-48);
    });
  }, [latestByPanel, selectedPanelId]);

  const openTasks = tasks.filter((t) => t.status !== 'completed' && t.status !== 'cancelled').length;
  const latestInsp = inspections[0];
  const latestTel = latestByPanel[selectedPanelId] || liveSeries[liveSeries.length - 1] || samplePanel?.telemetry[samplePanel.telemetry.length - 1];

  const chartData = useMemo(
    () =>
      liveSeries.map((t) => ({
        hour: new Date(t.timestamp).toLocaleTimeString([], {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
        }),
        power: t.power_w,
        irradiance: t.irradiance_wm2,
      })),
    [liveSeries]
  );

  const emptyVal = pollLoading ? 'Loading...' : 'No telemetry available';
  const telemetryCards = [
    { label: 'Simulated Voltage', value: latestTel ? `${latestTel.voltage_v.toFixed(2)} V` : emptyVal, icon: Zap },
    { label: 'Simulated Current', value: latestTel ? `${latestTel.current_a.toFixed(2)} A` : emptyVal, icon: Gauge },
    { label: 'Simulated Power', value: latestTel ? `${latestTel.power_w.toFixed(1)} W` : emptyVal, icon: Activity },
    { label: 'Simulated Irradiance', value: latestTel ? `${latestTel.irradiance_wm2.toFixed(0)} W/m²` : emptyVal, icon: Sun },
    { label: 'Simulated Panel Temp', value: latestTel ? `${latestTel.panel_temp_c.toFixed(1)} °C` : emptyVal, icon: Thermometer },
    { label: 'Simulated Ambient Temp', value: latestTel ? `${latestTel.ambient_temp_c.toFixed(1)} °C` : emptyVal, icon: Thermometer },
    { label: 'Humidity', value: latestTel ? `${latestTel.humidity_pct.toFixed(1)} %` : emptyVal, icon: Droplets },
    { label: 'Wind Speed', value: latestTel ? `${latestTel.wind_speed_ms.toFixed(1)} m/s` : emptyVal, icon: Wind },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#F4F7FA] tracking-tight">
            IMPECCABLE <span className="text-[#FFB000]">Dashboard</span>
          </h1>
          <p className="text-sm text-[#B8C7D9] mt-1">
            Approved academic scope: real dual-model image classification paired with clearly labeled simulated telemetry.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link
            to="/inspection"
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg solar-btn-primary text-[#071A2B] font-semibold text-sm transition-colors"
          >
            <ScanSearch className="w-4 h-4" /> AI Fault Classification
          </Link>
          <Link
            to="/performance"
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#0B2238] hover:bg-[#163750] border border-[#38536B] text-[#F4F7FA] font-medium text-sm transition-colors"
          >
            Performance Monitoring <ArrowRight className="w-4 h-4" />
          </Link>
        </div>
      </div>

      {error && (
        <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 p-4 text-sm text-rose-200 flex items-center gap-3">
          <AlertTriangle className="w-5 h-5 shrink-0 text-rose-400" />
          <div>
            <strong>Backend unavailable:</strong> {error}. Start FastAPI with{' '}
            <code className="text-xs bg-[#0B2238] px-1.5 py-0.5 rounded">
              python -m uvicorn app.main:app --port 8000
            </code>
            .
          </div>
        </div>
      )}

      {/* Core AI Classification KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="rounded-xl solar-card border border-[#38536B] p-5">
          <div className="flex items-center justify-between text-xs text-[#B8C7D9]">
            <span>Total Inspections</span>
            <ScanSearch className="w-4 h-4 text-[#FFB000]" />
          </div>
          <div className="text-3xl font-bold text-[#F4F7FA] mt-2">{inspections.length}</div>
          <div className="text-xs text-[#B8C7D9] mt-2">
            {panels.length} virtual panel IDs configured
          </div>
        </div>

        <div className="rounded-xl solar-card border border-[#38536B] p-5">
          <div className="flex items-center justify-between text-xs text-[#B8C7D9]">
            <span>Trained Vision Models</span>
            <Cpu className="w-4 h-4 text-emerald-400" />
          </div>
          <div className="text-3xl font-bold text-[#F4F7FA] mt-2">
            {modelsStatus?.all_loaded ? '2 / 2' : '0 / 2'}
          </div>
          <div className="text-xs text-[#B8C7D9] mt-2">
            InceptionV3 & IncepViT · <span className="text-[#FFB000] font-mono">{modelsStatus?.device ?? '—'}</span>
          </div>
        </div>

        <div className="rounded-xl solar-card border border-[#FFB000]/60 p-5">
          <div className="flex items-center justify-between text-xs text-[#FFB000] font-semibold">
            <span>Latest InceptionV3 Result</span>
          </div>
          <div className="text-xl font-bold text-[#F4F7FA] mt-2 truncate">
            {latestInsp ? latestInsp.inception_v3.predicted_class : '—'}
          </div>
          <div className="text-xs text-[#FFC928] mt-2">
            {latestInsp ? `${latestInsp.inception_v3.confidence_percent.toFixed(1)}% confidence` : 'No inspection yet'}
          </div>
        </div>

        <div className="rounded-xl solar-card border border-[#F97316]/65 p-5">
          <div className="flex items-center justify-between text-xs text-[#F97316] font-semibold">
            <span>Latest IncepViT Result</span>
            <Wrench className="w-4 h-4 text-[#FFB000]" />
          </div>
          <div className="text-xl font-bold text-[#F4F7FA] mt-2 truncate">
            {latestInsp ? latestInsp.incep_vit.predicted_class : '—'}
          </div>
          <div className="text-xs text-[#B8C7D9] mt-2">
            {latestInsp ? `${latestInsp.incep_vit.confidence_percent.toFixed(1)}% · ` : ''}
            {openTasks} open task{openTasks === 1 ? '' : 's'}
          </div>
        </div>
      </div>

      {/* Simulated Telemetry KPI Grid */}
      <div className="space-y-3">
        <TelemetrySimulationBadge
          scheduler={scheduler}
          activePanelCount={panels.length}
          lastPolledAt={lastPolledAt}
          error={pollError}
          isStale={isStale}
        />
        <PanelDataSyncBar
          panelId={selectedPanelId}
          latestReading={latestTel}
          scheduler={scheduler}
          lastPolledAt={lastPolledAt}
          error={pollError}
        />
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-3">
            <h2 className="text-sm font-semibold text-[#F4F7FA]">
              Virtual Panel Readings ({selectedPanelId})
            </h2>
            <select
              value={selectedPanelId}
              onChange={(e) => handleSelectPanel(e.target.value)}
              aria-label="Dashboard virtual panel selector"
              className="rounded-lg solar-input border px-2.5 py-1 text-xs focus:outline-none"
            >
              {(panels.length > 0 ? panels : [{ panel_id: 'PANEL-015', status: 'critical' } as PanelRecord]).map((p) => (
                <option key={p.panel_id} value={p.panel_id}>
                  {p.panel_id} ({p.status})
                </option>
              ))}
            </select>
          </div>
          <span className="text-[11px] px-2.5 py-0.5 rounded-full bg-[#FFB000]/15 text-[#FFC928] border border-[#D18A13]">
            SIMULATED DATA — Not Physical Sensors
          </span>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {telemetryCards.map(({ label, value, icon: Icon }) => (
            <div key={label} className="rounded-xl solar-card border border-[#38536B] p-3.5">
              <div className="flex items-center justify-between text-[11px] text-[#B8C7D9]">
                <span>{label}</span>
                <Icon className="w-3.5 h-3.5 text-[#FFB000]" />
              </div>
              <div className="text-lg font-bold text-[#F4F7FA] font-mono mt-1">{value}</div>
              <div className="text-[10px] text-[#8296AA]">Simulated</div>
            </div>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Simulated Performance Chart */}
        <div className="lg:col-span-2 rounded-xl solar-card border border-[#38536B] p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="font-semibold text-[#F4F7FA]">Simulated Power Profile ({selectedPanelId})</h2>
              <p className="text-xs text-[#B8C7D9]">Independent synthetic telemetry for academic demonstration</p>
            </div>
            <span className="text-[11px] px-2 py-0.5 rounded-full bg-[#FFB000]/15 text-[#FFC928] border border-[#D18A13]">
              SIMULATED DATA
            </span>
          </div>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={chartData}>
                <defs>
                  <linearGradient id="dashPowerGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#FFB000" stopOpacity={0.4} />
                    <stop offset="95%" stopColor="#FFB000" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#243F59" />
                <XAxis dataKey="hour" stroke="#B8C7D9" fontSize={11} />
                <YAxis stroke="#B8C7D9" fontSize={11} />
                <Tooltip
                  contentStyle={{ backgroundColor: '#102C46', border: '1px solid #D18A13', borderRadius: 8 }}
                />
                <Area type="monotone" dataKey="power" name="Power (W)" stroke="#FFB000" strokeWidth={2} fill="url(#dashPowerGrad)" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Active Rule-Based Alerts */}
        <div className="rounded-xl solar-card border border-[#38536B] p-5 flex flex-col">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-semibold text-[#F4F7FA]">Active Alerts & Recommendations</h2>
            <Link to="/alerts" className="text-xs text-[#FFC928] hover:underline">
              View all
            </Link>
          </div>
          <div className="space-y-3 flex-1 overflow-y-auto max-h-64">
            {alerts.length === 0 ? (
              <div className="text-sm text-[#B8C7D9] flex items-center gap-2 py-8 justify-center">
                <CheckCircle2 className="w-4 h-4 text-emerald-400" /> No active alerts
              </div>
            ) : (
              alerts.slice(0, 5).map((a) => (
                <div
                  key={a.alert_id}
                  className="p-3 rounded-lg bg-[#0B2238] border border-[#38536B] space-y-1"
                >
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-mono text-[#FFB000]">{a.panel_id}</span>
                    <span
                      className={`px-1.5 py-0.5 rounded uppercase text-[10px] font-semibold ${
                        a.severity === 'critical'
                          ? 'bg-rose-500/20 text-rose-300'
                          : 'bg-[#FFB000]/20 text-[#FFC928]'
                      }`}
                    >
                      {a.severity}
                    </span>
                  </div>
                  <div className="text-sm font-medium text-[#F4F7FA]">{a.title}</div>
                  <div className="text-xs text-[#B8C7D9] line-clamp-2">{a.message}</div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

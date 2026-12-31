import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Activity, AlertTriangle, Loader2, Plus, RefreshCw, ScanSearch } from 'lucide-react';
import { api } from '../api';
import AddPanelModal from '../components/AddPanelModal';
import SolarArray3DViewer from '../components/SolarArray3DViewer';
import TelemetrySimulationBadge from '../components/TelemetrySimulationBadge';
import { useTelemetryPolling } from '../hooks/useTelemetryPolling';
import type { PanelIntelligenceResponse, PanelRecord } from '../types';

export default function Array3DView() {
  const [panels, setPanels] = useState<PanelRecord[]>([]);
  const [selectedPanelId, setSelectedPanelId] = useState(
    () => window.localStorage.getItem('impeccable_selected_panel') || 'PANEL-015'
  );
  const [detail, setDetail] = useState<PanelIntelligenceResponse | null>(null);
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
    try {
      const res = await api.getPanelDetail(pid);
      setDetail(res);
      setError(null);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to load panel telemetry.');
    }
  }, []);

  useEffect(() => {
    api
      .getPanels()
      .then((res) => {
        setPanels(res.items);
        if (res.items.length > 0 && !res.items.some((p) => p.panel_id === selectedPanelId)) {
          setSelectedPanelId(res.items[0].panel_id);
        }
      })
      .catch((err: unknown) =>
        setError(err instanceof Error ? err.message : 'Unable to load virtual panels.')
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

  const liveDetail = useMemo(() => {
    if (!detail) return null;
    const polled = latestByPanel[selectedPanelId];
    if (!polled) return detail;
    if (detail.telemetry.some((t) => t.timestamp === polled.timestamp)) return detail;
    return {
      ...detail,
      telemetry: [...detail.telemetry, polled].slice(-48),
    };
  }, [detail, latestByPanel, selectedPanelId]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#F4F7FA] tracking-tight">
            3D <span className="text-[#FFB000]">View</span>
          </h1>
          <p className="text-sm text-[#B8C7D9] mt-1">
            Interactive 4 × 6 virtual solar panel array synchronized with backend simulated telemetry.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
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
          <Link
            to={`/inspection?panel=${encodeURIComponent(selectedPanelId)}`}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg solar-btn-primary text-xs font-semibold"
          >
            <ScanSearch className="w-3.5 h-3.5" /> Inspect Panel
          </Link>
          <Link
            to="/performance"
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#0B2238] hover:bg-[#163750] border border-[#38536B] text-[#F4F7FA] text-xs font-medium"
          >
            <Activity className="w-3.5 h-3.5 text-[#FFB000]" /> Charts
          </Link>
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
          <strong>SIMULATED DATA:</strong> This 3D view visualizes the {livePanels.length} active virtual solar panels and their
          synthetically generated telemetry. It does not represent physical IoT sensors or hardware control.
        </span>
      </div>

      {simMessage && (
        <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/35 p-3 text-xs text-emerald-200">
          {simMessage}
        </div>
      )}

      {error && (
        <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 p-3 text-sm text-rose-200">
          {error}
        </div>
      )}

      <TelemetrySimulationBadge
        scheduler={scheduler}
        activePanelCount={livePanels.length}
        lastPolledAt={lastPolledAt}
        error={pollError}
        isStale={isStale}
      />

      <SolarArray3DViewer
        panels={livePanels}
        selectedPanelId={selectedPanelId}
        detail={liveDetail}
        onSelectPanel={handleSelectPanel}
      />
    </div>
  );
}

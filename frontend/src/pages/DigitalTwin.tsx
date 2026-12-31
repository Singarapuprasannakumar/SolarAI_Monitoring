import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Canvas } from '@react-three/fiber';
import { Html, OrbitControls } from '@react-three/drei';
import { AlertTriangle, CheckCircle2, ScanSearch, Wrench, X } from 'lucide-react';
import { Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { api } from '../api';
import type { PanelIntelligenceResponse, PanelRecord } from '../types';

function statusColor(status: string) {
  if (status === 'critical') return '#f43f5e';
  if (status === 'warning') return '#f59e0b';
  return '#10b981';
}

function PanelMesh({
  panel,
  selected,
  onSelect,
}: {
  panel: PanelRecord;
  selected: boolean;
  onSelect: (panelId: string) => void;
}) {
  const x = (panel.col_index - 2.5) * 2.8;
  const z = (panel.row_index - 1.5) * 2.6;
  const color = statusColor(panel.status);

  return (
    <group position={[x, 0, z]}>
      {/* Support pole */}
      <mesh position={[0, 0.45, 0]}>
        <cylinderGeometry args={[0.08, 0.1, 0.9, 12]} />
        <meshStandardMaterial color="#475569" metalness={0.6} roughness={0.4} />
      </mesh>

      {/* Tilted Solar Panel */}
      <group
        position={[0, 0.95, 0]}
        rotation={[-0.38, 0, 0]}
        onClick={(e) => {
          e.stopPropagation();
          onSelect(panel.panel_id);
        }}
      >
        {/* Aluminum frame */}
        <mesh>
          <boxGeometry args={[2.25, 0.08, 1.45]} />
          <meshStandardMaterial color={selected ? '#FFB000' : '#38536B'} metalness={0.7} roughness={0.3} />
        </mesh>
        {/* Photovoltaic surface */}
        <mesh position={[0, 0.045, 0]}>
          <boxGeometry args={[2.1, 0.02, 1.3]} />
          <meshStandardMaterial
            color={selected ? '#D18A13' : '#102C46'}
            emissive={color}
            emissiveIntensity={selected ? 0.5 : 0.2}
            metalness={0.5}
            roughness={0.2}
          />
        </mesh>
        {/* Status strip */}
        <mesh position={[0, 0.056, 0.62]}>
          <boxGeometry args={[2.0, 0.02, 0.06]} />
          <meshStandardMaterial color={color} emissive={color} emissiveIntensity={0.9} />
        </mesh>
        <Html position={[0, 0.3, 0]} center distanceFactor={14}>
          <button
            onClick={() => onSelect(panel.panel_id)}
            className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold border whitespace-nowrap transition-colors ${
              selected
                ? 'bg-[#FFB000] text-[#071A2B] border-[#FFC928]'
                : 'bg-[#071A2B]/90 text-[#F4F7FA] border-[#38536B] hover:border-[#FFC928]'
            }`}
          >
            {panel.panel_id}
          </button>
        </Html>
      </group>
    </group>
  );
}

export default function DigitalTwin() {
  const [panels, setPanels] = useState<PanelRecord[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<PanelIntelligenceResponse | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .getPanels()
      .then((res) => setPanels(res.items))
      .catch((err) => setError(err.message));
  }, []);

  const handleSelectPanel = async (panelId: string) => {
    setSelectedId(panelId);
    setLoadingDetail(true);
    setToast(null);
    try {
      const data = await api.getPanelDetail(panelId);
      setDetail(data);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to load panel intelligence.');
    } finally {
      setLoadingDetail(false);
    }
  };

  const handleCreateTask = async () => {
    if (!detail) return;
    const latest = detail.latest_inspection;
    const priority =
      detail.panel.status === 'critical'
        ? 'critical'
        : detail.panel.status === 'warning'
        ? 'high'
        : 'medium';
    const task = await api.createMaintenanceTask({
      panel_id: detail.panel.panel_id,
      title: `Digital Twin Follow-up: ${detail.panel.panel_id}`,
      description: latest
        ? `Linked inspection ${latest.inspection_id} (${latest.incep_vit.predicted_class}). Simulated risk index: ${detail.predictive.maintenance_risk.heuristic_index}/100.`
        : `Created from 3D Digital Twin drawer. Simulated risk index: ${detail.predictive.maintenance_risk.heuristic_index}/100.`,
      priority,
      source: 'digital_twin',
      inspection_id: latest?.inspection_id,
      recommended_action: latest?.recommended_action || detail.predictive.maintenance_risk.rationale,
    });
    setToast(`Created work order ${task.task_id} for ${task.panel_id}.`);
    const refreshed = await api.getPanelDetail(detail.panel.panel_id);
    setDetail(refreshed);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h1 className="text-2xl font-bold text-white tracking-tight">3D Solar Digital Twin</h1>
          <p className="text-sm text-[#B8C7D9]">
            Interactive virtual array (24 panels). Click any panel to inspect AI history and simulated telemetry.
          </p>
        </div>
        <div className="flex items-center gap-3 text-xs">
          <span className="flex items-center gap-1.5 text-emerald-300">
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" /> Healthy
          </span>
          <span className="flex items-center gap-1.5 text-amber-300">
            <span className="w-2.5 h-2.5 rounded-full bg-amber-500" /> Warning
          </span>
          <span className="flex items-center gap-1.5 text-rose-300">
            <span className="w-2.5 h-2.5 rounded-full bg-rose-500" /> Critical
          </span>
        </div>
      </div>

      {error && (
        <div className="rounded-lg bg-rose-500/10 border border-rose-500/30 p-3 text-sm text-rose-200 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4" /> {error}
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <div className="xl:col-span-2 h-[560px] rounded-xl overflow-hidden bg-[#071A2B] border border-[#38536B] relative">
          <Canvas camera={{ position: [0, 10, 13], fov: 45 }}>
            <color attach="background" args={['#071A2B']} />
            <ambientLight intensity={0.65} />
            <directionalLight position={[10, 14, 10]} intensity={1.2} />
            <gridHelper args={[24, 24, '#38536B', '#163750']} />
            {panels.map((p) => (
              <PanelMesh
                key={p.panel_id}
                panel={p}
                selected={selectedId === p.panel_id}
                onSelect={handleSelectPanel}
              />
            ))}
            <OrbitControls enableDamping maxPolarAngle={Math.PI / 2.1} minDistance={5} maxDistance={28} />
          </Canvas>
          <div className="absolute bottom-3 left-3 text-[11px] bg-[#071A2B]/85 border border-[#38536B] px-2.5 py-1 rounded text-[#B8C7D9]">
            Drag to orbit · Scroll to zoom · Click a panel for Unified Panel Intelligence (Simulated Telemetry)
          </div>
        </div>

        {/* Selected Panel Detail Drawer */}
        <div className="rounded-xl solar-card border border-[#38536B] p-5 h-[560px] flex flex-col overflow-y-auto">
          {!selectedId ? (
            <div className="m-auto text-center space-y-2 text-[#B8C7D9]">
              <div className="text-sm font-medium text-white">No Panel Selected</div>
              <p className="text-xs">
                Click any panel (e.g., <span className="font-mono text-[#FFB000]">PANEL-015</span>) in the 3D scene to view its inspection history, simulated telemetry, and maintenance actions.
              </p>
            </div>
          ) : loadingDetail || !detail ? (
            <div className="m-auto text-sm text-[#B8C7D9]">Loading {selectedId}...</div>
          ) : (
            <div className="space-y-4">
              <div className="flex items-start justify-between">
                <div>
                  <div className="font-mono text-lg font-bold text-[#FFB000]">{detail.panel.panel_id}</div>
                  <div className="text-xs text-[#B8C7D9]">
                    Row {detail.panel.row_index + 1}, Col {detail.panel.col_index + 1} · Virtual Panel
                  </div>
                </div>
                <button
                  onClick={() => setSelectedId(null)}
                  className="text-[#B8C7D9] hover:text-white p-1"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {toast && (
                <div className="text-xs p-2.5 rounded-lg bg-emerald-500/15 border border-[#38536B] text-emerald-200 flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0" /> {toast}
                </div>
              )}

              <div className="grid grid-cols-2 gap-2.5">
                <div className="p-3 rounded-lg bg-[#0B2238] border border-[#38536B]">
                  <div className="text-[11px] text-[#B8C7D9]">Status</div>
                  <div className="text-sm font-semibold capitalize text-white mt-0.5">
                    {detail.panel.status}
                  </div>
                </div>
                <div className="p-3 rounded-lg bg-[#0B2238] border border-[#38536B]">
                  <div className="text-[11px] text-[#B8C7D9]">Heuristic Risk Index</div>
                  <div className="text-sm font-semibold text-amber-300 mt-0.5">
                    {detail.predictive.maintenance_risk.heuristic_index}/100 ({detail.predictive.maintenance_risk.level})
                  </div>
                </div>
              </div>

              <div className="p-3 rounded-lg bg-[#0B2238] border border-[#38536B] space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-[#F4F7FA] font-medium">Simulated 24h Power (W)</span>
                  <span className="text-[10px] text-amber-300">Simulated</span>
                </div>
                <div className="h-28">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={detail.telemetry}>
                      <XAxis dataKey="timestamp" hide />
                      <YAxis hide />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: '#102C46',
                          border: '1px solid #D18A13',
                          borderRadius: 6,
                          fontSize: 11,
                        }}
                      />
                      <Line type="monotone" dataKey="power_w" stroke="#FFB000" dot={false} strokeWidth={2} />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
                {detail.telemetry.length > 0 && (
                  <div className="grid grid-cols-3 gap-2 text-[11px] text-[#B8C7D9]">
                    <div>Temp: <span className="text-[#F4F7FA]">{detail.telemetry[detail.telemetry.length - 1].panel_temp_c}°C</span></div>
                    <div>Volt: <span className="text-[#F4F7FA]">{detail.telemetry[detail.telemetry.length - 1].voltage_v}V</span></div>
                    <div>Irr: <span className="text-[#F4F7FA]">{detail.telemetry[detail.telemetry.length - 1].irradiance_wm2}</span></div>
                  </div>
                )}
              </div>

              <div className="p-3 rounded-lg bg-[#0B2238] border border-[#38536B] space-y-1.5">
                <div className="text-xs font-medium text-white">Latest AI Inspection</div>
                {detail.latest_inspection ? (
                  <div className="text-xs space-y-1 text-[#F4F7FA]">
                    <div>ID: <span className="font-mono text-[#FFB000]">{detail.latest_inspection.inspection_id}</span></div>
                    <div>InceptionV3: <strong>{detail.latest_inspection.inception_v3.predicted_class}</strong> ({detail.latest_inspection.inception_v3.confidence_percent}%)</div>
                    <div>IncepViT: <strong className="text-emerald-300">{detail.latest_inspection.incep_vit.predicted_class}</strong> ({detail.latest_inspection.incep_vit.confidence_percent}%)</div>
                    <div className="text-[#B8C7D9] pt-1">{detail.latest_inspection.recommended_action}</div>
                  </div>
                ) : (
                  <div className="text-xs text-[#B8C7D9]">No AI inspection linked to this panel yet.</div>
                )}
              </div>

              <div className="flex flex-col gap-2">
                <button
                  onClick={handleCreateTask}
                  className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-amber-200 text-xs font-semibold transition-colors"
                >
                  <Wrench className="w-3.5 h-3.5" /> Create Maintenance Task
                </button>
                <Link
                  to={`/inspection?panel=${encodeURIComponent(detail.panel.panel_id)}`}
                  className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 rounded-lg bg-[#FFB000]/15 hover:bg-[#FFB000]/25 border border-[#38536B] text-[#F4F7FA] text-xs font-semibold transition-colors"
                >
                  <ScanSearch className="w-3.5 h-3.5" /> Inspect This Panel Image
                </Link>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

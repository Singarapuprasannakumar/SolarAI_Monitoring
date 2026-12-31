import { useEffect, useRef, useState } from 'react';
import { Canvas, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import { Box, RotateCcw } from 'lucide-react';
import type { PanelIntelligenceResponse, PanelRecord } from '../types';
import SolarPanelMesh3D from './SolarPanelMesh3D';

type CameraPreset = 'isometric' | 'front' | 'top';

const CAMERA_PRESETS: Record<CameraPreset, { pos: [number, number, number]; target: [number, number, number] }> = {
  isometric: { pos: [11, 9.5, 13], target: [0, 0.7, 0] },
  front: { pos: [0, 4.2, 15.5], target: [0, 0.8, 0] },
  top: { pos: [0, 18.5, 0.1], target: [0, 0, 0] },
};

function CameraController({
  preset,
  resetTick,
}: {
  preset: CameraPreset;
  resetTick: number;
}) {
  const controlsRef = useRef<OrbitControlsImpl | null>(null);
  const { camera } = useThree();

  useEffect(() => {
    const cfg = CAMERA_PRESETS[preset];
    camera.position.set(...cfg.pos);
    if (controlsRef.current) {
      controlsRef.current.target.set(...cfg.target);
      controlsRef.current.update();
    }
  }, [preset, resetTick, camera]);

  return (
    <OrbitControls
      ref={controlsRef}
      enableDamping
      dampingFactor={0.08}
      enablePan
      maxPolarAngle={Math.PI / 2.05}
      minDistance={5}
      maxDistance={30}
    />
  );
}

interface SolarArray3DViewerProps {
  panels: PanelRecord[];
  selectedPanelId: string;
  detail: PanelIntelligenceResponse | null;
  onSelectPanel: (panelId: string) => void;
}

export default function SolarArray3DViewer({
  panels,
  selectedPanelId,
  detail,
  onSelectPanel,
}: SolarArray3DViewerProps) {
  const [preset, setPreset] = useState<CameraPreset>('isometric');
  const [resetTick, setResetTick] = useState(0);

  const selectedPanelRecord =
    detail?.panel || panels.find((p) => p.panel_id === selectedPanelId) || null;
  const latest =
    detail && detail.panel.panel_id === selectedPanelId
      ? detail.telemetry[detail.telemetry.length - 1]
      : selectedPanelRecord?.latest_telemetry || null;

  return (
    <section
      aria-labelledby="array-3d-heading"
      className="rounded-xl solar-card border border-[#38536B] p-5 space-y-4"
    >
      {/* Header & Camera Controls */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div>
          <h2
            id="array-3d-heading"
            className="text-lg font-bold text-[#F4F7FA] flex items-center gap-2"
          >
            <Box className="w-5 h-5 text-[#FFB000]" />
            <span>3D Virtual Solar Panel Array</span>
          </h2>
          <p className="text-xs text-[#B8C7D9] mt-0.5">
            Interactive visualization of {panels.length} active simulated solar panels.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {(['isometric', 'front', 'top'] as CameraPreset[]).map((view) => (
            <button
              key={view}
              type="button"
              onClick={() => {
                setPreset(view);
                setResetTick((t) => t + 1);
              }}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-medium capitalize border transition-colors ${
                preset === view
                  ? 'bg-[#FFB000] text-[#071A2B] border-[#FFC928] font-semibold'
                  : 'bg-[#0B2238] text-[#B8C7D9] border-[#38536B] hover:border-[#FFC928] hover:text-[#F4F7FA]'
              }`}
            >
              {view}
            </button>
          ))}
          <button
            type="button"
            onClick={() => {
              setPreset('isometric');
              setResetTick((t) => t + 1);
            }}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-[#163750] hover:bg-[#1D4563] border border-[#D18A13]/70 text-[#FFC928] transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" /> Reset View
          </button>
        </div>
      </div>

      {/* Status Colour Legend */}
      <div className="flex flex-wrap items-center justify-between gap-3 text-[11px] bg-[#0B2238]/85 border border-[#38536B] rounded-lg px-3.5 py-2">
        <div className="flex flex-wrap items-center gap-4">
          <span className="inline-flex items-center gap-1.5 text-[#FFB000] font-medium">
            <span className="w-2.5 h-2.5 rounded-full bg-[#FFB000]" /> Selected
          </span>
          <span className="inline-flex items-center gap-1.5 text-emerald-300">
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" /> Normal (Simulated)
          </span>
          <span className="inline-flex items-center gap-1.5 text-[#FFC928]">
            <span className="w-2.5 h-2.5 rounded-full bg-[#FFC928]" /> Warning (Simulated)
          </span>
          <span className="inline-flex items-center gap-1.5 text-rose-300">
            <span className="w-2.5 h-2.5 rounded-full bg-rose-500" /> Critical (Simulated)
          </span>
          <span className="inline-flex items-center gap-1.5 text-[#B8C7D9]">
            <span className="w-2.5 h-2.5 rounded-full bg-slate-500" /> No Telemetry
          </span>
        </div>
        <span className="text-[#8296AA]">
          Status colours represent simulated conditions only — not physical sensors.
        </span>
      </div>

      {/* 3D Viewport + Selected Panel Information Drawer */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <div className="xl:col-span-2 h-[420px] rounded-xl overflow-hidden bg-[#071A2B] border border-[#38536B] relative">
          <Canvas shadows dpr={[1, 2]} camera={{ position: [11, 9.5, 13], fov: 44 }}>
            <color attach="background" args={['#071A2B']} />
            <ambientLight intensity={0.55} />
            <hemisphereLight args={['#B8C7D9', '#071A2B', 0.45]} />
            <directionalLight
              position={[10, 15, 10]}
              intensity={1.35}
              castShadow
              shadow-mapSize-width={1024}
              shadow-mapSize-height={1024}
            />
            {/* Ground plane for soft shadows */}
            <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.01, 0]} receiveShadow>
              <planeGeometry args={[36, 26]} />
              <meshStandardMaterial color="#061524" roughness={0.95} />
            </mesh>
            <gridHelper args={[26, 26, '#38536B', '#102C46']} />

            {panels.map((panel) => (
              <SolarPanelMesh3D
                key={panel.panel_id}
                panel={panel}
                selected={selectedPanelId === panel.panel_id}
                onSelect={onSelectPanel}
              />
            ))}

            <CameraController preset={preset} resetTick={resetTick} />
          </Canvas>
          <div className="absolute bottom-2.5 left-3 text-[11px] bg-[#071A2B]/85 border border-[#38536B] px-2.5 py-1 rounded text-[#B8C7D9] pointer-events-none">
            Drag to rotate · Scroll to zoom · Right-drag to pan · Click panel to inspect
          </div>
        </div>

        {/* Panel Information Drawer */}
        <aside className="rounded-xl bg-[#0B2238] border border-[#38536B] p-4 flex flex-col justify-between gap-3">
          {selectedPanelRecord ? (
            <>
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-2 border-b border-[#38536B]/80 pb-3">
                  <div>
                    <div className="text-[10px] uppercase tracking-wider text-[#FFC928] font-semibold">
                      Selected Virtual Panel
                    </div>
                    <div className="font-mono text-lg font-bold text-[#F4F7FA]">
                      {selectedPanelRecord.panel_id}
                    </div>
                    <div className="text-xs text-[#B8C7D9]">
                      Array: <span className="font-mono text-[#F4F7FA]">{selectedPanelRecord.farm_id}</span> · Row{' '}
                      {selectedPanelRecord.row_index + 1}, Col {selectedPanelRecord.col_index + 1}
                    </div>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] uppercase font-semibold border ${
                      selectedPanelRecord.status === 'critical'
                        ? 'bg-rose-500/20 text-rose-300 border-rose-500/40'
                        : selectedPanelRecord.status === 'warning'
                        ? 'bg-[#FFC928]/20 text-[#FFC928] border-[#D18A13]'
                        : 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                    }`}
                  >
                    {selectedPanelRecord.status}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div className="rounded-lg bg-[#102C46] border border-[#38536B] p-2.5">
                    <div className="text-[10px] text-[#8296AA]">Rated Power</div>
                    <div className="font-mono font-bold text-[#FFC928]">
                      {selectedPanelRecord.rated_power_w} W
                    </div>
                  </div>
                  <div className="rounded-lg bg-[#102C46] border border-[#38536B] p-2.5">
                    <div className="text-[10px] text-[#8296AA]">Data Source</div>
                    <div className="font-semibold text-[#FFB000]">SIMULATED DATA</div>
                  </div>
                </div>

                {latest ? (
                  <div className="space-y-2">
                    <div className="text-[11px] text-[#B8C7D9]">
                      Timestamp:{' '}
                      <span className="font-mono text-[#F4F7FA]">
                        {new Date(latest.timestamp).toLocaleString()}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-2 text-xs">
                      <div className="rounded bg-[#071A2B] border border-[#38536B]/70 px-2.5 py-1.5 flex justify-between">
                        <span className="text-[#8296AA]">Voltage</span>
                        <span className="font-mono text-[#F4F7FA]">{latest.voltage_v.toFixed(2)} V</span>
                      </div>
                      <div className="rounded bg-[#071A2B] border border-[#38536B]/70 px-2.5 py-1.5 flex justify-between">
                        <span className="text-[#8296AA]">Current</span>
                        <span className="font-mono text-[#F4F7FA]">{latest.current_a.toFixed(2)} A</span>
                      </div>
                      <div className="rounded bg-[#071A2B] border border-[#38536B]/70 px-2.5 py-1.5 flex justify-between">
                        <span className="text-[#8296AA]">Power</span>
                        <span className="font-mono text-[#FFC928] font-semibold">{latest.power_w.toFixed(1)} W</span>
                      </div>
                      <div className="rounded bg-[#071A2B] border border-[#38536B]/70 px-2.5 py-1.5 flex justify-between">
                        <span className="text-[#8296AA]">Irradiance</span>
                        <span className="font-mono text-[#F4F7FA]">{latest.irradiance_wm2.toFixed(0)} W/m²</span>
                      </div>
                      <div className="rounded bg-[#071A2B] border border-[#38536B]/70 px-2.5 py-1.5 flex justify-between">
                        <span className="text-[#8296AA]">Panel Temp</span>
                        <span className="font-mono text-[#F4F7FA]">{latest.panel_temp_c.toFixed(1)} °C</span>
                      </div>
                      <div className="rounded bg-[#071A2B] border border-[#38536B]/70 px-2.5 py-1.5 flex justify-between">
                        <span className="text-[#8296AA]">Ambient</span>
                        <span className="font-mono text-[#F4F7FA]">{latest.ambient_temp_c.toFixed(1)} °C</span>
                      </div>
                      <div className="rounded bg-[#071A2B] border border-[#38536B]/70 px-2.5 py-1.5 flex justify-between">
                        <span className="text-[#8296AA]">Humidity</span>
                        <span className="font-mono text-[#F4F7FA]">{latest.humidity_pct.toFixed(1)} %</span>
                      </div>
                      <div className="rounded bg-[#071A2B] border border-[#38536B]/70 px-2.5 py-1.5 flex justify-between">
                        <span className="text-[#8296AA]">Wind</span>
                        <span className="font-mono text-[#F4F7FA]">{latest.wind_speed_ms.toFixed(1)} m/s</span>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="text-xs text-[#8296AA] py-4">
                    No stored simulated telemetry for this panel yet.
                  </div>
                )}
              </div>

              <div className="text-[10px] text-[#8296AA] border-t border-[#38536B]/60 pt-2">
                Synchronized with the Virtual Panel selector and 24-hour charts. All values are SIMULATED DATA.
              </div>
            </>
          ) : (
            <div className="m-auto text-xs text-[#8296AA] text-center">
              Select a 3D panel to inspect its simulated readings.
            </div>
          )}
        </aside>
      </div>
    </section>
  );
}

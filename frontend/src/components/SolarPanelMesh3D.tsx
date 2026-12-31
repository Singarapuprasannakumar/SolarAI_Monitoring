import { memo, useMemo, useState } from 'react';
import { Html } from '@react-three/drei';
import type { PanelRecord } from '../types';

export function getSimulatedStatusColor(panel: PanelRecord): string {
  if (!panel.latest_telemetry) return '#64748B'; // Grey: no available telemetry
  if (panel.status === 'critical') return '#F43F5E'; // Red: critical simulated status
  if (panel.status === 'warning') return '#FFC928'; // Yellow: simulated warning
  return '#10B981'; // Green: normal simulated status
}

interface SolarPanelMesh3DProps {
  panel: PanelRecord;
  selected: boolean;
  onSelect: (panelId: string) => void;
}

function SolarPanelMesh3DBase({ panel, selected, onSelect }: SolarPanelMesh3DProps) {
  const [hovered, setHovered] = useState(false);

  // 4 rows x 6 columns centered around origin
  const x = (panel.col_index - 2.5) * 2.85;
  const z = (panel.row_index - 1.5) * 2.65;
  const statusColor = getSimulatedStatusColor(panel);
  const frameColor = selected ? '#FFB000' : hovered ? '#FFC928' : '#7C8EA3';

  // Precompute cell divider positions for realistic PV module grid lines
  const verticalDividers = useMemo(() => [-0.72, -0.36, 0, 0.36, 0.72], []);
  const horizontalDividers = useMemo(() => [-0.34, 0, 0.34], []);

  return (
    <group position={[x, 0, z]}>
      {/* Concrete / steel base pad */}
      <mesh position={[0, 0.03, 0]} receiveShadow>
        <boxGeometry args={[0.55, 0.06, 0.55]} />
        <meshStandardMaterial color="#1E3A5F" metalness={0.4} roughness={0.7} />
      </mesh>

      {/* Support stanchion */}
      <mesh position={[0, 0.48, 0]} castShadow>
        <cylinderGeometry args={[0.075, 0.095, 0.9, 12]} />
        <meshStandardMaterial color="#64748B" metalness={0.75} roughness={0.35} />
      </mesh>

      {/* Tilt mounting bracket */}
      <mesh position={[0, 0.9, -0.05]} rotation={[-0.36, 0, 0]} castShadow>
        <boxGeometry args={[0.45, 0.06, 0.55]} />
        <meshStandardMaterial color="#475569" metalness={0.7} roughness={0.35} />
      </mesh>

      {/* Tilted Photovoltaic Module */}
      <group
        position={[0, 0.96, 0]}
        rotation={[-0.36, 0, 0]}
        onPointerOver={(e) => {
          e.stopPropagation();
          setHovered(true);
          document.body.style.cursor = 'pointer';
        }}
        onPointerOut={(e) => {
          e.stopPropagation();
          setHovered(false);
          document.body.style.cursor = 'auto';
        }}
        onClick={(e) => {
          e.stopPropagation();
          // Ignore camera drag releases so orbiting never triggers accidental selection
          if (e.delta <= 5) {
            onSelect(panel.panel_id);
          }
        }}
      >
        {/* Metallic outer frame (amber highlight when selected) */}
        <mesh castShadow receiveShadow>
          <boxGeometry args={[2.3, 0.075, 1.48]} />
          <meshStandardMaterial
            color={frameColor}
            emissive={selected ? '#FFB000' : hovered ? '#D18A13' : '#000000'}
            emissiveIntensity={selected ? 0.55 : hovered ? 0.25 : 0}
            metalness={0.75}
            roughness={0.25}
          />
        </mesh>

        {/* Dark blue photovoltaic cell surface */}
        <mesh position={[0, 0.042, 0]} receiveShadow>
          <boxGeometry args={[2.16, 0.018, 1.34]} />
          <meshStandardMaterial
            color={selected ? '#133C7A' : '#0B2859'}
            emissive={selected ? '#FFB000' : statusColor}
            emissiveIntensity={selected ? 0.18 : 0.08}
            metalness={0.45}
            roughness={0.22}
          />
        </mesh>

        {/* Photovoltaic cell grid lines (vertical busbars) */}
        {verticalDividers.map((vx) => (
          <mesh key={`v-${vx}`} position={[vx, 0.053, 0]}>
            <boxGeometry args={[0.014, 0.004, 1.33]} />
            <meshStandardMaterial color="#3B6998" metalness={0.6} roughness={0.3} />
          </mesh>
        ))}

        {/* Photovoltaic cell grid lines (horizontal busbars) */}
        {horizontalDividers.map((hz) => (
          <mesh key={`h-${hz}`} position={[0, 0.053, hz]}>
            <boxGeometry args={[2.15, 0.004, 0.014]} />
            <meshStandardMaterial color="#3B6998" metalness={0.6} roughness={0.3} />
          </mesh>
        ))}

        {/* Simulated status indicator bar along front edge */}
        <mesh position={[0, 0.054, 0.635]}>
          <boxGeometry args={[2.06, 0.014, 0.055]} />
          <meshStandardMaterial
            color={selected ? '#FFB000' : statusColor}
            emissive={selected ? '#FFB000' : statusColor}
            emissiveIntensity={0.85}
          />
        </mesh>

        {/* Panel ID label + hover summary */}
        <Html position={[0, 0.28, 0]} center distanceFactor={15}>
          <div className="flex flex-col items-center pointer-events-auto">
            {hovered && !selected && (
              <div className="mb-1 px-2 py-0.5 rounded bg-[#071A2B]/95 border border-[#D18A13] text-[9px] text-[#FFC928] whitespace-nowrap shadow">
                {panel.panel_id} · {panel.rated_power_w} W · {panel.status}
              </div>
            )}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onSelect(panel.panel_id);
              }}
              className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold border whitespace-nowrap transition-colors ${
                selected
                  ? 'bg-[#FFB000] text-[#071A2B] border-[#FFC928] shadow-md shadow-[#FFB000]/40'
                  : 'bg-[#071A2B]/90 text-[#F4F7FA] border-[#38536B] hover:border-[#FFC928]'
              }`}
            >
              {panel.panel_id}
            </button>
          </div>
        </Html>
      </group>
    </group>
  );
}

export default memo(SolarPanelMesh3DBase);

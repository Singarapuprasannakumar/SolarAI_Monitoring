import { Activity, AlertTriangle, Clock, Cpu, Database } from 'lucide-react';
import type { TelemetrySchedulerStatus } from '../types';

interface TelemetrySimulationBadgeProps {
  scheduler: TelemetrySchedulerStatus | null;
  activePanelCount: number;
  lastPolledAt: string | null;
  error: string | null;
  isStale: boolean;
}

export default function TelemetrySimulationBadge({
  scheduler,
  activePanelCount,
  lastPolledAt,
  error,
  isStale,
}: TelemetrySimulationBadgeProps) {
  const backendError = scheduler?.last_error || error;
  const rawState = scheduler?.scheduler_status;

  let badgeState: 'RUNNING' | 'STARTING' | 'STOPPED' | 'ERROR' | 'STALE' = 'STARTING';
  if (backendError || rawState === 'error') {
    badgeState = 'ERROR';
  } else if (rawState === 'stopped') {
    badgeState = 'STOPPED';
  } else if (isStale || rawState === 'stale') {
    badgeState = 'STALE';
  } else if (rawState === 'running' || scheduler?.running) {
    badgeState = 'RUNNING';
  } else {
    badgeState = 'STARTING';
  }

  const intervalSec = scheduler?.interval_seconds ?? 10;
  const displayPanels = scheduler?.active_panel_count ?? scheduler?.active_panels ?? activePanelCount;
  const lastCycleTs = scheduler?.last_successful_cycle_at || scheduler?.last_run_at;
  const storageLabel =
    scheduler?.telemetry_backend === 'supabase'
      ? 'Supabase'
      : scheduler?.telemetry_backend === 'sqlite'
      ? 'SQLite'
      : 'Connecting...';

  const dotClass =
    badgeState === 'ERROR' || badgeState === 'STOPPED'
      ? 'bg-rose-400'
      : badgeState === 'STALE'
      ? 'bg-[#F97316]'
      : badgeState === 'RUNNING'
      ? 'bg-emerald-400 animate-pulse'
      : 'bg-[#FFC928] animate-pulse';

  const stateTextClass =
    badgeState === 'ERROR' || badgeState === 'STOPPED'
      ? 'text-rose-300 font-semibold'
      : badgeState === 'STALE'
      ? 'text-[#F97316] font-semibold'
      : badgeState === 'RUNNING'
      ? 'text-emerald-300 font-semibold'
      : 'text-[#FFC928] font-semibold';

  return (
    <div className="rounded-xl solar-card border border-[#38536B] px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
      <div className="flex flex-wrap items-center gap-3.5">
        <div className="flex items-center gap-2">
          <span className={`w-2.5 h-2.5 rounded-full ${dotClass}`} />
          <span className="font-semibold text-[#F4F7FA]">Telemetry Simulation:</span>
          <span className={stateTextClass}>{badgeState}</span>
        </div>

        <span className="text-[#8296AA]">•</span>

        <div className="flex items-center gap-1.5 text-[#B8C7D9]">
          <Database className="w-3.5 h-3.5 text-[#FFB000]" />
          <span>Storage:</span>
          <strong className="text-[#FFC928] font-mono">{storageLabel}</strong>
        </div>

        <span className="text-[#8296AA]">•</span>

        <div className="flex items-center gap-1.5 text-[#B8C7D9]">
          <Clock className="w-3.5 h-3.5 text-[#FFB000]" />
          <span>Simulation Interval:</span>
          <strong className="text-[#FFC928] font-mono">{intervalSec} sec</strong>
        </div>

        <span className="text-[#8296AA]">•</span>

        <div className="flex items-center gap-1.5 text-[#B8C7D9]">
          <Cpu className="w-3.5 h-3.5 text-[#FFB000]" />
          <span>Active Panels:</span>
          <strong className="text-[#F4F7FA] font-mono">{displayPanels}</strong>
        </div>

        {lastCycleTs && (
          <>
            <span className="text-[#8296AA]">•</span>
            <div className="flex items-center gap-1.5 text-[#B8C7D9]">
              <Activity className="w-3.5 h-3.5 text-[#FFB000]" />
              <span>Last Successful Cycle:</span>
              <strong className="text-[#F4F7FA] font-mono">
                {new Date(lastCycleTs).toLocaleTimeString([], {
                  hour: '2-digit',
                  minute: '2-digit',
                  second: '2-digit',
                })}
              </strong>
            </div>
          </>
        )}

        {lastPolledAt && (
          <>
            <span className="text-[#8296AA]">•</span>
            <div className="flex items-center gap-1.5 text-[#B8C7D9]">
              <span>Last UI Sync:</span>
              <strong className="text-[#F4F7FA] font-mono">
                {new Date(lastPolledAt).toLocaleTimeString([], {
                  hour: '2-digit',
                  minute: '2-digit',
                  second: '2-digit',
                })}
              </strong>
            </div>
          </>
        )}
      </div>

      <div className="flex items-center gap-2">
        {backendError && (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-rose-500/15 border border-rose-500/40 text-rose-200 text-[11px]">
            <AlertTriangle className="w-3 h-3" /> {backendError}
          </span>
        )}
        <span className="px-2 py-0.5 rounded bg-[#163750] border border-[#D18A13]/60 text-[#FFC928] text-[10px] font-semibold tracking-wide uppercase">
          SIMULATED DATA – NOT PHYSICAL SENSORS
        </span>
      </div>
    </div>
  );
}

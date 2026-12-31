import { useEffect, useState } from 'react';
import { CheckCircle2, Clock, Database, RefreshCw, AlertTriangle } from 'lucide-react';
import type { TelemetryPoint, TelemetrySchedulerStatus } from '../types';

interface PanelDataSyncBarProps {
  panelId: string;
  latestReading?: TelemetryPoint | null;
  scheduler: TelemetrySchedulerStatus | null;
  lastPolledAt: string | null;
  error: string | null;
}

export default function PanelDataSyncBar({
  panelId,
  latestReading,
  scheduler,
  lastPolledAt,
  error,
}: PanelDataSyncBarProps) {
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    const t = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, []);

  const dbTs = latestReading?.recorded_at || latestReading?.timestamp || null;
  const dbMs = dbTs ? new Date(dbTs).getTime() : NaN;
  const ageSec = Number.isFinite(dbMs) ? Math.max(0, Math.floor((nowMs - dbMs) / 1000)) : null;

  const intervalSec = scheduler?.interval_seconds ?? 10;
  const staleLimitSec = intervalSec * 2 + 5;
  const isError = Boolean(error || scheduler?.last_error || scheduler?.scheduler_status === 'error');
  const isStale = !isError && (scheduler?.scheduler_status === 'stale' || (ageSec !== null && ageSec > staleLimitSec));

  const storageLabel =
    scheduler?.telemetry_backend === 'supabase'
      ? 'Supabase'
      : scheduler?.telemetry_backend === 'sqlite'
      ? 'SQLite'
      : 'Connecting...';

  return (
    <div className="rounded-xl bg-[#0B2238]/90 border border-[#38536B] px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs">
      <div className="flex flex-wrap items-center gap-3.5">
        <span className="font-semibold text-[#FFB000] font-mono">
          {panelId} – Data Synchronization
        </span>

        <span className="text-[#8296AA]">•</span>

        <span className="inline-flex items-center gap-1.5 text-[#B8C7D9]">
          <Database className="w-3.5 h-3.5 text-[#FFB000]" />
          Storage: <strong className="text-[#F4F7FA]">{storageLabel}</strong>
        </span>

        <span className="text-[#8296AA]">•</span>

        <span className="inline-flex items-center gap-1.5 text-[#B8C7D9]">
          <RefreshCw className="w-3.5 h-3.5 text-[#FFB000]" />
          Simulation interval: <strong className="text-[#F4F7FA]">{intervalSec} seconds</strong>
        </span>

        <span className="text-[#8296AA]">•</span>

        <span className="inline-flex items-center gap-1.5 text-[#B8C7D9]">
          <Clock className="w-3.5 h-3.5 text-[#FFB000]" />
          Latest database reading:{' '}
          <strong className="text-[#F4F7FA] font-mono">
            {dbTs
              ? new Date(dbTs).toLocaleTimeString([], {
                  hour: '2-digit',
                  minute: '2-digit',
                  second: '2-digit',
                })
              : 'Waiting...'}
          </strong>
        </span>

        {lastPolledAt && (
          <>
            <span className="text-[#8296AA]">•</span>
            <span className="text-[#B8C7D9]">
              UI sync:{' '}
              <strong className="text-[#F4F7FA] font-mono">
                {new Date(lastPolledAt).toLocaleTimeString([], {
                  hour: '2-digit',
                  minute: '2-digit',
                  second: '2-digit',
                })}
              </strong>
            </span>
          </>
        )}

        <span className="text-[#8296AA]">•</span>

        <span className="text-[#B8C7D9]">
          UI data age:{' '}
          <strong className="text-[#FFC928] font-mono">
            {ageSec !== null ? `${ageSec}s` : '—'}
          </strong>
        </span>
      </div>

      <div>
        {isError ? (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-rose-500/15 border border-rose-500/40 text-rose-200 text-[11px] font-medium">
            <AlertTriangle className="w-3 h-3" /> Error
          </span>
        ) : isStale ? (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#F97316]/15 border border-[#F97316]/45 text-[#FFC928] text-[11px] font-medium">
            <AlertTriangle className="w-3 h-3" /> Stale
          </span>
        ) : (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 text-[11px] font-medium">
            <CheckCircle2 className="w-3 h-3" /> Live and synchronized
          </span>
        )}
      </div>
    </div>
  );
}

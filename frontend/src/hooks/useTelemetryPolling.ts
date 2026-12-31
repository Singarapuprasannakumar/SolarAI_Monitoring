import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api';
import type { PanelRecord, TelemetryPoint, TelemetrySchedulerStatus } from '../types';

export interface TelemetryPollingState {
  activePanels: PanelRecord[];
  latestByPanel: Record<string, TelemetryPoint>;
  scheduler: TelemetrySchedulerStatus | null;
  lastPolledAt: string | null;
  loading: boolean;
  error: string | null;
  isStale: boolean;
  refreshNow: () => Promise<void>;
}

/**
 * Reusable React hook that polls the backend batch telemetry endpoint
 * (`GET /api/v1/telemetry/latest`) every `intervalMs` (default 2000 ms).
 * Prevents overlapping requests, discards out-of-order responses, and
 * cancels in-flight requests cleanly on unmount.
 */
export function useTelemetryPolling(intervalMs = 2000): TelemetryPollingState {
  const [activePanels, setActivePanels] = useState<PanelRecord[]>([]);
  const [latestByPanel, setLatestByPanel] = useState<Record<string, TelemetryPoint>>({});
  const [scheduler, setScheduler] = useState<TelemetrySchedulerStatus | null>(null);
  const [lastPolledAt, setLastPolledAt] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [isStale, setIsStale] = useState<boolean>(false);

  const abortRef = useRef<AbortController | null>(null);
  const inFlightRef = useRef<boolean>(false);
  const requestSeqRef = useRef<number>(0);
  const lastSuccessMsRef = useRef<number>(Date.now());
  const lastPanelSigRef = useRef<string>('');

  const fetchBatch = useCallback(async (force = false) => {
    if (inFlightRef.current) {
      if (!force) return;
      if (abortRef.current) abortRef.current.abort();
    }

    const seq = ++requestSeqRef.current;
    const controller = new AbortController();
    abortRef.current = controller;
    inFlightRef.current = true;

    try {
      const res = await api.getLatestTelemetryBatch(controller.signal);
      if (controller.signal.aborted || seq !== requestSeqRef.current) return;

      const map: Record<string, TelemetryPoint> = {};
      for (const item of res.items) {
        map[item.panel_id] = item;
      }
      setLatestByPanel(map);
      setScheduler(res.scheduler);
      setLastPolledAt(new Date().toISOString());
      lastSuccessMsRef.current = Date.now();
      setError(res.scheduler?.last_error || null);

      const panelSig = `${res.scheduler?.active_panel_count ?? res.items.length}:${res.items
        .map((i) => i.panel_id)
        .sort()
        .join(',')}`;
      if (panelSig !== lastPanelSigRef.current || force) {
        lastPanelSigRef.current = panelSig;
        try {
          const panelsRes = await api.getPanels();
          if (!controller.signal.aborted && seq === requestSeqRef.current) {
            setActivePanels(panelsRes.items);
          }
        } catch {
          // keep previous panel list on transient error
        }
      }

      const schedStatus = res.scheduler?.scheduler_status;
      if (schedStatus === 'stale') {
        setIsStale(true);
      } else if (res.scheduler?.last_successful_cycle_at) {
        const expectedGraceMs = ((res.scheduler.interval_seconds || 10) * 2 + 5) * 1000;
        const ageMs = Date.now() - new Date(res.scheduler.last_successful_cycle_at).getTime();
        setIsStale(Number.isFinite(ageMs) && ageMs > expectedGraceMs);
      } else {
        setIsStale(false);
      }
    } catch (err: unknown) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      if (seq !== requestSeqRef.current) return;
      setError(err instanceof Error ? err.message : 'Telemetry polling failed.');
      if (Date.now() - lastSuccessMsRef.current > 25000) {
        setIsStale(true);
      }
    } finally {
      if (seq === requestSeqRef.current) {
        inFlightRef.current = false;
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    fetchBatch();
    const timer = window.setInterval(() => {
      fetchBatch();
    }, intervalMs);

    return () => {
      window.clearInterval(timer);
      if (abortRef.current) {
        abortRef.current.abort();
      }
      inFlightRef.current = false;
    };
  }, [fetchBatch, intervalMs]);

  return {
    activePanels,
    latestByPanel,
    scheduler,
    lastPolledAt,
    loading,
    error,
    isStale,
    refreshNow: () => fetchBatch(true),
  };
}

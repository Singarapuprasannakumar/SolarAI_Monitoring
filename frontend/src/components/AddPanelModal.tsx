import { FormEvent, useState } from 'react';
import { CheckCircle2, Loader2, Plus, X } from 'lucide-react';
import { api } from '../api';
import type { PanelRecord } from '../types';

interface AddPanelModalProps {
  open: boolean;
  onClose: () => void;
  onCreated: (panel: PanelRecord) => Promise<void> | void;
}

export default function AddPanelModal({ open, onClose, onCreated }: AddPanelModalProps) {
  const [panelCode, setPanelCode] = useState('');
  const [ratedPowerW, setRatedPowerW] = useState('400');
  const [efficiencyFactor, setEfficiencyFactor] = useState('0.95');
  const [thermalOffsetC, setThermalOffsetC] = useState('1.5');
  const [status, setStatus] = useState<'healthy' | 'warning' | 'critical'>('healthy');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [createdPanel, setCreatedPanel] = useState<PanelRecord | null>(null);

  if (!open) return null;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const code = panelCode.trim().toUpperCase();
    if (!code) {
      setError('Panel code is required (e.g., PANEL-025).');
      return;
    }
    const rated = Number(ratedPowerW);
    const eff = Number(efficiencyFactor);
    const thermal = Number(thermalOffsetC);
    if (!Number.isFinite(rated) || rated <= 0) {
      setError('Rated power must be greater than 0 W.');
      return;
    }
    if (!Number.isFinite(eff) || eff <= 0 || eff > 1) {
      setError('Efficiency factor must be between 0.01 and 1.00.');
      return;
    }
    if (!Number.isFinite(thermal) || thermal < -50 || thermal > 50) {
      setError('Thermal offset must be between -50 and 50 °C.');
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const created = await api.createPanel({
        panel_code: code,
        rated_power_w: rated,
        efficiency_factor: eff,
        thermal_offset_c: thermal,
        status,
      });
      setCreatedPanel(created);
      setPanelCode('');
      await onCreated(created);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to register panel.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#04101B]/80 backdrop-blur-sm p-4">
      <div className="w-full max-w-md rounded-2xl solar-card border border-[#D18A13]/70 p-6 space-y-4 shadow-2xl">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold text-[#F4F7FA] flex items-center gap-2">
            <Plus className="w-5 h-5 text-[#FFB000]" /> Register Virtual Solar Panel
          </h2>
          <button
            type="button"
            onClick={() => {
              setCreatedPanel(null);
              setError(null);
              onClose();
            }}
            className="p-1.5 rounded-lg text-[#B8C7D9] hover:text-white hover:bg-[#163750]"
            aria-label="Close modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-xs text-[#B8C7D9]">
          Registers a new active virtual panel in Supabase. It will automatically enter the next 10-second simulation cycle and synchronize across Dashboard, Performance Monitoring, and 3D View.
        </p>

        {error && (
          <div className="rounded-lg bg-rose-500/15 border border-rose-500/40 p-3 text-xs text-rose-200">
            {error}
          </div>
        )}

        {createdPanel && (
          <div className="rounded-lg bg-emerald-500/15 border border-emerald-500/40 p-3 text-xs text-emerald-200 flex items-start gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
            <div>
              <strong>{createdPanel.panel_id}</strong> registered in Supabase (active) and selected across all views.
            </div>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div>
            <label className="block text-xs text-[#B8C7D9] mb-1">Panel Code</label>
            <input
              type="text"
              value={panelCode}
              onChange={(e) => setPanelCode(e.target.value)}
              placeholder="e.g., PANEL-025"
              required
              className="w-full rounded-lg solar-input border px-3 py-2 text-sm font-mono focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-[#B8C7D9] mb-1">Rated Power (W)</label>
              <input
                type="number"
                step="1"
                min="1"
                max="10000"
                value={ratedPowerW}
                onChange={(e) => setRatedPowerW(e.target.value)}
                className="w-full rounded-lg solar-input border px-3 py-2 text-sm font-mono focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs text-[#B8C7D9] mb-1">Efficiency Factor (0–1)</label>
              <input
                type="number"
                step="0.01"
                min="0.05"
                max="1"
                value={efficiencyFactor}
                onChange={(e) => setEfficiencyFactor(e.target.value)}
                className="w-full rounded-lg solar-input border px-3 py-2 text-sm font-mono focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-[#B8C7D9] mb-1">Thermal Offset (°C)</label>
              <input
                type="number"
                step="0.1"
                min="-50"
                max="50"
                value={thermalOffsetC}
                onChange={(e) => setThermalOffsetC(e.target.value)}
                className="w-full rounded-lg solar-input border px-3 py-2 text-sm font-mono focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs text-[#B8C7D9] mb-1">Simulation Profile</label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as 'healthy' | 'warning' | 'critical')}
                className="w-full rounded-lg solar-input border px-3 py-2 text-sm focus:outline-none"
              >
                <option value="healthy">healthy</option>
                <option value="warning">warning</option>
                <option value="critical">critical</option>
              </select>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => {
                setCreatedPanel(null);
                setError(null);
                onClose();
              }}
              className="px-3.5 py-2 rounded-lg bg-[#0B2238] hover:bg-[#163750] border border-[#38536B] text-[#F4F7FA] text-xs font-medium"
            >
              Close
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg solar-btn-primary text-xs font-semibold disabled:opacity-50"
            >
              {submitting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
              <span>Register Panel</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

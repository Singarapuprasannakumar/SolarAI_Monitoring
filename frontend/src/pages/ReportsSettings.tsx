import { useEffect, useState } from 'react';
import { Download, Settings as SettingsIcon } from 'lucide-react';
import { api } from '../api';
import type { InspectionSummary, ModelsStatusResponse } from '../types';

export default function ReportsSettings({ mode }: { mode: 'reports' | 'settings' }) {
  const [history, setHistory] = useState<InspectionSummary[]>([]);
  const [modelsStatus, setModelsStatus] = useState<ModelsStatusResponse | null>(null);

  useEffect(() => {
    api.getInspectionHistory(200).then((r) => setHistory(r.items)).catch(() => {});
    api.getModelsStatus().then(setModelsStatus).catch(() => {});
  }, []);

  const downloadJson = () => {
    const blob = new Blob([JSON.stringify(history, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'impeccable_inspections.json';
    a.click();
    URL.revokeObjectURL(url);
  };

  const downloadCsv = () => {
    const header = [
      'inspection_id',
      'panel_id',
      'filename',
      'inception_v3_class',
      'inception_v3_conf_pct',
      'incep_vit_class',
      'incep_vit_conf_pct',
      'models_agree',
      'processing_time_ms',
      'timestamp',
    ].join(',');
    const rows = history.map((h) =>
      [
        h.inspection_id,
        h.panel_id || '',
        `"${h.filename.replace(/"/g, '""')}"`,
        h.inception_v3.predicted_class,
        h.inception_v3.confidence_percent,
        h.incep_vit.predicted_class,
        h.incep_vit.confidence_percent,
        h.models_agree,
        h.processing_time_ms,
        h.timestamp,
      ].join(',')
    );
    const blob = new Blob([[header, ...rows].join('\n')], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'impeccable_inspections.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  if (mode === 'reports') {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-white tracking-tight">Reports & Export</h1>
          <p className="text-sm text-[#B8C7D9] mt-1">
            Export real persisted AI inspection logs as CSV or JSON for academic reporting.
          </p>
        </div>

        <div className="rounded-xl solar-card border border-[#38536B] p-6 space-y-4">
          <div className="text-sm text-[#F4F7FA]">
            Total recorded inspections available for export: <strong className="text-white">{history.length}</strong>
          </div>
          <div className="flex flex-wrap gap-3">
            <button
              onClick={downloadCsv}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg solar-btn-primary text-[#071A2B] font-semibold text-sm"
            >
              <Download className="w-4 h-4" /> Export CSV
            </button>
            <button
              onClick={downloadJson}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#0B2238] hover:bg-[#163750] border border-[#38536B] text-[#F4F7FA] text-sm font-medium"
            >
              <Download className="w-4 h-4" /> Export JSON
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-white tracking-tight flex items-center gap-2">
          <SettingsIcon className="w-6 h-6 text-[#FFB000]" /> System Settings & Model Diagnostics
        </h1>
        <p className="text-sm text-[#B8C7D9] mt-1">
          Live status of loaded PyTorch checkpoints, preprocessing pipeline, and API configuration.
        </p>
      </div>

      {modelsStatus ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {Object.entries(modelsStatus.models).map(([name, m]) => (
            <div key={name} className="rounded-xl solar-card border border-[#38536B] p-5 space-y-2 text-xs">
              <div className="flex items-center justify-between text-sm">
                <span className="font-semibold text-white">{name}</span>
                <span className={m.loaded ? 'text-emerald-400' : 'text-rose-400'}>
                  {m.loaded ? 'Loaded (strict=True)' : 'Error'}
                </span>
              </div>
              <div className="text-[#B8C7D9]">Size: <span className="text-[#F4F7FA]">{(m.checkpoint_size_bytes / (1024 * 1024)).toFixed(2)} MB</span></div>
              <div className="text-[#B8C7D9]">State Dict Keys: <span className="text-[#F4F7FA] font-mono">{m.state_dict_keys ?? '—'}</span></div>
              <div className="text-[#B8C7D9]">Best Val F1 (Checkpoint): <span className="text-emerald-300 font-mono">{m.best_val_f1?.toFixed(4) ?? '—'}</span></div>
              <div className="text-[#B8C7D9]">Grad-CAM Layer: <code className="text-[#FFB000]">{m.target_gradcam_layer ?? '—'}</code></div>
              <div className="text-[#8296AA] break-all">{m.checkpoint_path}</div>
              {m.error && <div className="text-rose-300">{m.error}</div>}
            </div>
          ))}
        </div>
      ) : (
        <div className="text-sm text-[#B8C7D9]">Backend status unavailable.</div>
      )}

      <div className="rounded-xl solar-card border border-[#38536B] p-5 text-xs text-[#F4F7FA] space-y-1.5">
        <div>Inference Device: <code className="text-[#FFB000]">{modelsStatus?.device ?? '—'}</code></div>
        <div>CUDA Available: <code className="text-[#F4F7FA]">{String(modelsStatus?.cuda_available ?? false)}</code></div>
        <div>Image Size: <code className="text-[#F4F7FA]">{modelsStatus?.image_size ?? 299}×{modelsStatus?.image_size ?? 299}</code></div>
        <div>Preprocessing Mode: <code className="text-amber-300">{modelsStatus?.preprocessing_mode ?? 'resize_direct'}</code></div>
        <div>Classes: <code className="text-[#F4F7FA]">{modelsStatus?.classes.join(', ') ?? '—'}</code></div>
        <div>Telemetry Source: <code className="text-[#FFC928]">SIMULATED DATA (Software-based academic demonstration)</code></div>
      </div>
    </div>
  );
}

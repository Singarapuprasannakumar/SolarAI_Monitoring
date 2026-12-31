import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  CheckCircle2,
  Eye,
  Flame,
  Loader2,
  UploadCloud,
  Wrench,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { api } from '../api';
import FaultRecommendations from '../components/FaultRecommendations';
import type {
  GradCamResponse,
  InspectionSummary,
  LocalizationStatusResponse,
  PanelRecord,
  PredictionResponse,
} from '../types';

const CLASS_OPTIONS = [
  'Bird-drop',
  'Clean',
  'Dusty',
  'Electrical-Damage',
  'Physical-Damage',
  'Snow-Covered',
];

export default function Inspection() {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialPanel = searchParams.get('panel') || 'PANEL-015';
  const initialInspectionId = searchParams.get('inspection');

  const fileInputRef = useRef<HTMLInputElement>(null);
  const [panels, setPanels] = useState<PanelRecord[]>([]);
  const [selectedPanel, setSelectedPanel] = useState(initialPanel);
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [dragActive, setDragActive] = useState(false);

  const [backendOnline, setBackendOnline] = useState(true);
  const [backendError, setBackendError] = useState<string | null>(null);
  const [checkingBackend, setCheckingBackend] = useState(false);
  const [runningPredict, setRunningPredict] = useState(false);
  const [runningGradCam, setRunningGradCam] = useState(false);
  const [gradCamModel, setGradCamModel] = useState<'both' | 'InceptionV3' | 'IncepViT'>('both');
  const [gradCamMethod, setGradCamMethod] = useState<'gradcam' | 'gradcam++'>('gradcam++');
  const [gradCamLayer, setGradCamLayer] = useState<string>('Mixed_7c');
  const [gradCamClass, setGradCamClass] = useState<string>('');
  const [localizationStatus, setLocalizationStatus] = useState<LocalizationStatusResponse | null>(null);

  const [prediction, setPrediction] = useState<PredictionResponse | null>(null);
  const [gradcam, setGradcam] = useState<GradCamResponse | null>(null);
  const [gradcamCompare, setGradcamCompare] = useState<{
    std: GradCamResponse;
    pp: GradCamResponse;
  } | null>(null);
  const [runningCompare, setRunningCompare] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [taskCreatedMsg, setTaskCreatedMsg] = useState<string | null>(null);

  const loadContext = async () => {
    setCheckingBackend(true);
    try {
      const [hRes, pRes, locRes] = await Promise.allSettled([
        api.getHealth(),
        api.getPanels(),
        api.getLocalizationStatus(),
      ]);

      if (hRes.status === 'fulfilled') {
        setBackendOnline(hRes.value.models_loaded);
        if (!hRes.value.models_loaded) {
          try {
            const ms = await api.getModelsStatus();
            const failed = Object.entries(ms.models)
              .filter(([, m]) => !m.loaded)
              .map(([name, m]) => `${name}: ${m.error || 'not loaded'}`);
            setBackendError(
              failed.length > 0
                ? `Checkpoint loading failed — ${failed.join(' | ')}`
                : 'Backend reachable, but one or more AI checkpoints failed to load. Check /models/status.'
            );
          } catch {
            setBackendError('Backend reachable, but one or more AI checkpoints failed to load. Check /models/status.');
          }
        } else {
          setBackendError(null);
        }
      } else {
        setBackendOnline(false);
        const msg = hRes.reason instanceof Error ? hRes.reason.message : 'Network error';
        setBackendError(`GET /health failed: ${msg}`);
      }

      if (pRes.status === 'fulfilled') setPanels(pRes.value.items);
      if (locRes.status === 'fulfilled') setLocalizationStatus(locRes.value);
    } finally {
      setCheckingBackend(false);
    }
  };

  useEffect(() => {
    loadContext();
  }, []);

  useEffect(() => {
    if (!initialInspectionId) return;
    let active = true;
    api
      .getInspection(initialInspectionId)
      .then((item) => {
        if (!active) return;
        setPrediction({
          inspection_id: item.inspection_id,
          panel_id: item.panel_id,
          filename: item.filename,
          device: item.device,
          processing_time_ms: item.processing_time_ms,
          preprocessing_mode: 'resize_direct',
          timestamp: item.timestamp,
          status: item.status,
          models_agree: item.models_agree,
          image_url: item.image_url,
          inception_v3: item.inception_v3,
          incep_vit: item.incep_vit,
          recommended_action: item.recommended_action,
          notes:
            'InceptionV3 and IncepViT predictions are reported independently without averaging or unvalidated ensembling.',
        });
        if (item.panel_id) setSelectedPanel(item.panel_id);
      })
      .catch(() => {
        // Ignore stale inspection query param
      });
    return () => {
      active = false;
    };
  }, [initialInspectionId]);

  useEffect(() => {
    if (backendOnline) return;
    const id = window.setInterval(() => {
      loadContext();
    }, 10000);
    return () => window.clearInterval(id);
  }, [backendOnline]);

  const handleSelectFile = (nextFile: File | null) => {
    if (!nextFile) return;
    setError(null);
    setPrediction(null);
    setGradcam(null);
    setGradcamCompare(null);
    setTaskCreatedMsg(null);
    setFile(nextFile);
    const url = URL.createObjectURL(nextFile);
    setPreviewUrl(url);
  };

  const runInspection = async () => {
    if (!file) {
      setError('Please select a solar panel image (JPG, JPEG, PNG, or WEBP).');
      return;
    }
    setError(null);
    setTaskCreatedMsg(null);
    setRunningPredict(true);
    try {
      const res = await api.predictImage(file, selectedPanel || undefined);
      setPrediction(res);
      setGradcam(null);
      setSearchParams((prev) => {
        const next = new URLSearchParams(prev);
        next.set('inspection', res.inspection_id);
        return next;
      }, { replace: true });
      setBackendOnline(true);
      setBackendError(null);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Prediction failed.');
    } finally {
      setRunningPredict(false);
    }
  };

  const runGradCam = async () => {
    if (!file) return;
    setError(null);
    setGradcamCompare(null);
    setRunningGradCam(true);
    try {
      const res = await api.generateGradCam(file, {
        model: gradCamModel,
        method: gradCamMethod,
        targetLayer: gradCamLayer || undefined,
        targetClass: gradCamClass || undefined,
        panelId: selectedPanel || undefined,
        inspectionId: prediction?.inspection_id,
      });
      setGradcam(res);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Grad-CAM generation failed.');
    } finally {
      setRunningGradCam(false);
    }
  };

  const runCompareExplanations = async () => {
    if (!file) return;
    setError(null);
    setGradcam(null);
    setRunningCompare(true);
    try {
      const [std, pp] = await Promise.all([
        api.generateGradCam(file, {
          model: gradCamModel,
          method: 'gradcam',
          targetLayer: gradCamLayer || undefined,
          targetClass: gradCamClass || undefined,
          panelId: selectedPanel || undefined,
        }),
        api.generateGradCam(file, {
          model: gradCamModel,
          method: 'gradcam++',
          targetLayer: gradCamLayer || undefined,
          targetClass: gradCamClass || undefined,
          panelId: selectedPanel || undefined,
        }),
      ]);
      setGradcamCompare({ std, pp });
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Comparison generation failed.');
    } finally {
      setRunningCompare(false);
    }
  };

  const createTaskFromInspection = async () => {
    if (!prediction) return;
    try {
      const topClass = prediction.incep_vit.predicted_class;
      const priority =
        topClass === 'Electrical-Damage'
          ? 'critical'
          : topClass === 'Physical-Damage'
          ? 'high'
          : topClass === 'Clean'
          ? 'low'
          : 'medium';
      const task = await api.createMaintenanceTask({
        panel_id: prediction.panel_id || selectedPanel || 'PANEL-015',
        title: `Inspect ${topClass} (${prediction.inspection_id})`,
        description: `Created from AI Inspection: InceptionV3=${prediction.inception_v3.predicted_class} (${prediction.inception_v3.confidence_percent}%), IncepViT=${prediction.incep_vit.predicted_class} (${prediction.incep_vit.confidence_percent}%).`,
        priority,
        source: 'ai_inspection',
        inspection_id: prediction.inspection_id,
        recommended_action: prediction.recommended_action,
      });
      setTaskCreatedMsg(`Work order ${task.task_id} created for ${task.panel_id}.`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to create maintenance task.');
    }
  };

  const probabilityChartData = prediction
    ? Object.keys(prediction.inception_v3.probabilities).map((cls) => ({
        className: cls.replace('-', '\n'),
        label: cls,
        InceptionV3: Number((prediction.inception_v3.probabilities[cls] * 100).toFixed(2)),
        IncepViT: Number((prediction.incep_vit.probabilities[cls] * 100).toFixed(2)),
      }))
    : [];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-[#F4F7FA] tracking-tight">
            <span className="text-[#FFB000]">AI</span> Image Inspection
          </h1>
          <p className="text-sm text-[#B8C7D9] mt-1">
            Live dual-model solar panel classification using your trained InceptionV3 and IncepViT checkpoints.
          </p>
        </div>
        {!backendOnline ? (
          <button
            onClick={loadContext}
            disabled={checkingBackend}
            className="text-xs px-3 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-rose-200 border border-rose-500/30 flex items-center gap-2 transition-colors"
          >
            {checkingBackend ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <AlertTriangle className="w-4 h-4" />
            )}
            <span>AI Backend Unavailable — Retry</span>
          </button>
        ) : (
          <svg
            aria-hidden="true"
            viewBox="0 0 110 64"
            className="hidden sm:block w-24 h-14 shrink-0 pointer-events-none select-none opacity-85"
            fill="none"
          >
            <circle cx="80" cy="20" r="8" stroke="#FFB000" strokeWidth="1.6" fill="rgba(255,176,0,0.16)" />
            <g stroke="#FFC928" strokeWidth="1.4" strokeLinecap="round">
              <line x1="80" y1="5" x2="80" y2="9" />
              <line x1="80" y1="31" x2="80" y2="35" />
              <line x1="65" y1="20" x2="69" y2="20" />
              <line x1="91" y1="20" x2="95" y2="20" />
              <line x1="69.4" y1="9.4" x2="72.2" y2="12.2" />
              <line x1="87.8" y1="27.8" x2="90.6" y2="30.6" />
              <line x1="90.6" y1="9.4" x2="87.8" y2="12.2" />
              <line x1="72.2" y1="27.8" x2="69.4" y2="30.6" />
            </g>
            <polygon
              points="18,48 34,26 86,26 70,48"
              fill="rgba(16,44,70,0.65)"
              stroke="#B8C7D9"
              strokeWidth="1.4"
            />
            <line x1="26" y1="37" x2="78" y2="37" stroke="#38536B" strokeWidth="1.1" />
            <line x1="36" y1="48" x2="52" y2="26" stroke="#38536B" strokeWidth="1.1" />
            <line x1="53" y1="48" x2="69" y2="26" stroke="#38536B" strokeWidth="1.1" />
            <line x1="48" y1="48" x2="48" y2="57" stroke="#8296AA" strokeWidth="1.5" />
            <line x1="36" y1="57" x2="60" y2="57" stroke="#8296AA" strokeWidth="1.5" strokeLinecap="round" />
          </svg>
        )}
      </div>

      {!backendOnline && backendError && (
        <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 p-3.5 text-xs text-rose-200 flex items-center justify-between gap-3">
          <span>
            <strong>Connection detail:</strong> {backendError}
          </span>
          <span className="text-rose-300/80 shrink-0">Auto-retrying every 10s</span>
        </div>
      )}

      {error && (
        <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 p-4 text-sm text-rose-200 flex items-center gap-3">
          <AlertTriangle className="w-5 h-5 text-rose-400 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {taskCreatedMsg && (
        <div className="rounded-xl bg-emerald-500/10 border border-[#38536B] p-4 text-sm text-emerald-200 flex items-center gap-3">
          <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
          <span>{taskCreatedMsg}</span>
        </div>
      )}

      {/* Upload & Controls */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragActive(true);
          }}
          onDragLeave={() => setDragActive(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragActive(false);
            handleSelectFile(e.dataTransfer.files?.[0] || null);
          }}
          onClick={() => fileInputRef.current?.click()}
          className={`lg:col-span-2 rounded-xl border-2 border-dashed p-6 flex flex-col items-center justify-center min-h-[280px] cursor-pointer transition-colors ${
            dragActive
              ? 'border-[#FFC928] bg-[#FFB000]/15'
              : 'border-[#FFB000] solar-upload-bg hover:border-[#FFC928]'
          }`}
        >
          <input
            ref={fileInputRef}
            type="file"
            accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
            className="hidden"
            onChange={(e) => handleSelectFile(e.target.files?.[0] || null)}
          />
          {previewUrl ? (
            <div className="flex flex-col items-center gap-3">
              <img
                src={previewUrl}
                alt="Selected solar panel"
                className="max-h-56 rounded-lg border border-[#38536B] object-contain"
              />
              <div className="text-xs text-[#B8C7D9]">
                {file?.name} ({((file?.size || 0) / 1024).toFixed(1)} KB) — click to replace
              </div>
            </div>
          ) : (
            <div className="text-center space-y-2">
              <UploadCloud className="w-12 h-12 text-[#FFB000] mx-auto" />
              <div className="text-base font-medium text-white">
                Drag & drop a solar panel image, or click to browse
              </div>
              <div className="text-xs text-[#B8C7D9]">Supports JPG, JPEG, PNG, WEBP (max 10 MB)</div>
            </div>
          )}
        </div>

        <div className="rounded-xl solar-card border border-[#38536B] p-5 flex flex-col justify-between gap-4">
          <div className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-[#B8C7D9] mb-1.5">
                Associate with Panel ID
              </label>
              <select
                value={selectedPanel}
                onChange={(e) => setSelectedPanel(e.target.value)}
                className="w-full rounded-lg solar-input border px-3 py-2 text-sm focus:outline-none"
              >
                <option value="">Unassigned</option>
                {panels.map((p) => (
                  <option key={p.panel_id} value={p.panel_id}>
                    {p.panel_id} ({p.status})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#B8C7D9] mb-1.5">
                Explanation Model Target
              </label>
              <select
                value={gradCamModel}
                onChange={(e) =>
                  setGradCamModel(e.target.value as 'both' | 'InceptionV3' | 'IncepViT')
                }
                className="w-full rounded-lg solar-input border px-3 py-2 text-sm focus:outline-none"
              >
                <option value="both">Both Models (InceptionV3 + IncepViT)</option>
                <option value="InceptionV3">InceptionV3 Only</option>
                <option value="IncepViT">IncepViT Only</option>
              </select>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-xs font-medium text-[#B8C7D9] mb-1.5">
                  Explanation Method
                </label>
                <select
                  value={gradCamMethod}
                  onChange={(e) => setGradCamMethod(e.target.value as 'gradcam' | 'gradcam++')}
                  className="w-full rounded-lg solar-input border px-2.5 py-2 text-xs focus:outline-none"
                >
                  <option value="gradcam++">Grad-CAM++</option>
                  <option value="gradcam">Grad-CAM</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#B8C7D9] mb-1.5">
                  Target Layer
                </label>
                <select
                  value={gradCamLayer}
                  onChange={(e) => setGradCamLayer(e.target.value)}
                  className="w-full rounded-lg solar-input border px-2.5 py-2 text-xs focus:outline-none"
                >
                  <option value="Mixed_7c">Mixed_7c (8×8 stable)</option>
                  <option value="transformer">IncepViT Tokens (8×8)</option>
                  <option value="Mixed_6e">Mixed_6e (17×17)</option>
                  <option value="Mixed_5d">Mixed_5d (35×35)</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#B8C7D9] mb-1.5">
                Target Class for Gradients
              </label>
              <select
                value={gradCamClass}
                onChange={(e) => setGradCamClass(e.target.value)}
                className="w-full rounded-lg solar-input border px-3 py-2 text-xs focus:outline-none"
              >
                <option value="">Auto (Each model&apos;s predicted class)</option>
                {CLASS_OPTIONS.map((cls) => (
                  <option key={cls} value={cls}>
                    {cls}
                  </option>
                ))}
              </select>
              <p className="text-[11px] text-[#8296AA] mt-1.5">
                Tip: Compare <code className="text-[#B8C7D9]">Mixed_7c</code> and <code className="text-[#B8C7D9]">Mixed_6e</code> independently per model.
              </p>
            </div>
          </div>

          <div className="space-y-2.5">
            <button
              onClick={runInspection}
              disabled={!file || runningPredict || !backendOnline}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg solar-btn-primary disabled:opacity-50 text-[#071A2B] font-semibold text-sm transition-colors"
            >
              {runningPredict ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" /> Running Both Models...
                </>
              ) : (
                <>
                  <Eye className="w-4 h-4" /> Run Dual-Model Inspection
                </>
              )}
            </button>

            <button
              onClick={runGradCam}
              disabled={!file || runningGradCam || runningCompare || !backendOnline}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg solar-btn-secondary border disabled:opacity-50 font-medium text-sm transition-colors"
            >
              {runningGradCam ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" /> Computing Grad-CAM...
                </>
              ) : (
                <>
                  <Flame className="w-4 h-4" /> Generate Explanation Map
                </>
              )}
            </button>

            <button
              onClick={runCompareExplanations}
              disabled={!file || runningGradCam || runningCompare || !backendOnline}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg solar-btn-compare disabled:opacity-50 font-semibold text-xs transition-colors"
            >
              {runningCompare ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" /> Comparing Methods...
                </>
              ) : (
                <>Compare Grad-CAM vs Grad-CAM++</>
              )}
            </button>
          </div>
        </div>
      </div>

      {/* Results */}
      {prediction && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {/* InceptionV3 Card */}
            <div className="rounded-xl solar-card border border-[#FFB000]/70 p-5 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs uppercase tracking-wider text-[#FFB000] font-semibold">
                  InceptionV3 ({prediction.inception_v3.model_version})
                </span>
                <span className="text-xs text-[#B8C7D9]">
                  Val F1: <span className="text-[#FFC928] font-medium">{prediction.inception_v3.checkpoint_val_f1?.toFixed(3) ?? '—'}</span>
                </span>
              </div>
              <div className="text-2xl font-bold text-[#F4F7FA]">
                {prediction.inception_v3.predicted_class}
              </div>
              <div className="space-y-1">
                <div className="flex justify-between text-xs text-[#B8C7D9]">
                  <span>Confidence</span>
                  <span className="text-[#FFC928] font-semibold">
                    {prediction.inception_v3.confidence_percent.toFixed(2)}%
                  </span>
                </div>
                <div className="h-2.5 rounded-full bg-[#0B2238] overflow-hidden">
                  <div
                    className="h-full bg-gradient-to-r from-[#FFB000] to-[#FFC928]"
                    style={{ width: `${prediction.inception_v3.confidence_percent}%` }}
                  />
                </div>
              </div>
            </div>

            {/* IncepViT Card */}
            <div className="rounded-xl solar-card border border-[#F97316]/75 p-5 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs uppercase tracking-wider text-[#F97316] font-semibold">
                  IncepViT ({prediction.incep_vit.model_version})
                </span>
                <span className="text-xs text-[#B8C7D9]">
                  Val F1: <span className="text-[#FFC928] font-medium">{prediction.incep_vit.checkpoint_val_f1?.toFixed(3) ?? '—'}</span>
                </span>
              </div>
              <div className="text-2xl font-bold text-[#F4F7FA]">
                {prediction.incep_vit.predicted_class}
              </div>
              <div className="space-y-1">
                <div className="flex justify-between text-xs text-[#B8C7D9]">
                  <span>Confidence</span>
                  <span className="text-[#FFC928] font-semibold">
                    {prediction.incep_vit.confidence_percent.toFixed(2)}%
                  </span>
                </div>
                <div className="h-2.5 rounded-full bg-[#0B2238] overflow-hidden">
                  <div
                    className="h-full bg-gradient-to-r from-[#F97316] to-[#FFB000]"
                    style={{ width: `${prediction.incep_vit.confidence_percent}%` }}
                  />
                </div>
              </div>
            </div>
          </div>

          {/* AI Fault Recommendations (rule-based from actual model predictions) */}
          <FaultRecommendations
            key={prediction.inspection_id}
            inspectionId={prediction.inspection_id}
          />

          {/* Recommendation & Metadata */}
          <div className="rounded-xl solar-card border border-[#38536B] p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-xs">
                <span className="font-mono text-[#FFB000]">{prediction.inspection_id}</span>
                <span className="text-[#8296AA]">•</span>
                <span className="text-[#B8C7D9]">Device: {prediction.device}</span>
                <span className="text-[#8296AA]">•</span>
                <span className="text-[#B8C7D9]">{prediction.processing_time_ms.toFixed(1)} ms</span>
                <span className="text-[#8296AA]">•</span>
                <span className={prediction.models_agree ? 'text-emerald-400' : 'text-amber-400'}>
                  {prediction.models_agree ? 'Models Agree' : 'Models Disagree'}
                </span>
              </div>
              <div className="text-sm text-[#F4F7FA]">{prediction.recommended_action}</div>
              <div className="text-[11px] text-[#8296AA]">{prediction.notes}</div>
            </div>
            <button
              onClick={createTaskFromInspection}
              className="shrink-0 inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-amber-200 text-sm font-medium transition-colors"
            >
              <Wrench className="w-4 h-4" /> Create Maintenance Task
            </button>
          </div>

          {/* 6-Class Probability Comparison Chart */}
          <div className="rounded-xl solar-card border border-[#38536B] p-5">
            <h2 className="font-semibold text-white mb-1">Six-Class Probability Comparison (%)</h2>
            <p className="text-xs text-[#B8C7D9] mb-4">
              Independent softmax probability distributions — never averaged into an unvalidated ensemble.
            </p>
            <div className="h-72">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={probabilityChartData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#243F59" />
                  <XAxis dataKey="label" stroke="#B8C7D9" fontSize={11} />
                  <YAxis domain={[0, 100]} stroke="#B8C7D9" fontSize={12} unit="%" />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#102C46',
                      border: '1px solid #D18A13',
                      borderRadius: 8,
                    }}
                  />
                  <Legend />
                  <Bar dataKey="InceptionV3" fill="#FFB000" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="IncepViT" fill="#F97316" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      )}

      {/* Grad-CAM / Grad-CAM++ Visualizations */}
      {gradcam && (
        <div className="rounded-xl solar-card border border-[#38536B] p-5 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h2 className="font-semibold text-white">
                {gradcam.explanation_method === 'gradcam++' ? 'Grad-CAM++' : 'Grad-CAM'} Explainability Maps
              </h2>
              <p className="text-xs text-[#B8C7D9]">
                Computed separately with gradients enabled ({gradcam.processing_time_ms.toFixed(0)} ms · preprocessing: {gradcam.preprocessing_mode}).
              </p>
            </div>
            <span className="text-[11px] px-2.5 py-1 rounded-full bg-amber-500/10 text-amber-300 border border-amber-500/20">
              Classification Explanation Only
            </span>
          </div>

          <div className="text-xs text-amber-200/90 bg-amber-500/10 border border-amber-500/25 rounded-lg p-3">
            Grad-CAM highlights image regions that influenced the model&apos;s classification. It does not independently verify the physical location, extent or severity of a defect.
          </div>

          {Object.entries(gradcam.models).map(([key, output]) => (
            <div key={key} className="space-y-3 border-t border-[#38536B] pt-4 first:border-t-0 first:pt-0">
              <div className="flex flex-wrap items-center gap-3 text-xs">
                <span className="text-sm font-semibold text-[#FFB000]">{output.model_name}</span>
                <span className="px-2 py-0.5 rounded bg-[#163750] text-[#F4F7FA] uppercase">
                  {output.explanation_method}
                </span>
                <span className="text-[#B8C7D9]">
                  Layer: <code className="text-[#F4F7FA]">{output.target_layer}</code> ({output.spatial_grid})
                </span>
                <span className="text-[#B8C7D9]">
                  Predicted: <strong className="text-emerald-300">{output.predicted_class}</strong> ({output.confidence_percent.toFixed(1)}%)
                </span>
                <span className="text-[#B8C7D9]">
                  Target Class: <strong className="text-white">{output.target_class}</strong> (idx {output.target_class_index},{' '}
                  {(output.target_class_confidence * 100).toFixed(1)}%)
                </span>
                <span className="text-[#B8C7D9]">
                  Peak: <code className="text-[#FFB000]">({output.peak_location_pct.x}%, {output.peak_location_pct.y}%)</code>
                </span>
                <span className="text-[#8296AA]">{output.generation_time_ms.toFixed(0)} ms</span>
              </div>
              {output.numerical_warning && (
                <div className="text-[11px] text-amber-200 bg-amber-500/10 border border-amber-500/25 rounded px-2.5 py-1.5">
                  {output.numerical_warning}
                </div>
              )}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <figure className="space-y-1.5">
                  <img
                    src={gradcam.original_base64}
                    alt="Original solar panel"
                    className="w-full h-56 object-contain bg-[#071A2B] rounded-lg border border-[#38536B]"
                  />
                  <figcaption className="text-xs text-[#B8C7D9] text-center">Original Image</figcaption>
                </figure>
                <figure className="space-y-1.5">
                  <img
                    src={output.heatmap_base64}
                    alt={`${output.model_name} heatmap`}
                    className="w-full h-56 object-contain bg-[#071A2B] rounded-lg border border-[#38536B]"
                  />
                  <figcaption className="text-xs text-[#B8C7D9] text-center">
                    {output.explanation_method === 'gradcam++' ? 'Grad-CAM++' : 'Grad-CAM'} Heatmap ({output.target_layer}, {output.spatial_grid})
                  </figcaption>
                </figure>
                <figure className="space-y-1.5">
                  <img
                    src={output.overlay_base64}
                    alt={`${output.model_name} overlay`}
                    className="w-full h-56 object-contain bg-[#071A2B] rounded-lg border border-[#38536B]"
                  />
                  <figcaption className="text-xs text-[#B8C7D9] text-center">
                    Overlay Visualization ({output.target_class})
                  </figcaption>
                </figure>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Side-by-Side Grad-CAM vs Grad-CAM++ Comparison */}
      {gradcamCompare && (
        <div className="rounded-xl solar-card border border-[#38536B] p-5 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h2 className="font-semibold text-white">Grad-CAM vs. Grad-CAM++ Comparison</h2>
              <p className="text-xs text-[#B8C7D9]">
                Identical input image and preprocessing ({gradcamCompare.std.preprocessing_mode}).
              </p>
            </div>
            <span className="text-[11px] px-2.5 py-1 rounded-full bg-amber-500/10 text-amber-300 border border-amber-500/20">
              Classification Explanation Only
            </span>
          </div>

          <div className="text-xs text-amber-200/90 bg-amber-500/10 border border-amber-500/25 rounded-lg p-3">
            Grad-CAM highlights image regions that influenced the model&apos;s classification. It does not independently verify the physical location, extent or severity of a defect.
          </div>

          {Object.keys(gradcamCompare.std.models).map((key) => {
            const s = gradcamCompare.std.models[key];
            const p = gradcamCompare.pp.models[key];
            if (!s || !p) return null;
            return (
              <div key={key} className="space-y-3 border-t border-[#38536B] pt-4 first:border-t-0 first:pt-0">
                <div className="flex flex-wrap items-center gap-3 text-xs">
                  <span className="text-sm font-semibold text-[#FFB000]">{s.model_name}</span>
                  <span className="text-[#B8C7D9]">
                    Layer: <code className="text-[#F4F7FA]">{s.target_layer}</code> ({s.spatial_grid})
                  </span>
                  <span className="text-[#B8C7D9]">
                    Predicted: <strong className="text-emerald-300">{s.predicted_class}</strong> ({s.confidence_percent.toFixed(1)}%)
                  </span>
                  <span className="text-[#B8C7D9]">
                    Target: <strong className="text-white">{s.target_class}</strong> ({(s.target_class_confidence * 100).toFixed(1)}%)
                  </span>
                </div>
                {p.numerical_warning && (
                  <div className="text-[11px] text-amber-200 bg-amber-500/10 border border-amber-500/25 rounded px-2.5 py-1.5">
                    {p.numerical_warning}
                  </div>
                )}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <figure className="space-y-1">
                    <img
                      src={gradcamCompare.std.original_base64}
                      alt="Original"
                      className="w-full h-48 object-contain bg-[#071A2B] rounded-lg border border-[#38536B]"
                    />
                    <figcaption className="text-[11px] text-[#B8C7D9] text-center">Original Image</figcaption>
                  </figure>
                  <figure className="space-y-1">
                    <img
                      src={s.heatmap_base64}
                      alt="Grad-CAM heatmap"
                      className="w-full h-48 object-contain bg-[#071A2B] rounded-lg border border-[#38536B]"
                    />
                    <figcaption className="text-[11px] text-[#B8C7D9] text-center">
                      Grad-CAM ({s.peak_location_pct.x}%, {s.peak_location_pct.y}%) · {s.generation_time_ms.toFixed(0)}ms
                    </figcaption>
                  </figure>
                  <figure className="space-y-1">
                    <img
                      src={p.heatmap_base64}
                      alt="Grad-CAM++ heatmap"
                      className="w-full h-48 object-contain bg-[#071A2B] rounded-lg border border-[#38536B]"
                    />
                    <figcaption className="text-[11px] text-[#B8C7D9] text-center">
                      Grad-CAM++ ({p.peak_location_pct.x}%, {p.peak_location_pct.y}%) · {p.generation_time_ms.toFixed(0)}ms
                    </figcaption>
                  </figure>
                  <figure className="space-y-1">
                    <img
                      src={p.overlay_base64}
                      alt="Grad-CAM++ overlay"
                      className="w-full h-48 object-contain bg-[#071A2B] rounded-lg border border-[#38536B]"
                    />
                    <figcaption className="text-[11px] text-[#B8C7D9] text-center">
                      Grad-CAM++ Overlay ({p.target_class})
                    </figcaption>
                  </figure>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Optional Defect Localization Module (honest status — never fabricated) */}
      <div className="rounded-xl solar-card border border-[#38536B] p-5 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold text-white text-sm">
            Defect Localization Module (Bounding Boxes / Segmentation)
          </h2>
          <span className="text-[11px] px-2.5 py-0.5 rounded-full bg-[#163750] text-[#F4F7FA] border border-[#38536B]">
            {localizationStatus?.available ? 'Available' : 'Not Configured'}
          </span>
        </div>
        <p className="text-xs text-[#B8C7D9]">
          {localizationStatus?.status_message ||
            'No trained bounding-box or segmentation localization model is configured. The current dataset contains image-level labels only; Grad-CAM explanations do not substitute for verified defect localization.'}
        </p>
        <p className="text-[11px] text-[#8296AA]">
          Supported future architectures:{' '}
          {(localizationStatus?.supported_future_architectures || ['YOLO (bounding boxes)', 'U-Net (segmentation masks)']).join(' · ')}
        </p>
      </div>
    </div>
  );
}

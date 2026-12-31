import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, CheckCircle2, Images, Loader2, ScanSearch, UploadCloud } from 'lucide-react';
import { api } from '../api';
import type { InspectionSummary, PanelRecord } from '../types';

const ALLOWED_TYPES = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];
const ALLOWED_EXTS = ['.jpg', '.jpeg', '.png', '.webp'];
const MAX_BYTES = 10 * 1024 * 1024;

export default function ImageManagement() {
  const inputRef = useRef<HTMLInputElement>(null);
  const [panels, setPanels] = useState<PanelRecord[]>([]);
  const [history, setHistory] = useState<InspectionSummary[]>([]);
  const [panelFilter, setPanelFilter] = useState('');
  const [selectedPanel, setSelectedPanel] = useState('PANEL-015');

  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadSuccess, setUploadSuccess] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const loadData = async () => {
    try {
      const [p, h] = await Promise.all([api.getPanels(), api.getInspectionHistory(100)]);
      setPanels(p.items);
      setHistory(h.items);
      setLoadError(null);
    } catch (err: unknown) {
      setLoadError(err instanceof Error ? err.message : 'Unable to reach backend API.');
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleFilePick = (next: File | null) => {
    setUploadSuccess(null);
    setValidationError(null);
    if (!next) return;

    const lowerName = next.name.toLowerCase();
    const extOk = ALLOWED_EXTS.some((ext) => lowerName.endsWith(ext));
    const typeOk = !next.type || ALLOWED_TYPES.includes(next.type.toLowerCase());
    if (!extOk || !typeOk) {
      setValidationError('Unsupported format. Upload JPG, JPEG, PNG, or WEBP.');
      return;
    }
    if (next.size === 0) {
      setValidationError('Selected image file is empty.');
      return;
    }
    if (next.size > MAX_BYTES) {
      setValidationError('File exceeds maximum allowed size of 10 MB.');
      return;
    }

    setFile(next);
    setPreviewUrl(URL.createObjectURL(next));
  };

  const handleUploadAndClassify = async () => {
    if (!file) {
      setValidationError('Choose a solar panel image before uploading.');
      return;
    }
    setUploading(true);
    setValidationError(null);
    setUploadSuccess(null);
    try {
      const res = await api.predictImage(file, selectedPanel || undefined);
      setUploadSuccess(
        `Saved ${res.filename} as ${res.inspection_id} (${res.panel_id || 'Unassigned'}).`
      );
      await loadData();
    } catch (err: unknown) {
      setValidationError(err instanceof Error ? err.message : 'Image upload failed.');
    } finally {
      setUploading(false);
    }
  };

  const filtered = panelFilter
    ? history.filter((h) => h.panel_id === panelFilter)
    : history;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-[#F4F7FA] tracking-tight">
            Image <span className="text-[#FFB000]">Management</span>
          </h1>
          <p className="text-sm text-[#B8C7D9] mt-1">
            Upload, validate, preview, and organize solar panel images linked to virtual panel IDs.
          </p>
        </div>
        <span className="text-xs px-3 py-1 rounded-full bg-[#0B2238] border border-[#D18A13] text-[#FFC928]">
          Preprocessing: 299 × 299 RGB · ImageNet Norm
        </span>
      </div>

      {loadError && (
        <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 p-3.5 text-sm text-rose-200 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-rose-400" /> {loadError}
        </div>
      )}

      {validationError && (
        <div className="rounded-xl bg-rose-500/10 border border-rose-500/35 p-3.5 text-sm text-rose-200 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-rose-400" /> {validationError}
        </div>
      )}

      {uploadSuccess && (
        <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/35 p-3.5 text-sm text-emerald-200 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-400" /> {uploadSuccess}
        </div>
      )}

      {/* Upload & Panel Link */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div
          onClick={() => inputRef.current?.click()}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            handleFilePick(e.dataTransfer.files?.[0] || null);
          }}
          className="lg:col-span-2 rounded-xl border-2 border-dashed border-[#FFB000] solar-upload-bg hover:border-[#FFC928] p-6 min-h-[240px] flex flex-col items-center justify-center cursor-pointer transition-colors"
        >
          <input
            ref={inputRef}
            type="file"
            accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
            className="hidden"
            onChange={(e) => handleFilePick(e.target.files?.[0] || null)}
          />
          {previewUrl ? (
            <div className="flex flex-col items-center gap-2">
              <img
                src={previewUrl}
                alt="Preview"
                className="max-h-48 rounded-lg border border-[#38536B] object-contain"
              />
              <span className="text-xs text-[#B8C7D9]">
                {file?.name} ({((file?.size || 0) / 1024).toFixed(1)} KB) — click to replace
              </span>
            </div>
          ) : (
            <div className="text-center space-y-2">
              <UploadCloud className="w-10 h-10 text-[#FFB000] mx-auto" />
              <div className="text-sm font-medium text-[#F4F7FA]">
                Drop a solar panel photograph here or click to select
              </div>
              <div className="text-xs text-[#B8C7D9]">
                JPG, JPEG, PNG, WEBP · Max 10 MB · RGB images only
              </div>
            </div>
          )}
        </div>

        <div className="rounded-xl solar-card border border-[#38536B] p-5 flex flex-col justify-between gap-4">
          <div className="space-y-3">
            <div>
              <label className="block text-xs font-medium text-[#B8C7D9] mb-1.5">
                Assign Virtual Panel ID
              </label>
              <select
                value={selectedPanel}
                onChange={(e) => setSelectedPanel(e.target.value)}
                className="w-full rounded-lg solar-input border px-3 py-2 text-sm focus:outline-none"
              >
                <option value="">Unassigned</option>
                {panels.map((p) => (
                  <option key={p.panel_id} value={p.panel_id}>
                    {p.panel_id} (Row {p.row_index + 1}, Col {p.col_index + 1})
                  </option>
                ))}
              </select>
            </div>
            <p className="text-xs text-[#8296AA] leading-relaxed">
              Uploaded images are validated and processed independently by InceptionV3 and IncepViT.
              Image uploads do not measure electrical voltage, current, or power.
            </p>
          </div>

          <button
            onClick={handleUploadAndClassify}
            disabled={!file || uploading}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg solar-btn-primary disabled:opacity-50 font-semibold text-sm"
          >
            {uploading ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" /> Validating & Classifying...
              </>
            ) : (
              <>
                <ScanSearch className="w-4 h-4" /> Upload & Run Classification
              </>
            )}
          </button>
        </div>
      </div>

      {/* Stored Image Gallery */}
      <div className="rounded-xl solar-card border border-[#38536B] p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <h2 className="font-semibold text-[#F4F7FA] flex items-center gap-2">
            <Images className="w-4 h-4 text-[#FFB000]" /> Stored Inspection Images ({filtered.length})
          </h2>
          <select
            value={panelFilter}
            onChange={(e) => setPanelFilter(e.target.value)}
            className="rounded-lg solar-input border px-3 py-1.5 text-xs focus:outline-none"
          >
            <option value="">All Panel IDs</option>
            {panels.map((p) => (
              <option key={p.panel_id} value={p.panel_id}>
                {p.panel_id}
              </option>
            ))}
          </select>
        </div>

        {filtered.length === 0 ? (
          <div className="text-sm text-[#B8C7D9] py-8 text-center">
            No images match this filter yet.
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
            {filtered.map((item) => (
              <div
                key={item.inspection_id}
                className="rounded-xl bg-[#0B2238] border border-[#38536B] overflow-hidden flex flex-col"
              >
                <div className="h-36 bg-[#071A2B] flex items-center justify-center overflow-hidden border-b border-[#38536B]">
                  {item.image_url ? (
                    <img
                      src={item.image_url}
                      alt={item.filename}
                      className="w-full h-full object-contain"
                    />
                  ) : (
                    <Images className="w-8 h-8 text-[#38536B]" />
                  )}
                </div>
                <div className="p-3 space-y-2 flex-1 flex flex-col justify-between">
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-mono text-[#FFB000]">{item.inspection_id}</span>
                      <span className="font-mono text-[#B8C7D9]">{item.panel_id || 'Unassigned'}</span>
                    </div>
                    <div className="text-xs text-[#F4F7FA] truncate" title={item.filename}>
                      {item.filename}
                    </div>
                    <div className="text-[11px] text-[#8296AA]">
                      {new Date(item.timestamp).toLocaleString()}
                    </div>
                  </div>
                  <Link
                    to={`/inspection?inspection=${encodeURIComponent(item.inspection_id)}`}
                    className="w-full text-center text-xs py-1.5 rounded-lg bg-[#163750] hover:bg-[#1D4563] border border-[#D18A13]/70 text-[#FFC928] font-medium transition-colors"
                  >
                    Open Classification & Grad-CAM
                  </Link>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

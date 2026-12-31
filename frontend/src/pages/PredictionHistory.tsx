import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Download, History, Search } from 'lucide-react';
import { api } from '../api';
import ResolutionHistory from '../components/ResolutionHistory';
import type { InspectionSummary, RecommendationHistoryItem } from '../types';

export default function PredictionHistory() {
  const [history, setHistory] = useState<InspectionSummary[]>([]);
  const [recHistory, setRecHistory] = useState<RecommendationHistoryItem[]>([]);
  const [query, setQuery] = useState('');
  const [classFilter, setClassFilter] = useState('');

  useEffect(() => {
    Promise.all([
      api.getInspectionHistory(200),
      api.getRecommendationHistory({ limit: 100 }),
    ])
      .then(([inspRes, recRes]) => {
        setHistory(inspRes.items);
        setRecHistory(recRes.items);
      })
      .catch(() => {});
  }, []);

  const filtered = history.filter((item) => {
    const q = query.trim().toLowerCase();
    const matchesQuery =
      !q ||
      item.inspection_id.toLowerCase().includes(q) ||
      (item.panel_id || '').toLowerCase().includes(q) ||
      item.filename.toLowerCase().includes(q);
    const matchesClass =
      !classFilter ||
      item.inception_v3.predicted_class === classFilter ||
      item.incep_vit.predicted_class === classFilter;
    return matchesQuery && matchesClass;
  });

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
    const rows = filtered.map((h) =>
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
    a.download = 'impeccable_prediction_history.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const downloadJson = () => {
    const blob = new Blob([JSON.stringify(filtered, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'impeccable_prediction_history.json';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-[#F4F7FA] tracking-tight">
            Inspection & Resolution <span className="text-[#FFB000]">History</span>
          </h1>
          <p className="text-sm text-[#B8C7D9] mt-1">
            Centralized SQLite records for InceptionV3/IncepViT classifications and fault recommendation resolution history.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            onClick={downloadCsv}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg solar-btn-primary text-xs font-semibold"
          >
            <Download className="w-3.5 h-3.5" /> Export CSV
          </button>
          <button
            onClick={downloadJson}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#0B2238] hover:bg-[#163750] border border-[#38536B] text-[#F4F7FA] text-xs font-medium"
          >
            <Download className="w-3.5 h-3.5" /> Export JSON
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="rounded-xl solar-card border border-[#38536B] p-4 flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-[#8296AA] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by Inspection ID, Panel ID, or filename..."
            className="w-full rounded-lg solar-input border pl-9 pr-3 py-2 text-sm focus:outline-none"
          />
        </div>
        <select
          value={classFilter}
          onChange={(e) => setClassFilter(e.target.value)}
          className="rounded-lg solar-input border px-3 py-2 text-sm focus:outline-none"
        >
          <option value="">All Classes</option>
          <option value="Bird-drop">Bird-drop</option>
          <option value="Clean">Clean</option>
          <option value="Dusty">Dusty</option>
          <option value="Electrical-Damage">Electrical-Damage</option>
          <option value="Physical-Damage">Physical-Damage</option>
          <option value="Snow-Covered">Snow-Covered</option>
        </select>
      </div>

      {/* History Table */}
      <div className="rounded-xl solar-card border border-[#38536B] p-5">
        <h2 className="font-semibold text-[#F4F7FA] mb-4 flex items-center gap-2">
          <History className="w-4 h-4 text-[#FFB000]" /> Inspection Records ({filtered.length})
        </h2>
        {filtered.length === 0 ? (
          <div className="text-sm text-[#B8C7D9] py-8 text-center">
            No matching prediction records found.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="text-xs text-[#B8C7D9] uppercase border-b border-[#38536B]">
                <tr>
                  <th className="py-2 pr-4">Inspection ID</th>
                  <th className="py-2 pr-4">Panel</th>
                  <th className="py-2 pr-4">File</th>
                  <th className="py-2 pr-4">InceptionV3</th>
                  <th className="py-2 pr-4">IncepViT</th>
                  <th className="py-2 pr-4">Agreement</th>
                  <th className="py-2 pr-4">Timestamp</th>
                  <th className="py-2">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#38536B]/55">
                {filtered.map((item) => (
                  <tr key={item.inspection_id} className="hover:bg-[#163750]/45">
                    <td className="py-2.5 pr-4 font-mono text-xs text-[#FFB000]">{item.inspection_id}</td>
                    <td className="py-2.5 pr-4 font-mono text-xs text-[#F4F7FA]">{item.panel_id || '—'}</td>
                    <td className="py-2.5 pr-4 text-xs text-[#F4F7FA] max-w-[180px] truncate">{item.filename}</td>
                    <td className="py-2.5 pr-4 text-xs text-[#F4F7FA]">
                      {item.inception_v3.predicted_class}{' '}
                      <span className="text-[#FFC928]">({item.inception_v3.confidence_percent.toFixed(1)}%)</span>
                    </td>
                    <td className="py-2.5 pr-4 text-xs text-[#F4F7FA]">
                      {item.incep_vit.predicted_class}{' '}
                      <span className="text-[#F97316]">({item.incep_vit.confidence_percent.toFixed(1)}%)</span>
                    </td>
                    <td className="py-2.5 pr-4">
                      <span
                        className={`text-[11px] px-2 py-0.5 rounded-full ${
                          item.models_agree
                            ? 'bg-emerald-500/15 text-emerald-300'
                            : 'bg-[#F97316]/20 text-[#FFC928]'
                        }`}
                      >
                        {item.models_agree ? 'Agree' : 'Differ'}
                      </span>
                    </td>
                    <td className="py-2.5 pr-4 text-xs text-[#B8C7D9] whitespace-nowrap">
                      {new Date(item.timestamp).toLocaleString()}
                    </td>
                    <td className="py-2.5">
                      <Link
                        to={`/inspection?inspection=${encodeURIComponent(item.inspection_id)}`}
                        className="text-xs px-2.5 py-1 rounded bg-[#163750] hover:bg-[#1D4563] border border-[#D18A13]/70 text-[#FFC928]"
                      >
                        View
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Recommendation Resolution History */}
      <div className="rounded-xl solar-card border border-[#38536B] p-5">
        <ResolutionHistory items={recHistory} />
      </div>
    </div>
  );
}

import { ArrowRight, History } from 'lucide-react';
import type { RecommendationHistoryItem } from '../types';

function statusPill(status: string): string {
  if (status === 'Resolved') return 'bg-emerald-500/20 text-emerald-300 border-emerald-500/35';
  if (status === 'In Progress') return 'bg-[#FFB000]/20 text-[#FFC928] border-[#D18A13]';
  return 'bg-[#163750] text-[#B8C7D9] border-[#38536B]';
}

interface ResolutionHistoryProps {
  items: RecommendationHistoryItem[];
}

export default function ResolutionHistory({ items }: ResolutionHistoryProps) {
  return (
    <div className="border-t border-[#38536B]/80 pt-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <History className="w-4 h-4 text-[#FFB000]" />
          <h3 className="text-sm font-semibold text-[#F4F7FA]">Resolution History</h3>
        </div>
        <span className="text-[11px] text-[#8296AA]">
          {items.length === 0 ? 'No changes recorded' : `${items.length} event${items.length === 1 ? '' : 's'} · newest first`}
        </span>
      </div>

      {items.length === 0 ? (
        <div className="rounded-lg bg-[#071A2B]/80 border border-dashed border-[#38536B] px-4 py-4 text-xs text-[#8296AA] text-center">
          No manual action status updates recorded for this inspection yet. Update any action above to log a real audit entry.
        </div>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-[#38536B]">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#071A2B] text-[#B8C7D9] uppercase tracking-wider text-[10px] border-b border-[#38536B]">
              <tr>
                <th className="py-2 px-3">Time</th>
                <th className="py-2 px-3">Rec ID</th>
                <th className="py-2 px-3">Panel</th>
                <th className="py-2 px-3">Finding</th>
                <th className="py-2 px-3">Action</th>
                <th className="py-2 px-3">Status Change</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#38536B]/55 bg-[#0B2238]/70">
              {items.map((entry) => (
                <tr key={entry.history_id} className="hover:bg-[#163750]/60 transition-colors">
                  <td className="py-2 px-3 text-[#B8C7D9] whitespace-nowrap">
                    {new Date(entry.updated_at).toLocaleString()}
                  </td>
                  <td className="py-2 px-3 font-mono text-[#FFB000] whitespace-nowrap">
                    {entry.recommendation_id}
                  </td>
                  <td className="py-2 px-3 font-mono text-[#F4F7FA] whitespace-nowrap">
                    {entry.panel_id || '—'}
                  </td>
                  <td className="py-2 px-3 text-[#F4F7FA]">{entry.fault_finding}</td>
                  <td className="py-2 px-3 text-[#B8C7D9]">{entry.action_name}</td>
                  <td className="py-2 px-3 whitespace-nowrap">
                    <span className="inline-flex items-center gap-1.5">
                      <span
                        className={`px-1.5 py-0.5 rounded border text-[10px] font-semibold ${statusPill(
                          entry.previous_status
                        )}`}
                      >
                        {entry.previous_status}
                      </span>
                      <ArrowRight className="w-3 h-3 text-[#8296AA]" />
                      <span
                        className={`px-1.5 py-0.5 rounded border text-[10px] font-semibold ${statusPill(
                          entry.new_status
                        )}`}
                      >
                        {entry.new_status}
                      </span>
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

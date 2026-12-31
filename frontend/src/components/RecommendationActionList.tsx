import { CheckCircle2, Clock, Loader2 } from 'lucide-react';
import type { ActionStatus, RecommendationActionItem } from '../types';

const STATUS_OPTIONS: ActionStatus[] = ['Pending', 'In Progress', 'Resolved'];

function statusBadgeClasses(status: ActionStatus): string {
  switch (status) {
    case 'Resolved':
      return 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40';
    case 'In Progress':
      return 'bg-[#FFB000]/20 text-[#FFC928] border-[#D18A13]';
    default:
      return 'bg-[#163750] text-[#B8C7D9] border-[#38536B]';
  }
}

function StatusIcon({ status }: { status: ActionStatus }) {
  if (status === 'Resolved') return <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />;
  if (status === 'In Progress') return <Clock className="w-3.5 h-3.5 text-[#FFB000] shrink-0" />;
  return <span className="w-2 h-2 rounded-full bg-[#8296AA] shrink-0 ml-0.5 mr-0.5" />;
}

interface RecommendationActionListProps {
  actions: RecommendationActionItem[];
  updatingActionId: string | null;
  onStatusChange: (actionId: string, nextStatus: ActionStatus) => void;
}

export default function RecommendationActionList({
  actions,
  updatingActionId,
  onStatusChange,
}: RecommendationActionListProps) {
  if (actions.length === 0) {
    return (
      <div className="text-xs text-[#8296AA] italic py-2">
        No recommended actions listed for this finding.
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <div className="text-[11px] uppercase tracking-wider font-semibold text-[#B8C7D9]">
        Recommended Actions
      </div>
      <ul className="space-y-2">
        {actions.map((action) => {
          const isUpdating = updatingActionId === action.action_id;
          return (
            <li
              key={action.action_id}
              className="rounded-lg bg-[#0B2238] border border-[#38536B] px-3 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
            >
              <div className="flex items-center gap-2 min-w-0">
                {isUpdating ? (
                  <Loader2 className="w-3.5 h-3.5 text-[#FFB000] animate-spin shrink-0" />
                ) : (
                  <StatusIcon status={action.status} />
                )}
                <span className="text-xs sm:text-sm text-[#F4F7FA] leading-snug">
                  {action.action_name}
                </span>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <span
                  className={`hidden md:inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold border ${statusBadgeClasses(
                    action.status
                  )}`}
                >
                  {action.status}
                </span>
                <label className="sr-only" htmlFor={`status-${action.action_id}`}>
                  Action status for {action.action_name}
                </label>
                <select
                  id={`status-${action.action_id}`}
                  value={action.status}
                  disabled={isUpdating}
                  onChange={(e) => onStatusChange(action.action_id, e.target.value as ActionStatus)}
                  className="solar-input rounded-md border px-2.5 py-1 text-xs font-medium focus:outline-none disabled:opacity-60 cursor-pointer"
                >
                  {STATUS_OPTIONS.map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                </select>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

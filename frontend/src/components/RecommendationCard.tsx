import type { ActionStatus, RecommendationItem, RecommendationPriority } from '../types';
import RecommendationActionList from './RecommendationActionList';

function priorityBadgeClasses(priority: RecommendationPriority): string {
  switch (priority) {
    case 'Critical':
      return 'bg-rose-500/20 text-rose-300 border-rose-500/45';
    case 'High':
      return 'bg-[#F97316]/20 text-[#F97316] border-[#F97316]/50';
    case 'Medium':
      return 'bg-[#FFB000]/20 text-[#FFC928] border-[#D18A13]';
    default:
      return 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35';
  }
}

function reviewBadgeClasses(status: string): string {
  if (status === 'Resolved') return 'bg-emerald-500/20 text-emerald-300 border-emerald-500/35';
  if (status === 'In Progress') return 'bg-[#FFB000]/20 text-[#FFC928] border-[#D18A13]';
  if (status === 'Routine') return 'bg-[#163750] text-[#B8C7D9] border-[#38536B]';
  return 'bg-[#F97316]/15 text-[#FFC928] border-[#D18A13]';
}

interface RecommendationCardProps {
  recommendation: RecommendationItem;
  updatingActionId: string | null;
  onStatusChange: (recommendationId: string, actionId: string, nextStatus: ActionStatus) => void;
}

export default function RecommendationCard({
  recommendation,
  updatingActionId,
  onStatusChange,
}: RecommendationCardProps) {
  const isIncepViT = recommendation.model_name === 'IncepViT';
  const accentBorder = isIncepViT ? 'border-[#F97316]/65' : 'border-[#FFB000]/65';
  const barGradient = isIncepViT
    ? 'from-[#F97316] to-[#FFB000]'
    : 'from-[#FFB000] to-[#FFC928]';
  const modelColor = isIncepViT ? 'text-[#F97316]' : 'text-[#FFB000]';

  return (
    <article
      className={`rounded-xl bg-[#071A2B]/80 border ${accentBorder} p-4 sm:p-5 flex flex-col gap-4`}
    >
      {/* Top Row: Model & Badges */}
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2 text-[11px]">
            <span className={`uppercase tracking-wider font-semibold ${modelColor}`}>
              {recommendation.model_name}
            </span>
            <span className="text-[#8296AA]">•</span>
            <span className="font-mono text-[#8296AA]">{recommendation.recommendation_id}</span>
          </div>
          <h3 className="text-base sm:text-lg font-bold text-[#F4F7FA] leading-snug">
            {recommendation.fault_finding}
          </h3>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <span
            className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${priorityBadgeClasses(
              recommendation.priority
            )}`}
          >
            {recommendation.priority} priority
          </span>
          <span
            className={`px-2.5 py-0.5 rounded-full text-[11px] font-medium border ${reviewBadgeClasses(
              recommendation.review_status
            )}`}
          >
            {recommendation.review_status}
          </span>
        </div>
      </div>

      {/* Classification Summary */}
      <p className="text-xs text-[#B8C7D9] leading-relaxed">{recommendation.summary}</p>

      {/* Real Model Class Probability Bar */}
      <div className="rounded-lg bg-[#0B2238] border border-[#38536B] p-3 space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="text-[#B8C7D9]">
            Model confidence ({recommendation.model_name} →{' '}
            <strong className="text-[#F4F7FA]">{recommendation.predicted_class}</strong>)
          </span>
          <span className="text-sm font-bold text-[#FFC928] font-mono">
            {recommendation.confidence_percent.toFixed(1)}%
          </span>
        </div>
        <div className="h-2.5 rounded-full bg-[#163750] overflow-hidden">
          <div
            className={`h-full bg-gradient-to-r ${barGradient} transition-all duration-300`}
            style={{ width: `${Math.max(0, Math.min(100, recommendation.confidence_percent))}%` }}
          />
        </div>
        <div className="text-[10px] text-[#8296AA]">
          Classification probability from backend response — not fault severity or localization confidence.
          Priority is assigned by transparent class rules.
        </div>
      </div>

      {/* Interactive Recommended Actions */}
      <RecommendationActionList
        actions={recommendation.actions}
        updatingActionId={updatingActionId}
        onStatusChange={(actionId, nextStatus) =>
          onStatusChange(recommendation.recommendation_id, actionId, nextStatus)
        }
      />
    </article>
  );
}

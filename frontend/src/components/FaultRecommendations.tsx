import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, Lightbulb, Loader2, ShieldAlert } from 'lucide-react';
import { api } from '../api';
import type {
  ActionStatus,
  InspectionRecommendationsResponse,
  RecommendationHistoryItem,
  RecommendationItem,
} from '../types';
import RecommendationCard from './RecommendationCard';

interface FaultRecommendationsProps {
  inspectionId: string;
}

function deriveOverallBadge(recs: RecommendationItem[]): { label: string; className: string } {
  if (recs.length === 0) {
    return { label: 'Pending', className: 'bg-[#163750] text-[#B8C7D9] border-[#38536B]' };
  }
  if (recs.every((r) => r.review_status === 'Resolved')) {
    return { label: 'Resolved', className: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40' };
  }
  if (recs.some((r) => r.review_status === 'In Progress' || r.review_status === 'Resolved')) {
    return { label: 'In Progress', className: 'bg-[#FFB000]/20 text-[#FFC928] border-[#D18A13]' };
  }
  if (recs.every((r) => r.priority === 'Informational')) {
    return { label: 'Routine', className: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35' };
  }
  return { label: 'Needs review', className: 'bg-[#F97316]/20 text-[#FFC928] border-[#D18A13]' };
}

export default function FaultRecommendations({ inspectionId }: FaultRecommendationsProps) {
  const [data, setData] = useState<InspectionRecommendationsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [updatingActionId, setUpdatingActionId] = useState<string | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);

  const fetchRecommendations = useCallback(async () => {
    setLoading(true);
    setError(null);
    setStatusError(null);
    try {
      const res = await api.getInspectionRecommendations(inspectionId);
      setData(res);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to load AI fault recommendations.');
    } finally {
      setLoading(false);
    }
  }, [inspectionId]);

  useEffect(() => {
    fetchRecommendations();
  }, [fetchRecommendations]);

  const handleStatusChange = async (
    recommendationId: string,
    actionId: string,
    nextStatus: ActionStatus
  ) => {
    if (!data) return;
    const prevSnapshot: InspectionRecommendationsResponse = JSON.parse(JSON.stringify(data));
    setStatusError(null);
    setUpdatingActionId(actionId);

    // Immediate optimistic UI update
    setData((current) => {
      if (!current) return current;
      return {
        ...current,
        recommendations: current.recommendations.map((rec) => {
          if (rec.recommendation_id !== recommendationId) return rec;
          const updatedActions = rec.actions.map((act) =>
            act.action_id === actionId ? { ...act, status: nextStatus } : act
          );
          const allResolved = updatedActions.every((a) => a.status === 'Resolved');
          const anyActive = updatedActions.some((a) => a.status !== 'Pending');
          const nextReview = allResolved
            ? 'Resolved'
            : anyActive
            ? 'In Progress'
            : rec.priority === 'Informational'
            ? 'Routine'
            : 'Needs review';
          return { ...rec, actions: updatedActions, review_status: nextReview };
        }),
      };
    });

    try {
      const updated = await api.updateRecommendationActionStatus(
        recommendationId,
        actionId,
        nextStatus
      );
      setData((current) => {
        if (!current) return current;
        return {
          ...current,
          recommendations: current.recommendations.map((rec) =>
            rec.recommendation_id === recommendationId ? updated.recommendation : rec
          ),
          history: updated.history as RecommendationHistoryItem[],
        };
      });
    } catch (err: unknown) {
      // Revert cleanly on persistence failure
      setData(prevSnapshot);
      setStatusError(
        err instanceof Error
          ? `Failed to save status update: ${err.message}`
          : 'Failed to save status update.'
      );
    } finally {
      setUpdatingActionId(null);
    }
  };

  if (loading) {
    return (
      <section className="rounded-xl solar-card border border-[#38536B] p-6 flex items-center gap-3 text-sm text-[#B8C7D9]">
        <Loader2 className="w-4 h-4 text-[#FFB000] animate-spin" />
        <span>Generating rule-based AI fault recommendations from actual model predictions...</span>
      </section>
    );
  }

  if (error || !data) {
    return (
      <section className="rounded-xl solar-card border border-rose-500/40 p-5 flex items-start gap-3 text-sm text-rose-200">
        <AlertTriangle className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
        <div className="space-y-1">
          <div className="font-semibold">AI Fault Recommendations unavailable</div>
          <div className="text-xs text-rose-200/80">{error || 'No inspection data returned.'}</div>
        </div>
      </section>
    );
  }

  const overallBadge = deriveOverallBadge(data.recommendations);

  return (
    <section
      aria-labelledby="fault-recommendations-heading"
      className="rounded-xl solar-card border border-[#D18A13]/75 p-5 sm:p-6 space-y-5 shadow-lg shadow-[#071A2B]/50"
    >
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#38536B]/80 pb-4">
        <div className="flex items-start gap-3">
          <div className="w-9 h-9 rounded-lg bg-[#FFB000]/15 border border-[#D18A13] flex items-center justify-center shrink-0">
            <Lightbulb className="w-5 h-5 text-[#FFB000]" />
          </div>
          <div>
            <h2
              id="fault-recommendations-heading"
              className="text-lg sm:text-xl font-bold text-[#F4F7FA] tracking-tight"
            >
              AI Fault <span className="text-[#FFB000]">Recommendations</span>
            </h2>
            <p className="text-xs text-[#B8C7D9] mt-0.5">
              AI-assisted inspection findings and maintenance guidance · Inspection{' '}
              <span className="font-mono text-[#FFC928]">{data.inspection_id}</span>
              {data.panel_id ? (
                <>
                  {' '}
                  · Panel <span className="font-mono text-[#F4F7FA]">{data.panel_id}</span>
                </>
              ) : null}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`px-2.5 py-1 rounded-full text-xs font-semibold border ${
              data.models_agree
                ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35'
                : 'bg-[#F97316]/20 text-[#FFC928] border-[#F97316]/50'
            }`}
          >
            {data.models_agree ? 'Models Agree' : 'Models Disagree'}
          </span>
          <span
            className={`px-2.5 py-1 rounded-full text-xs font-semibold border ${overallBadge.className}`}
          >
            {overallBadge.label}
          </span>
        </div>
      </div>

      {/* Model Disagreement Warning */}
      {!data.models_agree && data.disagreement_warning && (
        <div className="rounded-lg bg-[#F97316]/15 border border-[#F97316]/55 p-3.5 flex items-start gap-2.5 text-xs text-[#FFC928]">
          <ShieldAlert className="w-4 h-4 text-[#F97316] shrink-0 mt-0.5" />
          <span>{data.disagreement_warning}</span>
        </div>
      )}

      {/* Status Update Error */}
      {statusError && (
        <div className="rounded-lg bg-rose-500/15 border border-rose-500/40 p-3 text-xs text-rose-200 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
          <span>{statusError}</span>
        </div>
      )}

      {/* Body: Independent Per-Model Recommendation Cards */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        {data.recommendations.map((rec) => (
          <RecommendationCard
            key={rec.recommendation_id}
            recommendation={rec}
            updatingActionId={updatingActionId}
            onStatusChange={handleStatusChange}
          />
        ))}
      </div>

      {/* Safety & Accuracy Disclaimer */}
      <div className="rounded-lg bg-[#0B2238] border border-[#D18A13]/55 px-4 py-3 text-xs text-[#B8C7D9] flex items-start gap-2.5">
        <AlertTriangle className="w-4 h-4 text-[#FFB000] shrink-0 mt-0.5" />
        <span>{data.disclaimer}</span>
      </div>
    </section>
  );
}

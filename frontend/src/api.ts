import type {
  ActionStatus,
  AlertItem,
  GradCamResponse,
  InspectionRecommendationsResponse,
  InspectionSummary,
  LocalizationStatusResponse,
  MaintenanceTask,
  ModelsStatusResponse,
  PanelIntelligenceResponse,
  PanelRecord,
  PredictionResponse,
  PredictiveAnalysis,
  RecommendationActionUpdateResponse,
  RecommendationHistoryItem,
  LatestTelemetryBatchResponse,
  TelemetrySchedulerStatus,
} from './types';

const API_BASE = (import.meta.env.VITE_API_BASE_URL as string | undefined) || '';

async function handleJson<T>(res: Response): Promise<T> {
  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    try {
      const body = await res.json();
      if (body?.detail) message = String(body.detail);
    } catch {
      // keep default message
    }
    throw new Error(message);
  }
  return res.json() as Promise<T>;
}

export const api = {
  baseUrl: API_BASE || window.location.origin,

  async getHealth(): Promise<{ status: string; models_loaded: boolean; device: string; cuda_available: boolean }> {
    return handleJson(await fetch(`${API_BASE}/health`));
  },

  async getModelsStatus(): Promise<ModelsStatusResponse> {
    return handleJson(await fetch(`${API_BASE}/models/status`));
  },

  async predictImage(file: File, panelId?: string): Promise<PredictionResponse> {
    const form = new FormData();
    form.append('file', file);
    if (panelId) form.append('panel_id', panelId);
    return handleJson(
      await fetch(`${API_BASE}/api/v1/inspection/predict`, {
        method: 'POST',
        body: form,
      })
    );
  },

  async generateGradCam(
    file: File,
    options: {
      model?: string;
      method?: 'gradcam' | 'gradcam++';
      targetLayer?: string;
      targetClass?: string;
      panelId?: string;
      inspectionId?: string;
    }
  ): Promise<GradCamResponse> {
    const form = new FormData();
    form.append('file', file);
    form.append('model', options.model || 'both');
    form.append('method', options.method || 'gradcam++');
    if (options.targetLayer) form.append('target_layer', options.targetLayer);
    if (options.targetClass) form.append('target_class', options.targetClass);
    if (options.panelId) form.append('panel_id', options.panelId);
    if (options.inspectionId) form.append('inspection_id', options.inspectionId);
    return handleJson(
      await fetch(`${API_BASE}/api/v1/inspection/gradcam`, {
        method: 'POST',
        body: form,
      })
    );
  },

  async getLocalizationStatus(): Promise<LocalizationStatusResponse> {
    return handleJson(await fetch(`${API_BASE}/api/v1/inspection/localization/status`));
  },

  async getInspectionHistory(limit = 50, panelId?: string): Promise<{ total: number; items: InspectionSummary[] }> {
    const qs = new URLSearchParams({ limit: String(limit) });
    if (panelId) qs.set('panel_id', panelId);
    return handleJson(await fetch(`${API_BASE}/api/v1/inspection/history?${qs.toString()}`));
  },

  async getInspection(inspectionId: string): Promise<InspectionSummary> {
    return handleJson(await fetch(`${API_BASE}/api/v1/inspection/${encodeURIComponent(inspectionId)}`));
  },

  async getInspectionRecommendations(inspectionId: string): Promise<InspectionRecommendationsResponse> {
    return handleJson(
      await fetch(`${API_BASE}/api/v1/inspection/${encodeURIComponent(inspectionId)}/recommendations`)
    );
  },

  async updateRecommendationActionStatus(
    recommendationId: string,
    actionId: string,
    status: ActionStatus
  ): Promise<RecommendationActionUpdateResponse> {
    return handleJson(
      await fetch(
        `${API_BASE}/api/v1/recommendations/${encodeURIComponent(recommendationId)}/actions/${encodeURIComponent(actionId)}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ status }),
        }
      )
    );
  },

  async getRecommendationHistory(options?: {
    inspectionId?: string;
    panelId?: string;
    recommendationId?: string;
    limit?: number;
  }): Promise<{ total: number; items: RecommendationHistoryItem[] }> {
    const qs = new URLSearchParams();
    if (options?.inspectionId) qs.set('inspection_id', options.inspectionId);
    if (options?.panelId) qs.set('panel_id', options.panelId);
    if (options?.recommendationId) qs.set('recommendation_id', options.recommendationId);
    if (options?.limit) qs.set('limit', String(options.limit));
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return handleJson(await fetch(`${API_BASE}/api/v1/recommendations/history${suffix}`));
  },

  async getPanels(includeInactive = false): Promise<{ total: number; is_simulated_telemetry: boolean; items: PanelRecord[] }> {
    const qs = includeInactive ? '?include_inactive=true' : '';
    return handleJson(await fetch(`${API_BASE}/api/v1/panels${qs}`));
  },

  async createPanel(payload: {
    panel_id?: string;
    panel_code?: string;
    farm_id?: string;
    row_index?: number;
    col_index?: number;
    rated_power_w?: number;
    efficiency_factor?: number;
    thermal_offset_c?: number;
    status?: 'healthy' | 'warning' | 'critical';
  }): Promise<PanelRecord> {
    return handleJson(
      await fetch(`${API_BASE}/api/v1/panels`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
    );
  },

  async updatePanelLifecycle(
    panelId: string,
    payload: { is_active?: boolean; status?: 'healthy' | 'warning' | 'critical'; rated_power_w?: number }
  ): Promise<PanelRecord> {
    return handleJson(
      await fetch(`${API_BASE}/api/v1/panels/${encodeURIComponent(panelId)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
    );
  },

  async deactivatePanel(panelId: string): Promise<{ panel_id: string; is_active: boolean; historical_telemetry_preserved: boolean }> {
    return handleJson(
      await fetch(`${API_BASE}/api/v1/panels/${encodeURIComponent(panelId)}`, {
        method: 'DELETE',
      })
    );
  },

  async getLatestTelemetryBatch(signal?: AbortSignal): Promise<LatestTelemetryBatchResponse> {
    return handleJson(await fetch(`${API_BASE}/api/v1/telemetry/latest`, { signal, cache: 'no-store' }));
  },

  async getTelemetryStatus(signal?: AbortSignal): Promise<TelemetrySchedulerStatus> {
    return handleJson(await fetch(`${API_BASE}/api/v1/telemetry/status`, { signal, cache: 'no-store' }));
  },

  async getPanelDetail(panelId: string): Promise<PanelIntelligenceResponse> {
    return handleJson(await fetch(`${API_BASE}/api/v1/panels/${encodeURIComponent(panelId)}`, { cache: 'no-store' }));
  },

  async simulatePanelTelemetry(
    panelId: string,
    timestamp?: string
  ): Promise<{
    panel_id: string;
    is_simulated: boolean;
    created: boolean;
    reading: PanelIntelligenceResponse['telemetry'][number];
    simulation_profile: NonNullable<PanelIntelligenceResponse['simulation_profile']>;
  }> {
    return handleJson(
      await fetch(`${API_BASE}/api/v1/panels/${encodeURIComponent(panelId)}/telemetry/simulate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(timestamp ? { timestamp } : {}),
      })
    );
  },

  async getPredictiveOverview(): Promise<{ is_simulated: boolean; disclaimer: string; items: PredictiveAnalysis[] }> {
    return handleJson(await fetch(`${API_BASE}/api/v1/predictive/overview`));
  },

  async getAlerts(): Promise<{ items: AlertItem[] }> {
    return handleJson(await fetch(`${API_BASE}/api/v1/alerts`));
  },

  async acknowledgeAlert(alertId: string): Promise<void> {
    await handleJson(
      await fetch(`${API_BASE}/api/v1/alerts/${encodeURIComponent(alertId)}/acknowledge`, {
        method: 'POST',
      })
    );
  },

  async getMaintenanceTasks(panelId?: string): Promise<{ total: number; items: MaintenanceTask[] }> {
    const qs = panelId ? `?panel_id=${encodeURIComponent(panelId)}` : '';
    return handleJson(await fetch(`${API_BASE}/api/v1/maintenance${qs}`));
  },

  async createMaintenanceTask(payload: {
    panel_id: string;
    title: string;
    description: string;
    priority: 'low' | 'medium' | 'high' | 'critical';
    source: 'manual' | 'ai_inspection' | 'digital_twin' | 'predictive_alert';
    inspection_id?: string;
    recommended_action?: string;
    assigned_to?: string;
  }): Promise<MaintenanceTask> {
    return handleJson(
      await fetch(`${API_BASE}/api/v1/maintenance`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
    );
  },

  async updateMaintenanceTask(
    taskId: string,
    payload: Partial<Pick<MaintenanceTask, 'status' | 'priority' | 'assigned_to' | 'notes'>>
  ): Promise<MaintenanceTask> {
    return handleJson(
      await fetch(`${API_BASE}/api/v1/maintenance/${encodeURIComponent(taskId)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
    );
  },
};

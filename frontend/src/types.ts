export interface ModelPrediction {
  model_name: string;
  predicted_class: string;
  confidence: number;
  confidence_percent: number;
  probabilities: Record<string, number>;
  model_version?: string | null;
  checkpoint_val_f1?: number | null;
}

export interface PredictionResponse {
  inspection_id: string;
  panel_id?: string | null;
  filename: string;
  device: string;
  processing_time_ms: number;
  preprocessing_mode: string;
  timestamp: string;
  status: string;
  models_agree: boolean;
  image_url?: string | null;
  inception_v3: ModelPrediction;
  incep_vit: ModelPrediction;
  recommended_action: string;
  notes: string;
}

export interface GradCamModelOutput {
  model_name: string;
  explanation_method: string;
  target_layer: string;
  spatial_grid: string;
  target_class: string;
  target_class_index: number;
  target_class_confidence: number;
  predicted_class: string;
  confidence: number;
  confidence_percent: number;
  peak_location_pct: { x: number; y: number };
  generation_time_ms: number;
  max_alpha?: number;
  numerical_warning?: string | null;
  heatmap_base64: string;
  overlay_base64: string;
  heatmap_url?: string | null;
  overlay_url?: string | null;
}

export interface GradCamResponse {
  inspection_id: string;
  panel_id?: string | null;
  filename: string;
  device: string;
  explanation_method: string;
  preprocessing_mode: string;
  processing_time_ms: number;
  original_base64: string;
  original_url?: string | null;
  models: Record<string, GradCamModelOutput>;
  disclaimer: string;
}

export interface LocalizationStatusResponse {
  available: boolean;
  model_type: string;
  dataset_has_annotations: boolean;
  supported_future_architectures: string[];
  status_message: string;
  gradcam_layers: Record<string, string[]>;
  explanation_methods: string[];
}

export interface InspectionSummary {
  inspection_id: string;
  panel_id?: string | null;
  filename: string;
  timestamp: string;
  status: string;
  device: string;
  processing_time_ms: number;
  inception_v3: ModelPrediction;
  incep_vit: ModelPrediction;
  models_agree: boolean;
  image_url?: string | null;
  gradcam_urls?: Record<string, { heatmap_url: string; overlay_url: string }> | null;
  recommended_action: string;
  model_version: string;
}

export interface ModelsStatusResponse {
  all_loaded: boolean;
  device: string;
  cuda_available: boolean;
  classes: string[];
  image_size: number;
  preprocessing_mode: string;
  models: Record<
    string,
    {
      loaded: boolean;
      architecture?: string | null;
      stage?: string | null;
      checkpoint_path: string;
      checkpoint_size_bytes: number;
      best_val_f1?: number | null;
      state_dict_keys?: number | null;
      target_gradcam_layer?: string | null;
      error?: string | null;
    }
  >;
}

export interface TelemetryPoint {
  panel_id: string;
  panel_code?: string;
  timestamp: string;
  recorded_at?: string;
  voltage_v: number;
  current_a: number;
  power_w: number;
  irradiance_wm2: number;
  panel_temp_c: number;
  ambient_temp_c: number;
  humidity_pct: number;
  wind_speed_ms: number;
  is_simulated: boolean;
}

export interface PanelRecord {
  panel_id: string;
  farm_id: string;
  row_index: number;
  col_index: number;
  rated_power_w: number;
  status: 'healthy' | 'warning' | 'critical' | string;
  health_score: number;
  last_inspection_id?: string | null;
  is_virtual: boolean;
  is_active?: boolean;
  updated_at: string;
  latest_telemetry?: TelemetryPoint | null;
}

export interface TelemetrySchedulerStatus {
  running: boolean;
  scheduler_status?: 'running' | 'starting' | 'error' | 'stale' | string;
  telemetry_backend?: 'supabase' | 'sqlite' | string;
  interval_seconds: number;
  cycles_completed: number;
  last_cycle_started_at?: string | null;
  last_successful_cycle_at?: string | null;
  last_cycle_inserted_count?: number;
  last_run_at?: string | null;
  last_error?: string | null;
  active_panel_count?: number;
  active_panels: number;
  total_panels?: number;
  total_telemetry_rows?: number;
  is_simulated: boolean;
  disclaimer: string;
}

export interface LatestTelemetryBatchResponse {
  total: number;
  is_simulated: boolean;
  scheduler: TelemetrySchedulerStatus;
  items: TelemetryPoint[];
}

export interface PredictiveAnalysis {
  panel_id: string;
  is_simulated: boolean;
  disclaimer: string;
  latest_reading?: TelemetryPoint;
  summary_metrics?: {
    avg_daytime_power_w: number;
    peak_panel_temp_c: number;
    avg_output_ratio_pct: number;
  };
  threshold_alerts: { rule: string; severity: string; message: string }[];
  anomalies: { timestamp: string; metric: string; value: number; z_score: number; note: string }[];
  performance_trend: { direction: string; change_pct: number };
  forecast_24h: { horizon_label: string; projected_power_w: number; is_simulated: boolean }[];
  maintenance_risk: { level: string; heuristic_index: number; rationale: string };
}

export interface AlertItem {
  alert_id: string;
  panel_id: string;
  inspection_id?: string | null;
  source: string;
  severity: string;
  title: string;
  message: string;
  acknowledged: boolean;
  created_at: string;
}

export interface MaintenanceTask {
  task_id: string;
  panel_id: string;
  inspection_id?: string | null;
  title: string;
  description: string;
  recommended_action?: string | null;
  priority: 'low' | 'medium' | 'high' | 'critical';
  status: 'open' | 'in_progress' | 'scheduled' | 'completed' | 'cancelled';
  source: 'manual' | 'ai_inspection' | 'digital_twin' | 'predictive_alert';
  assigned_to?: string | null;
  notes?: string | null;
  created_at: string;
  updated_at: string;
}

export interface PanelSimulationProfile {
  panel_id: string;
  base_status: string;
  rated_power_w: number;
  efficiency_factor: number;
  thermal_offset_c: number;
  irradiance_gain: number;
  phase_shift_h: number;
  cloud_susceptibility: number;
  is_simulated: boolean;
  model_note: string;
}

export interface PanelIntelligenceResponse {
  panel: PanelRecord;
  simulation_profile?: PanelSimulationProfile;
  telemetry: TelemetryPoint[];
  telemetry_disclaimer: string;
  latest_inspection?: InspectionSummary | null;
  inspections: InspectionSummary[];
  predictive: PredictiveAnalysis;
  alerts: AlertItem[];
  maintenance_tasks: MaintenanceTask[];
}

export type ActionStatus = 'Pending' | 'In Progress' | 'Resolved';

export type RecommendationPriority = 'Critical' | 'High' | 'Medium' | 'Informational';

export interface RecommendationActionItem {
  action_id: string;
  recommendation_id: string;
  action_name: string;
  status: ActionStatus;
  sort_order: number;
  updated_at: string;
}

export interface RecommendationItem {
  recommendation_id: string;
  inspection_id: string;
  panel_id?: string | null;
  model_name: string;
  predicted_class: string;
  confidence: number;
  confidence_percent: number;
  fault_finding: string;
  summary: string;
  priority: RecommendationPriority;
  review_status: string;
  created_at: string;
  actions: RecommendationActionItem[];
}

export interface RecommendationHistoryItem {
  history_id: string;
  recommendation_id: string;
  action_id: string;
  inspection_id: string;
  panel_id?: string | null;
  fault_finding: string;
  action_name: string;
  previous_status: string;
  new_status: string;
  updated_at: string;
}

export interface InspectionRecommendationsResponse {
  inspection_id: string;
  panel_id?: string | null;
  models_agree: boolean;
  disagreement_warning?: string | null;
  recommendations: RecommendationItem[];
  history: RecommendationHistoryItem[];
  disclaimer: string;
}

export interface RecommendationActionUpdateResponse {
  recommendation: RecommendationItem;
  action: RecommendationActionItem;
  history_entry?: RecommendationHistoryItem | null;
  history: RecommendationHistoryItem[];
}

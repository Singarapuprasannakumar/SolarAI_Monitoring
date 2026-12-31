"""Unified panel intelligence, recommendations, and coherent synthetic solar telemetry.

All electrical and environmental telemetry generated here is SYNTHETIC demonstration data
for an academic software simulation. It is NOT live IoT sensor data, NOT derived from
image classification, and NOT a field-validated electrical model of any specific panel.

Simplified simulation equations (documented coefficients in DEFAULT_SIM_CONFIG):
    T_panel = clamp(T_ambient + k * G + thermal_offset * solar_curve, min_c, max_c)
    I       = I_ref * (G / 1000) * f_T_I * efficiency_factor      (0 when G == 0)
    V       = V_ref * f_G_V * f_T_V * (0.95 + 0.05 * efficiency)  (0 when G == 0)
    P       = min(V * I, P_rated)                                 (0 when G == 0)
"""

from __future__ import annotations

import hashlib
import math
import random
from dataclasses import asdict, dataclass
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional


CLASS_RECOMMENDATIONS: Dict[str, Dict[str, str]] = {
    "Clean": {
        "priority": "low",
        "action": "No corrective action suggested. Continue routine scheduled monitoring.",
        "status": "healthy",
    },
    "Dusty": {
        "priority": "medium",
        "action": "Schedule routine dry or soft-water surface cleaning to reduce soiling loss.",
        "status": "warning",
    },
    "Bird-drop": {
        "priority": "medium",
        "action": "Schedule localized cleaning and consider checking anti-roosting deterrents.",
        "status": "warning",
    },
    "Snow-Covered": {
        "priority": "medium",
        "action": "Monitor natural melt or perform safe snow clearing per site procedure.",
        "status": "warning",
    },
    "Electrical-Damage": {
        "priority": "critical",
        "action": "Flag for qualified electrician inspection (junction box, wiring, thermal check). Do not energize until cleared.",
        "status": "critical",
    },
    "Physical-Damage": {
        "priority": "high",
        "action": "Schedule physical on-site inspection for glass/frame integrity and evaluate panel replacement.",
        "status": "critical",
    },
}


@dataclass(frozen=True)
class SimulationConfig:
    """Configurable coefficients for the academic synthetic solar telemetry engine."""

    sunrise_hour: float = 6.0
    sunset_hour: float = 18.0
    peak_irradiance_wm2: float = 950.0
    ambient_min_c: float = 22.0
    ambient_max_c: float = 33.0
    ambient_peak_hour: float = 14.0
    thermal_coeff_k: float = 0.028  # °C per W/m²
    humidity_min_pct: float = 34.0
    humidity_max_pct: float = 78.0
    wind_base_ms: float = 2.8
    wind_min_ms: float = 0.4
    wind_max_ms: float = 10.0
    ref_voltage_v: float = 38.5
    ref_current_a: float = 10.6
    stc_temp_c: float = 25.0
    current_temp_coeff_per_c: float = 0.0005  # +0.05% / °C
    voltage_temp_coeff_per_c: float = -0.0032  # -0.32% / °C
    panel_temp_min_c: float = 5.0
    panel_temp_max_c: float = 80.0


DEFAULT_SIM_CONFIG = SimulationConfig()


@dataclass(frozen=True)
class PanelSimulationProfile:
    """Deterministic per-panel simulation characteristics."""

    panel_id: str
    base_status: str
    rated_power_w: float
    efficiency_factor: float
    thermal_offset_c: float
    irradiance_gain: float
    phase_shift_h: float
    cloud_susceptibility: float

    def to_dict(self) -> Dict[str, Any]:
        return {
            **asdict(self),
            "is_simulated": True,
            "model_note": (
                "Simplified synthetic simulation profile for academic demonstration; "
                "not physical panel hardware specifications."
            ),
        }


def _stable_rng(*parts: str) -> random.Random:
    """Create a cross-process deterministic PRNG from string key parts."""
    digest = hashlib.sha256("|".join(parts).encode("utf-8")).digest()
    seed = int.from_bytes(digest[:8], "big")
    return random.Random(seed)


def _clamp(value: float, low: float, high: float) -> float:
    return max(low, min(high, value))


def normalize_hour_bucket(ts: Optional[datetime] = None) -> datetime:
    """Normalize a datetime to a UTC top-of-hour bucket for duplicate-free persistence."""
    dt = ts if ts is not None else datetime.now(timezone.utc)
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    else:
        dt = dt.astimezone(timezone.utc)
    return dt.replace(minute=0, second=0, microsecond=0)


def build_panel_profile(
    panel_id: str,
    base_status: str = "healthy",
    rated_power_w: float = 400.0,
) -> PanelSimulationProfile:
    """Build a reproducible per-panel simulation profile."""
    rng = _stable_rng("profile", panel_id)
    if base_status == "critical":
        efficiency_factor = rng.uniform(0.46, 0.62)
        thermal_offset_c = rng.uniform(8.0, 12.5)
    elif base_status == "warning":
        efficiency_factor = rng.uniform(0.72, 0.84)
        thermal_offset_c = rng.uniform(2.5, 5.5)
    else:
        efficiency_factor = rng.uniform(0.91, 0.99)
        thermal_offset_c = rng.uniform(0.0, 2.2)

    return PanelSimulationProfile(
        panel_id=panel_id,
        base_status=base_status,
        rated_power_w=round(float(rated_power_w), 1),
        efficiency_factor=round(efficiency_factor, 4),
        thermal_offset_c=round(thermal_offset_c, 2),
        irradiance_gain=round(rng.uniform(0.95, 1.03), 4),
        phase_shift_h=round(rng.uniform(-0.22, 0.22), 3),
        cloud_susceptibility=round(rng.uniform(0.04, 0.14), 4),
    )


def simulate_panel_reading(
    panel_id: str,
    timestamp: datetime,
    base_status: str = "healthy",
    rated_power_w: float = 400.0,
    config: SimulationConfig = DEFAULT_SIM_CONFIG,
    preserve_subhour: bool = False,
) -> Dict[str, Any]:
    """Deterministically simulate one coherent environmental + electrical reading."""
    if preserve_subhour:
        dt = timestamp.astimezone(timezone.utc) if timestamp.tzinfo else timestamp.replace(tzinfo=timezone.utc)
        bucket = dt.replace(microsecond=0)
    else:
        bucket = normalize_hour_bucket(timestamp)
    bucket_iso = bucket.isoformat()
    profile = build_panel_profile(panel_id, base_status=base_status, rated_power_w=rated_power_w)
    rng = _stable_rng("bucket", panel_id, bucket_iso)

    # Smooth solar elevation proxy (0 at night/sunrise/sunset, 1 at solar noon)
    hour_of_day = bucket.hour + bucket.minute / 60.0 + bucket.second / 3600.0
    shifted_hour = hour_of_day + profile.phase_shift_h
    day_span = config.sunset_hour - config.sunrise_hour
    if config.sunrise_hour < shifted_hour < config.sunset_hour:
        solar_curve = math.sin(math.pi * (shifted_hour - config.sunrise_hour) / day_span)
    else:
        solar_curve = 0.0

    # Day-of-year smooth seasonal/cloud oscillation
    day_idx = bucket.timetuple().tm_yday
    cloud_wave = 0.5 + 0.5 * math.sin((hour_of_day + day_idx * 1.7) * 0.65)
    cloud_factor = _clamp(
        1.0 - profile.cloud_susceptibility * cloud_wave + rng.uniform(-0.025, 0.025),
        0.65,
        1.0,
    )

    # Step 1: Environmental conditions
    if solar_curve > 0.0:
        irradiance = round(
            max(0.0, config.peak_irradiance_wm2 * solar_curve * cloud_factor * profile.irradiance_gain),
            1,
        )
    else:
        irradiance = 0.0

    temp_mid = 0.5 * (config.ambient_min_c + config.ambient_max_c)
    temp_amp = 0.5 * (config.ambient_max_c - config.ambient_min_c)
    ambient_wave = math.cos(2.0 * math.pi * (hour_of_day - config.ambient_peak_hour) / 24.0)
    ambient_temp = round(temp_mid + temp_amp * ambient_wave + rng.uniform(-0.4, 0.4), 1)

    hum_mid = 0.5 * (config.humidity_min_pct + config.humidity_max_pct)
    hum_amp = 0.5 * (config.humidity_max_pct - config.humidity_min_pct)
    humidity = round(
        _clamp(hum_mid - hum_amp * ambient_wave + rng.uniform(-1.5, 1.5), 20.0, 92.0),
        1,
    )

    wind_wave = 1.2 * math.sin(2.0 * math.pi * (hour_of_day - 9.0) / 24.0)
    wind_speed = round(
        _clamp(config.wind_base_ms + wind_wave + rng.uniform(-0.4, 0.4), config.wind_min_ms, config.wind_max_ms),
        1,
    )

    # Step 2: Coupled panel thermal and electrical calculations
    panel_temp = round(
        _clamp(
            ambient_temp + config.thermal_coeff_k * irradiance + profile.thermal_offset_c * solar_curve,
            config.panel_temp_min_c,
            config.panel_temp_max_c,
        ),
        1,
    )

    if irradiance <= 0.0:
        # Nighttime convention: zero irradiance, zero current, zero power, zero operating voltage
        voltage = 0.0
        current = 0.0
        power = 0.0
    else:
        temp_delta = panel_temp - config.stc_temp_c
        f_t_current = _clamp(1.0 + config.current_temp_coeff_per_c * temp_delta, 0.85, 1.15)
        f_t_voltage = _clamp(1.0 + config.voltage_temp_coeff_per_c * temp_delta, 0.70, 1.15)
        irrad_v_factor = 0.78 + 0.22 * math.sqrt(min(1.0, irradiance / 1000.0))

        current = round(
            max(0.0, config.ref_current_a * (irradiance / 1000.0) * f_t_current * profile.efficiency_factor),
            2,
        )
        voltage = round(
            max(0.0, config.ref_voltage_v * irrad_v_factor * f_t_voltage * (0.95 + 0.05 * profile.efficiency_factor)),
            2,
        )
        power = round(min(voltage * current, profile.rated_power_w), 2)

    return {
        "panel_id": panel_id,
        "timestamp": bucket_iso,
        "voltage_v": voltage,
        "current_a": current,
        "power_w": power,
        "irradiance_wm2": irradiance,
        "panel_temp_c": panel_temp,
        "ambient_temp_c": ambient_temp,
        "humidity_pct": humidity,
        "wind_speed_ms": wind_speed,
        "is_simulated": True,
    }


def generate_simulated_telemetry(
    panel_id: str,
    base_status: str = "healthy",
    hours: int = 24,
    rated_power_w: float = 400.0,
    end_time: Optional[datetime] = None,
    config: SimulationConfig = DEFAULT_SIM_CONFIG,
) -> List[Dict[str, Any]]:
    """Generate a reproducible hourly synthetic telemetry series ending at end_time."""
    end_bucket = normalize_hour_bucket(end_time)
    return [
        simulate_panel_reading(
            panel_id=panel_id,
            timestamp=end_bucket - timedelta(hours=offset),
            base_status=base_status,
            rated_power_w=rated_power_w,
            config=config,
        )
        for offset in range(hours - 1, -1, -1)
    ]


def build_recommendation(
    inception_class: str,
    incepvit_class: str,
    inception_conf: float,
    incepvit_conf: float,
) -> Dict[str, Any]:
    """Generate a suggested maintenance recommendation (never an automatic action)."""
    agree = inception_class == incepvit_class
    severity_rank = {"low": 0, "medium": 1, "high": 2, "critical": 3}

    inc_meta = CLASS_RECOMMENDATIONS.get(inception_class, CLASS_RECOMMENDATIONS["Clean"])
    vit_meta = CLASS_RECOMMENDATIONS.get(incepvit_class, CLASS_RECOMMENDATIONS["Clean"])

    if agree:
        chosen = vit_meta
        summary = f"Both models classified '{incepvit_class}'. Suggestion: {chosen['action']}"
    else:
        if severity_rank[vit_meta["priority"]] >= severity_rank[inc_meta["priority"]]:
            chosen = vit_meta
        else:
            chosen = inc_meta
        summary = (
            f"Models disagree (InceptionV3: '{inception_class}' at {inception_conf*100:.1f}%, "
            f"IncepViT: '{incepvit_class}' at {incepvit_conf*100:.1f}%). "
            f"Manual visual review recommended. Suggestion: {chosen['action']}"
        )

    return {
        "priority": chosen["priority"],
        "status": chosen["status"],
        "recommended_action": summary,
        "models_agree": agree,
    }


def analyze_predictive_intelligence(
    panel_id: str,
    telemetry: List[Dict[str, Any]],
    latest_inspection: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    """Separate threshold alerts, anomaly detection, trend, forecast, and risk assessment.

    Clearly labeled as synthetic/academic demonstration; NOT field-validated failure probabilities.
    """
    if not telemetry:
        return {
            "panel_id": panel_id,
            "is_simulated": True,
            "disclaimer": "Based on synthetic telemetry for academic demonstration only.",
            "threshold_alerts": [],
            "anomalies": [],
            "performance_trend": {"direction": "unknown", "change_pct": 0.0},
            "forecast_24h": [],
            "maintenance_risk": {"level": "low", "heuristic_index": 0, "rationale": "Insufficient data."},
        }

    latest = telemetry[-1]
    daytime = [t for t in telemetry if t["irradiance_wm2"] > 100]
    avg_power = sum(t["power_w"] for t in daytime) / len(daytime) if daytime else 0.0
    max_temp = max(t["panel_temp_c"] for t in telemetry)
    eff_ratios = [
        t["power_w"] / (t["irradiance_wm2"] * 0.42)
        for t in daytime
        if t["irradiance_wm2"] > 150
    ]
    avg_eff = (sum(eff_ratios) / len(eff_ratios)) if eff_ratios else 0.0

    threshold_alerts: List[Dict[str, str]] = []
    if max_temp > 58.0:
        threshold_alerts.append(
            {
                "rule": "HIGH_PANEL_TEMP",
                "severity": "warning",
                "message": f"Simulated peak panel temperature reached {max_temp:.1f}°C (threshold: 58°C).",
            }
        )
    if daytime and avg_eff < 0.72:
        threshold_alerts.append(
            {
                "rule": "LOW_OUTPUT_RATIO",
                "severity": "critical" if avg_eff < 0.58 else "warning",
                "message": f"Simulated output-to-irradiance ratio is {avg_eff*100:.1f}% (threshold: 72%).",
            }
        )

    anomalies: List[Dict[str, Any]] = []
    if len(eff_ratios) >= 4:
        mean_r = avg_eff
        var_r = sum((r - mean_r) ** 2 for r in eff_ratios) / len(eff_ratios)
        std_r = math.sqrt(var_r) or 0.01
        for point in daytime:
            if point["irradiance_wm2"] <= 150:
                continue
            r = point["power_w"] / (point["irradiance_wm2"] * 0.42)
            z = (r - mean_r) / std_r
            if abs(z) > 1.8:
                anomalies.append(
                    {
                        "timestamp": point["timestamp"],
                        "metric": "output_efficiency_ratio",
                        "value": round(r, 3),
                        "z_score": round(z, 2),
                        "note": "Simulated deviation vs. panel's 24h baseline.",
                    }
                )

    if len(daytime) >= 4:
        mid = len(daytime) // 2
        first_avg = sum(t["power_w"] / max(t["irradiance_wm2"], 1.0) for t in daytime[:mid]) / mid
        second_avg = sum(t["power_w"] / max(t["irradiance_wm2"], 1.0) for t in daytime[mid:]) / (
            len(daytime) - mid
        )
        pct_change = ((second_avg - first_avg) / first_avg) * 100.0 if first_avg else 0.0
    else:
        pct_change = 0.0

    direction = "declining" if pct_change < -4.0 else ("improving" if pct_change > 4.0 else "stable")

    forecast: List[Dict[str, Any]] = []
    baseline_peak = max((t["power_w"] for t in telemetry), default=280.0)
    for step in range(1, 7):
        factor = math.sin(math.pi * step / 7.0)
        forecast.append(
            {
                "horizon_label": f"+{step*2}h",
                "projected_power_w": round(baseline_peak * factor * max(0.45, min(1.0, avg_eff)), 1),
                "is_simulated": True,
            }
        )

    score = 10
    reasons: List[str] = []
    if avg_eff < 0.58:
        score += 45
        reasons.append("low simulated output ratio (<58%)")
    elif avg_eff < 0.78:
        score += 22
        reasons.append("moderate simulated output dip (<78%)")
    if max_temp > 58.0:
        score += 18
        reasons.append("elevated simulated panel temperature")
    if latest_inspection:
        pred_cls = latest_inspection.get("incep_vit", {}).get("predicted_class", "Clean")
        if pred_cls == "Electrical-Damage":
            score += 40
            reasons.append("AI inspection flagged Electrical-Damage")
        elif pred_cls == "Physical-Damage":
            score += 32
            reasons.append("AI inspection flagged Physical-Damage")
        elif pred_cls in {"Dusty", "Bird-drop", "Snow-Covered"}:
            score += 15
            reasons.append(f"AI inspection flagged {pred_cls}")

    score = min(100, score)
    level = "critical" if score >= 75 else ("high" if score >= 55 else ("medium" if score >= 30 else "low"))

    return {
        "panel_id": panel_id,
        "is_simulated": True,
        "disclaimer": (
            "Telemetry, anomaly scores, forecasts, and heuristic risk indices are synthetic "
            "demonstration outputs and do not represent real IoT sensor data or field-validated "
            "failure probabilities."
        ),
        "latest_reading": latest,
        "summary_metrics": {
            "avg_daytime_power_w": round(avg_power, 1),
            "peak_panel_temp_c": round(max_temp, 1),
            "avg_output_ratio_pct": round(avg_eff * 100.0, 1),
        },
        "threshold_alerts": threshold_alerts,
        "anomalies": anomalies,
        "performance_trend": {"direction": direction, "change_pct": round(pct_change, 2)},
        "forecast_24h": forecast,
        "maintenance_risk": {
            "level": level,
            "heuristic_index": score,
            "rationale": "; ".join(reasons) if reasons else "Operating within simulated baseline range.",
        },
    }

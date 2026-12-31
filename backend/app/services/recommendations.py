"""Transparent rule-based AI Fault Recommendation engine.

Translates actual InceptionV3 and IncepViT image-classification outputs into
prioritized inspection suggestions requiring human review.

IMPORTANT:
- Supports ONLY the 6 trained classification classes.
- Never fabricates confidence scores, electrical measurements, hotspots,
  cell degradation, or unverified micro-crack detections.
- Never averages or silently combines probabilities when models disagree.
"""

from __future__ import annotations

from typing import Any, Dict, List, Optional, Tuple


RECOMMENDATION_DISCLAIMER = (
    "AI fault recommendations are based on image classification results and are "
    "intended to support manual inspection. They do not independently confirm "
    "physical damage, measure electrical conditions or replace qualified field assessment."
)

VALID_ACTION_STATUSES: Tuple[str, ...] = ("Pending", "In Progress", "Resolved")

PRIORITY_RANK: Dict[str, int] = {
    "Critical": 3,
    "High": 2,
    "Medium": 1,
    "Informational": 0,
}

# Transparent class-to-recommendation rules. Priority comes from this mapping,
# NOT directly from model confidence.
CLASS_RECOMMENDATION_RULES: Dict[str, Dict[str, Any]] = {
    "Bird-drop": {
        "finding": "Potential Bird-Dropping Contamination",
        "priority": "Medium",
        "summary": (
            "Image classification flagged potential bird-dropping contamination "
            "on the panel surface. Verify visually during field review."
        ),
        "actions": [
            "Schedule Field Inspection",
            "Clean Panel Surface",
        ],
    },
    "Dusty": {
        "finding": "Possible Dust Accumulation",
        "priority": "Medium",
        "summary": (
            "Image classification flagged possible dust or surface soiling. "
            "Confirm surface condition before scheduling cleaning."
        ),
        "actions": [
            "Inspect Panel Surface",
            "Schedule Cleaning",
        ],
    },
    "Electrical-Damage": {
        "finding": "Possible Electrical Damage",
        "priority": "Critical",
        "summary": (
            "Image classification flagged possible electrical damage. "
            "This RGB classifier cannot measure electrical parameters; arrange "
            "a qualified field electrical inspection."
        ),
        "actions": [
            "Schedule Qualified Electrical Inspection",
            "Review Electrical Connections",
        ],
    },
    "Physical-Damage": {
        "finding": "Potential Physical Damage",
        "priority": "High",
        "summary": (
            "Image classification flagged potential physical damage. "
            "Visual classification does not confirm damage extent or structural integrity."
        ),
        "actions": [
            "Schedule Field Inspection",
            "Review Panel Condition",
            "Assess Panel Integrity",
        ],
    },
    "Snow-Covered": {
        "finding": "Snow Coverage Detected",
        "priority": "Medium",
        "summary": (
            "Image classification flagged possible snow coverage on the panel. "
            "Verify site conditions before arranging safe removal."
        ),
        "actions": [
            "Inspect Panel Coverage",
            "Schedule Safe Snow Removal if appropriate",
        ],
    },
    "Clean": {
        "finding": "No Visible Fault Detected by the Classifier",
        "priority": "Informational",
        "summary": (
            "No visible fault class was selected by this model. Continue routine "
            "inspection practices since RGB classification cannot detect hidden faults."
        ),
        "actions": [
            "Continue Routine Inspection",
        ],
    },
}


def extract_class_probability(prediction: Dict[str, Any]) -> Tuple[str, float, float]:
    """Extract predicted class and its actual class probability from a model prediction.

    Returns:
        (predicted_class, probability_0_to_1, probability_percent)
    """
    predicted_class = str(prediction.get("predicted_class", "")).strip()
    if predicted_class not in CLASS_RECOMMENDATION_RULES:
        raise ValueError(
            f"Unsupported classification class '{predicted_class}'. "
            f"Supported classes: {list(CLASS_RECOMMENDATION_RULES.keys())}"
        )

    probs = prediction.get("probabilities") or {}
    if predicted_class in probs:
        raw_prob = float(probs[predicted_class])
    elif "confidence" in prediction:
        raw_prob = float(prediction["confidence"])
    else:
        raise ValueError(
            f"Missing probability for predicted class '{predicted_class}'."
        )

    prob = max(0.0, min(1.0, raw_prob))
    return predicted_class, round(prob, 6), round(prob * 100.0, 2)


def build_recommendation_for_model(prediction: Dict[str, Any]) -> Dict[str, Any]:
    """Map one model's actual prediction to a structured recommendation draft."""
    model_name = str(prediction.get("model_name", "")).strip() or "UnknownModel"
    predicted_class, confidence, confidence_percent = extract_class_probability(prediction)
    rule = CLASS_RECOMMENDATION_RULES[predicted_class]
    priority = str(rule["priority"])
    review_status = "Routine" if priority == "Informational" else "Needs review"

    return {
        "model_name": model_name,
        "predicted_class": predicted_class,
        "confidence": confidence,
        "confidence_percent": confidence_percent,
        "fault_finding": str(rule["finding"]),
        "summary": str(rule["summary"]),
        "priority": priority,
        "review_status": review_status,
        "actions": list(rule["actions"]),
    }


def build_disagreement_warning(
    inception_class: str,
    incepvit_class: str,
    inception_conf_pct: float,
    incepvit_conf_pct: float,
) -> Optional[str]:
    """Return a clear warning when the two models disagree (never merge probabilities)."""
    if inception_class == incepvit_class:
        return None
    return (
        f"Model disagreement detected: InceptionV3 predicted '{inception_class}' "
        f"({inception_conf_pct:.1f}%) while IncepViT predicted '{incepvit_class}' "
        f"({incepvit_conf_pct:.1f}%). Probabilities are kept separate; manual review "
        f"is required to verify the actual panel condition."
    )


def compute_review_status(priority: str, action_statuses: List[str]) -> str:
    """Derive a recommendation's review state from its action statuses."""
    if not action_statuses:
        return "Routine" if priority == "Informational" else "Needs review"
    if all(s == "Resolved" for s in action_statuses):
        return "Resolved"
    if any(s in {"In Progress", "Resolved"} for s in action_statuses):
        return "In Progress"
    return "Routine" if priority == "Informational" else "Needs review"


def build_recommendations_from_predictions(
    inception_pred: Dict[str, Any],
    incepvit_pred: Dict[str, Any],
) -> Tuple[List[Dict[str, Any]], bool, Optional[str]]:
    """Build independent recommendations for both models plus agreement metadata."""
    inc_rec = build_recommendation_for_model(inception_pred)
    vit_rec = build_recommendation_for_model(incepvit_pred)
    agree = inc_rec["predicted_class"] == vit_rec["predicted_class"]
    warning = build_disagreement_warning(
        inc_rec["predicted_class"],
        vit_rec["predicted_class"],
        inc_rec["confidence_percent"],
        vit_rec["confidence_percent"],
    )

    # Order highest priority first, then IncepViT (higher checkpoint Val F1) on ties.
    recs = sorted(
        [inc_rec, vit_rec],
        key=lambda r: (PRIORITY_RANK.get(r["priority"], 0), 1 if r["model_name"] == "IncepViT" else 0),
        reverse=True,
    )
    return recs, agree, warning

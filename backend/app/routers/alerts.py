from datetime import datetime, timezone
from typing import List

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from ..core.auth import verify_basic
from ..core.database import get_db
from ..models.user import User
from ..schemas.alerts import AlertFeedItem, AlertFeedResponse, AlertRuleIn, AlertRuleOut
from ..services import analytics as analytics_service
from ..services.forecast import generate_forecast

router = APIRouter()


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _append(feed: List[AlertFeedItem], title: str, detail: str, severity: str = "info") -> None:
    feed.append(AlertFeedItem(title=title, detail=detail, severity=severity, created_at=_now_iso()))


@router.get("/feed", response_model=AlertFeedResponse)
def get_alert_feed(
    db: Session = Depends(get_db),
    current_user: User = Depends(verify_basic),
) -> AlertFeedResponse:
    feed: List[AlertFeedItem] = []
    data = analytics_service.category_breakdown(db, user_id=current_user.id)
    summary = data.get("summary") or {}

    for alert in data.get("alerts", []):
        _append(feed, title=alert.get("title", "Аналитика"), detail=alert.get("detail", ""), severity=alert.get("severity", "info"))

    buffer_months = summary.get("buffer_months")
    if buffer_months is not None and buffer_months < 1:
        _append(feed, "Подушка < 1 месяца", f"Хватит примерно на {buffer_months:.1f} мес.", "high")
    elif buffer_months is not None and buffer_months < 3:
        _append(feed, "Подушка < 3 месяцев", f"Запас {buffer_months:.1f} мес, увеличьте резерв.", "medium")

    needs_review = summary.get("needs_review") or 0
    if needs_review:
        _append(feed, "Есть транзакции без подтверждения", f"{needs_review} операций в разделе ревью.", "medium")

    horizon = 30
    _, forecast_points = generate_forecast("moving_average", db, horizon=horizon, user_id=current_user.id)
    if forecast_points:
        first = forecast_points[0].balance or 0.0
        last = forecast_points[-1].balance or 0.0
        delta = last - first
        if delta < -1000:
            _append(
                feed,
                "Прогноз уходит в минус",
                f"Падение {abs(int(delta)):,} ₽ за {horizon} д.".replace(",", " "),
                "medium",
            )

    if not feed:
        _append(feed, "Всё спокойно", "Отклонений не обнаружено", "info")

    return AlertFeedResponse(items=feed)


@router.get("/rules", response_model=List[AlertRuleOut])
def list_rules(
    db: Session = Depends(get_db),
    current_user: User = Depends(verify_basic),
) -> List[AlertRuleOut]:
    summary = analytics_service.category_breakdown(db, user_id=current_user.id).get("summary") or {}
    buffer = summary.get("buffer_months")
    needs_review = summary.get("needs_review", 0)
    rules = [
        AlertRuleOut(
            id=1,
            name="Минимальная подушка",
            rule_type="buffer_low",
            params={"threshold_months": 3, "current": buffer},
            is_active=True,
        ),
        AlertRuleOut(
            id=2,
            name="Ревью транзакций",
            rule_type="needs_review",
            params={"pending": needs_review},
            is_active=True,
        ),
    ]
    return rules


@router.post("/rules", response_model=AlertRuleOut)
def create_rule(rule: AlertRuleIn) -> AlertRuleOut:
    return AlertRuleOut(id=2, **rule.dict())

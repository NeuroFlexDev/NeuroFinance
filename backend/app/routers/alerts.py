from typing import List

from fastapi import APIRouter

from ..schemas.alerts import AlertFeedItem, AlertFeedResponse, AlertRuleIn, AlertRuleOut

router = APIRouter()


@router.get("/feed", response_model=AlertFeedResponse)
def get_alert_feed() -> AlertFeedResponse:
    return AlertFeedResponse(
        items=[
            AlertFeedItem(
                title="Cushion low",
                severity="high",
                detail="Projected balance below 3-month cushion in 14 days",
                created_at="2024-01-02T00:00:00Z",
            )
        ]
    )


@router.get("/rules", response_model=List[AlertRuleOut])
def list_rules() -> List[AlertRuleOut]:
    return [
        AlertRuleOut(id=1, name="Groceries limit", rule_type="limit", params={"category": "groceries", "limit": 20000}, is_active=True)
    ]


@router.post("/rules", response_model=AlertRuleOut)
def create_rule(rule: AlertRuleIn) -> AlertRuleOut:
    return AlertRuleOut(id=2, **rule.dict())

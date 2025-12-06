from typing import Any, Dict, List
from pydantic import BaseModel


class AlertRuleIn(BaseModel):
    name: str
    rule_type: str
    params: Dict[str, Any]
    is_active: bool = True


class AlertRuleOut(AlertRuleIn):
    id: int

    class Config:
        orm_mode = True


class AlertFeedItem(BaseModel):
    title: str
    severity: str
    detail: str
    created_at: str


class AlertFeedResponse(BaseModel):
    items: List[AlertFeedItem]

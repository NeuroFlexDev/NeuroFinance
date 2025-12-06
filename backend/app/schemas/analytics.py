from typing import Dict, List, Optional
from pydantic import BaseModel


class CategoryBreakdown(BaseModel):
    category: str
    amount: float


class Summary(BaseModel):
    total_transactions: int
    total_amount: float
    buffer_months: Optional[float] = None
    avg_monthly_spend: Optional[float] = None
    needs_review: int
    manual_edits: int
    last_date: Optional[str]


class Alert(BaseModel):
    title: str
    detail: str
    severity: str


class AnalyticsResponse(BaseModel):
    by_category: List[CategoryBreakdown]
    total_withdrawals: float
    total_deposits: float
    time_series: Dict[str, float]
    summary: Optional[Summary] = None
    alerts: Optional[List[Alert]] = None

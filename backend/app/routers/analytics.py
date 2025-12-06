from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from ..core.database import get_db
from ..schemas.analytics import AnalyticsResponse, CategoryBreakdown
from ..services import analytics

router = APIRouter()


@router.get("/categories", response_model=AnalyticsResponse)
def categories_breakdown(db: Session = Depends(get_db)) -> AnalyticsResponse:
    data = analytics.category_breakdown(db)
    return AnalyticsResponse(
        by_category=[CategoryBreakdown(**c) for c in data["by_category"]],
        total_withdrawals=data["total_withdrawals"],
        total_deposits=data["total_deposits"],
        time_series=data["time_series"],
        summary=data.get("summary"),
        alerts=data.get("alerts", []),
    )

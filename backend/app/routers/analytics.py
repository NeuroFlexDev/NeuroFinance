from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from ..core.auth import verify_basic
from ..core.database import get_db
from ..models.user import User
from ..schemas.analytics import AnalyticsResponse, CategoryBreakdown
from ..services import analytics

router = APIRouter()


@router.get("/categories", response_model=AnalyticsResponse)
def categories_breakdown(
    db: Session = Depends(get_db),
    current_user: User = Depends(verify_basic),
) -> AnalyticsResponse:
    data = analytics.category_breakdown(db, user_id=current_user.id)
    return AnalyticsResponse(
        by_category=[CategoryBreakdown(**c) for c in data["by_category"]],
        total_withdrawals=data["total_withdrawals"],
        total_deposits=data["total_deposits"],
        time_series=data["time_series"],
        summary=data.get("summary"),
        alerts=data.get("alerts", []),
    )

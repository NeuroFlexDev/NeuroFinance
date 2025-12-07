from datetime import date
from typing import List, Optional

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from ..core.auth import verify_basic
from ..core.database import get_db
from ..models.user import User
from ..schemas.forecast import ForecastBundle, ForecastPoint, ForecastResponse
from ..services.forecast import generate_forecast

router = APIRouter()


@router.get("/forecast", response_model=ForecastResponse)
def forecast(
    horizon: int = Query(30, ge=1, le=90),
    models: List[str] = Query(default=["moving_average"]),
    start_date: Optional[date] = Query(default=None, description="Дата начала прогноза"),
    db: Session = Depends(get_db),
    current_user: User = Depends(verify_basic),
) -> ForecastResponse:
    bundles: List[ForecastBundle] = []
    for m in models:
        history, forecast_points = generate_forecast(m, db, horizon, start_at=start_date, user_id=current_user.id)
        bundles.append(
            ForecastBundle(
                model=m,
                history=history,
                forecast=forecast_points,
                points=forecast_points,
            )
        )
    # Backward compatibility: take the first bundle as top-level
    primary = bundles[0] if bundles else ForecastBundle(model="moving_average", history=[], forecast=[], points=[])
    return ForecastResponse(
        horizon=horizon,
        history=primary.history,
        forecast=primary.forecast,
        points=primary.points,
        models=bundles,
    )

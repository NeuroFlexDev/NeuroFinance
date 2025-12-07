from datetime import date
import csv
import io
from typing import List, Optional

from fastapi import APIRouter, Depends, Query
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session

from ..core.auth import verify_basic
from ..core.database import get_db
from ..models.user import User
from ..schemas.forecast import ForecastBundle, ForecastPoint, ForecastResponse
from ..services.forecast import detect_markers, generate_forecast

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
    markers = detect_markers(db, current_user.id)
    return ForecastResponse(
        horizon=horizon,
        history=primary.history,
        forecast=primary.forecast,
        points=primary.points,
        models=bundles,
        markers=markers,
    )


@router.get("/forecast/export")
def forecast_export(
    horizon: int = Query(30, ge=1, le=90),
    models: List[str] = Query(default=["moving_average"]),
    start_date: Optional[date] = Query(default=None, description="Дата начала прогноза"),
    db: Session = Depends(get_db),
    current_user: User = Depends(verify_basic),
):
    buffer = io.StringIO()
    writer = csv.writer(buffer)
    writer.writerow(["model", "type", "date", "balance", "lower", "upper"])
    for m in models:
        history, forecast_points = generate_forecast(m, db, horizon, start_at=start_date, user_id=current_user.id)
        for point in history:
            writer.writerow([m, "history", point.date, point.balance, point.lower or "", point.upper or ""])
        for point in forecast_points:
            writer.writerow([m, "forecast", point.date, point.balance, point.lower or "", point.upper or ""])

    csv_bytes = io.BytesIO(buffer.getvalue().encode("utf-8"))
    csv_bytes.seek(0)
    filename = f"forecast_{models[0] if models else 'moving_average'}.csv"
    return StreamingResponse(
        csv_bytes,
        media_type="text/csv",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )

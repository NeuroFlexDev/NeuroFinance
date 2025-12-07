from typing import List, Optional
from pydantic import BaseModel


class ForecastPoint(BaseModel):
    date: str
    balance: float
    lower: Optional[float] = None
    upper: Optional[float] = None


class ForecastBundle(BaseModel):
    model: str
    history: List[ForecastPoint]
    forecast: List[ForecastPoint]
    points: List[ForecastPoint]


class ForecastMarker(BaseModel):
    date: str
    label: str
    kind: str
    amount: Optional[float] = None


class ForecastResponse(BaseModel):
    horizon: int
    history: List[ForecastPoint]
    forecast: List[ForecastPoint]
    # совместимость со старым полем
    points: List[ForecastPoint]
    models: List[ForecastBundle] = []
    markers: List[ForecastMarker] = []

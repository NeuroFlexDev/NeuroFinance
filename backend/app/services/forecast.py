from datetime import date, timedelta
from typing import Dict, List, Optional, Tuple

import numpy as np
from sqlalchemy.orm import Session

from ..models.transaction import Transaction
from ..schemas.forecast import ForecastPoint

try:
    # statsmodels нужен для ARIMA/SARIMA; если нет, отработаем fallback.
    from statsmodels.tsa.arima.model import ARIMA
    from statsmodels.tsa.statespace.sarimax import SARIMAX

    HAS_STATSMODELS = True
except Exception:  # noqa: BLE001
    HAS_STATSMODELS = False


def _collect_daily(db: Session, user_id: int) -> Tuple[List[Transaction], Dict[str, float], Dict[str, float]]:
    rows: List[Transaction] = (
        db.query(Transaction)
        .filter(Transaction.user_id == user_id)
        .order_by(Transaction.date.asc())
        .all()
    )
    daily_net: Dict[str, float] = {}
    history_by_day: Dict[str, float] = {}

    for tx in rows:
        if not tx.date:
            continue
        key = tx.date.isoformat()
        net = (tx.deposit or 0) - (tx.withdrawal or 0)
        daily_net[key] = daily_net.get(key, 0.0) + net
        if tx.balance is not None:
            history_by_day[key] = float(tx.balance)
    return rows, daily_net, history_by_day


def moving_average_forecast(
    db: Session,
    horizon: int = 30,
    start_at: Optional[date] = None,
    user_id: Optional[int] = None,
) -> Tuple[List[ForecastPoint], List[ForecastPoint]]:
    """
    Простая, но устойчиво работающая модель:
    - агрегируем дневные нетто-изменения
    - прогнозируем средним за последние 14 дней, доверительный интервал по std
    - наращиваем от последнего баланса.
    """
    if user_id is None:
        return [], []
    rows, daily, history_by_day = _collect_daily(db, user_id)
    if not rows or not daily:
        return [], []

    history: List[ForecastPoint] = []
    for d, bal in sorted(history_by_day.items(), key=lambda x: x[0]):
        history.append(ForecastPoint(date=d, balance=bal, lower=None, upper=None))
    history = history[-60:]

    sorted_days = sorted(daily.items(), key=lambda x: x[0])
    net_values = [v for _, v in sorted_days]
    window = net_values[-14:] if len(net_values) >= 14 else net_values
    mu = float(np.mean(window))
    sigma = float(np.std(window)) if len(window) > 1 else 0.0

    anchor_date = start_at or rows[-1].date
    # найдём последний известный баланс не позже anchor_date
    last_known_bal = None
    for d, bal in sorted(history_by_day.items(), key=lambda x: x[0]):
        if anchor_date and d > anchor_date.isoformat():
            break
        last_known_bal = bal
    last_balance = last_known_bal if last_known_bal is not None else (rows[-1].balance or 0.0)
    last_date = anchor_date or rows[-1].date

    forecast_points: List[ForecastPoint] = []
    for i in range(1, horizon + 1):
        forecast_net = mu
        last_balance += forecast_net
        target_date = last_date + timedelta(days=i) if last_date else None
        lower = last_balance - 1.5 * sigma
        upper = last_balance + 1.5 * sigma
        forecast_points.append(
            ForecastPoint(
                date=target_date.isoformat() if target_date else f"+{i}d",
                balance=last_balance,
                lower=lower,
                upper=upper,
            )
        )
    return history, forecast_points


def _accumulate_balance(
    last_date,
    last_balance: float,
    mean: np.ndarray,
    conf_int: np.ndarray | None,
) -> List[ForecastPoint]:
    """
    Превращает прогноз по нетто (mean, conf_int) в кумулятивный прогноз баланса.
    """
    points: List[ForecastPoint] = []
    lb = last_balance
    for i, m in enumerate(mean, start=1):
        lb += float(m)
        target_date = last_date + timedelta(days=i) if last_date else None
        lower_val = None
        upper_val = None
        if conf_int is not None:
            lower_val = lb + float(conf_int[i - 1, 0]) - float(m)
            upper_val = lb + float(conf_int[i - 1, 1]) - float(m)
        points.append(
            ForecastPoint(
                date=target_date.isoformat() if target_date else f"+{i}d",
                balance=lb,
                lower=lower_val,
                upper=upper_val,
            )
        )
    return points


def arima_forecast(
    db: Session,
    horizon: int = 30,
    order=(1, 0, 1),
    start_at: Optional[date] = None,
    user_id: Optional[int] = None,
) -> Tuple[List[ForecastPoint], List[ForecastPoint]]:
    if not HAS_STATSMODELS:
        return moving_average_forecast(db, horizon, start_at=start_at, user_id=user_id)
    if user_id is None:
        return [], []
    rows, daily, history_by_day = _collect_daily(db, user_id)
    if not rows or not daily:
        return [], []

    history: List[ForecastPoint] = []
    for d, bal in sorted(history_by_day.items(), key=lambda x: x[0]):
        history.append(ForecastPoint(date=d, balance=bal, lower=None, upper=None))
    history = history[-60:]

    sorted_days = sorted(daily.items(), key=lambda x: x[0])
    net_values = np.array([v for _, v in sorted_days], dtype=float)

    anchor_date = start_at or rows[-1].date
    last_known_bal = None
    for d, bal in sorted(history_by_day.items(), key=lambda x: x[0]):
        if anchor_date and d > anchor_date.isoformat():
            break
        last_known_bal = bal
    last_balance = last_known_bal if last_known_bal is not None else (rows[-1].balance or 0.0)
    last_date = anchor_date or rows[-1].date

    try:
        model = ARIMA(net_values, order=order)
        res = model.fit()
        fc = res.get_forecast(steps=horizon)
        mean = fc.predicted_mean
        conf = fc.conf_int(alpha=0.1)  # 90% ДИ
        forecast_points = _accumulate_balance(last_date, last_balance, mean, conf)
    except Exception:
        # fallback если ARIMA не сошлась
        return moving_average_forecast(db, horizon, start_at=start_at, user_id=user_id)

    return history, forecast_points


def sarima_forecast(
    db: Session,
    horizon: int = 30,
    order=(1, 0, 1),
    seasonal_order=(0, 1, 1, 7),
    start_at: Optional[date] = None,
    user_id: Optional[int] = None,
) -> Tuple[List[ForecastPoint], List[ForecastPoint]]:
    if not HAS_STATSMODELS:
        return moving_average_forecast(db, horizon, start_at=start_at, user_id=user_id)
    if user_id is None:
        return [], []
    rows, daily, history_by_day = _collect_daily(db, user_id)
    if not rows or not daily:
        return [], []

    history: List[ForecastPoint] = []
    for d, bal in sorted(history_by_day.items(), key=lambda x: x[0]):
        history.append(ForecastPoint(date=d, balance=bal, lower=None, upper=None))
    history = history[-60:]

    sorted_days = sorted(daily.items(), key=lambda x: x[0])
    net_values = np.array([v for _, v in sorted_days], dtype=float)

    anchor_date = start_at or rows[-1].date
    last_known_bal = None
    for d, bal in sorted(history_by_day.items(), key=lambda x: x[0]):
        if anchor_date and d > anchor_date.isoformat():
            break
        last_known_bal = bal
    last_balance = last_known_bal if last_known_bal is not None else (rows[-1].balance or 0.0)
    last_date = anchor_date or rows[-1].date

    try:
        model = SARIMAX(net_values, order=order, seasonal_order=seasonal_order, enforce_stationarity=False)
        res = model.fit(disp=False)
        fc = res.get_forecast(steps=horizon)
        mean = fc.predicted_mean
        conf = fc.conf_int(alpha=0.1)
        forecast_points = _accumulate_balance(last_date, last_balance, mean, conf)
    except Exception:
        return moving_average_forecast(db, horizon, start_at=start_at, user_id=user_id)

    return history, forecast_points


def generate_forecast(
    model: str,
    db: Session,
    horizon: int = 30,
    start_at: Optional[date] = None,
    user_id: Optional[int] = None,
) -> Tuple[List[ForecastPoint], List[ForecastPoint]]:
    """
    Dispatcher for forecast models:
    - moving_average (baseline)
    - arima
    - sarima
    """
    model_key = (model or "").lower()
    if model_key in ["moving_average", "ma", "baseline"]:
        return moving_average_forecast(db, horizon, start_at=start_at, user_id=user_id)
    if model_key in ["arima"]:
        return arima_forecast(db, horizon, start_at=start_at, user_id=user_id)
    if model_key in ["sarima", "seasonal_arima", "sarimax"]:
        return sarima_forecast(db, horizon, start_at=start_at, user_id=user_id)
    if model_key in ["sarima_monthly", "sarima_month", "sarimax_monthly"]:
        # сезонность ~30 дней для месячных паттернов
        return sarima_forecast(db, horizon, start_at=start_at, seasonal_order=(0, 1, 1, 30), user_id=user_id)
    # Fallback to moving average if unknown model requested
    return moving_average_forecast(db, horizon, start_at=start_at, user_id=user_id)

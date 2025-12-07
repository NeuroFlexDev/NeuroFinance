from collections import defaultdict
from typing import Dict, List, Optional

from sqlalchemy.orm import Session

from ..models.transaction import Transaction


def category_breakdown(db: Session, *, user_id: int) -> Dict:
    totals = defaultdict(float)
    total_withdrawals = 0.0
    total_deposits = 0.0
    needs_review = 0
    manual_edits = 0

    rows: List[Transaction] = db.query(Transaction).filter(Transaction.user_id == user_id).all()
    balance_by_date = defaultdict(list)
    net_by_date = defaultdict(float)
    last_date: Optional[str] = None
    for tx in rows:
        amount = (tx.deposit or 0) - (tx.withdrawal or 0)
        if tx.category:
            totals[tx.category] += amount
        if tx.withdrawal:
            total_withdrawals += tx.withdrawal
        if tx.deposit:
            total_deposits += tx.deposit
        if tx.needs_review:
            needs_review += 1
        if tx.category and tx.predicted_category and tx.category != tx.predicted_category:
            manual_edits += 1
        if tx.date:
            last_date = max(last_date or "", tx.date.isoformat())
            balance_by_date[tx.date.isoformat()].append(tx.balance or 0)
            net_by_date[tx.date.isoformat()] += amount

    by_category = [{"category": cat, "amount": amt} for cat, amt in totals.items()]
    time_series = {
        d: (sum(vals) / max(1, len(vals))) for d, vals in balance_by_date.items()
    }
    # отрицательные нетто по дням
    negative_net_per_day = [abs(v) for v in net_by_date.values() if v < 0]
    avg_daily_expense = (sum(negative_net_per_day) / len(negative_net_per_day)) if negative_net_per_day else 0
    avg_monthly_spend = avg_daily_expense * 30 if avg_daily_expense else 0
    latest_balance = sorted(time_series.items())[-1][1] if time_series else 0
    buffer_months = (latest_balance / avg_monthly_spend) if avg_monthly_spend > 0 else None
    total_amount = total_deposits - total_withdrawals

    # simple alerts
    alerts = []
    if buffer_months is not None and buffer_months < 1:
        alerts.append({"title": "Подушка < 1 месяца", "detail": f"{buffer_months:.1f} мес", "severity": "high"})
    elif buffer_months is not None and buffer_months < 3:
        alerts.append({"title": "Подушка < 3 месяцев", "detail": f"{buffer_months:.1f} мес", "severity": "medium"})
    if needs_review > 0:
        alerts.append({"title": "Нужны проверки", "detail": f"{needs_review} транзакций", "severity": "medium"})
    if by_category:
        top = max(by_category, key=lambda x: abs(x["amount"]))
        share = abs(top["amount"]) / max(1, total_withdrawals or abs(total_amount))
        if share > 0.4:
            alerts.append({"title": "Перекос категорий", "detail": f"{top['category']} {share*100:.0f}% расходов", "severity": "medium"})

    return {
        "by_category": by_category,
        "total_withdrawals": total_withdrawals,
        "total_deposits": total_deposits,
        "time_series": time_series,
        "summary": {
            "total_transactions": len(rows),
            "total_amount": total_amount,
            "buffer_months": buffer_months,
            "avg_monthly_spend": avg_monthly_spend,
            "needs_review": needs_review,
            "manual_edits": manual_edits,
            "last_date": last_date,
        },
        "alerts": alerts,
    }

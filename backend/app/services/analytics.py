from collections import defaultdict
from typing import Dict, List, Optional

from sqlalchemy.orm import Session

from ..models.transaction import Transaction


def category_breakdown(db: Session) -> Dict:
    totals = defaultdict(float)
    total_withdrawals = 0.0
    total_deposits = 0.0
    needs_review = 0
    manual_edits = 0

    rows: List[Transaction] = db.query(Transaction).all()
    balance_by_date = defaultdict(list)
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

    by_category = [{"category": cat, "amount": amt} for cat, amt in totals.items()]
    time_series = {
        d: (sum(vals) / max(1, len(vals))) for d, vals in balance_by_date.items()
    }
    latest_balance = sorted(time_series.items())[-1][1] if time_series else 0
    avg_daily_withdrawal = (total_withdrawals / max(1, len(time_series))) if time_series else 0
    buffer_months = (
        latest_balance / (avg_daily_withdrawal * 30) if avg_daily_withdrawal > 0 else 0
    )
    total_amount = total_deposits - total_withdrawals

    # simple alerts
    alerts = []
    if buffer_months < 2:
        alerts.append({"title": "Подушка низкая", "detail": f"{buffer_months:.1f} мес", "severity": "high"})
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
            "needs_review": needs_review,
            "manual_edits": manual_edits,
            "last_date": last_date,
        },
        "alerts": alerts,
    }

import csv
from datetime import date, datetime
from io import StringIO
from typing import List, Tuple

from sqlalchemy.orm import Session

from ..models.transaction import Transaction


def parse_date(value: str) -> date:
    value = (value or "").strip()
    formats = ["%Y-%m-%d", "%d/%m/%Y", "%m/%d/%Y", "%d/%m/%y", "%m/%d/%y"]
    for fmt in formats:
        try:
            return datetime.strptime(value, fmt).date()
        except ValueError:
            continue
    raise ValueError(f"Invalid date: {value}")


def parse_float(value: str) -> float | None:
    if value is None or value == "":
        return None
    try:
        return float(value)
    except Exception:
        return None


def ingest_csv(content: bytes, db: Session, *, user_id: int) -> Tuple[int, List[int]]:
    """
    Parse CSV content and insert transactions. Returns count and inserted ids.
    """
    decoded = content.decode("utf-8")
    reader = csv.DictReader(StringIO(decoded))
    # Support English and Russian headers
    headers = {h.strip(): h for h in (reader.fieldnames or [])}
    date_key = headers.get("Date") or headers.get("Дата") or headers.get("Date.1")
    ref_key = headers.get("RefNo") or headers.get("Ref") or headers.get("RefNo/ID")
    withdrawal_key = headers.get("Withdrawal") or headers.get("Вывод средств")
    deposit_key = headers.get("Deposit") or headers.get("Депозит")
    balance_key = headers.get("Balance") or headers.get("Баланс")
    descr_key = headers.get("Description") or headers.get("Описание") or headers.get("Merchant")

    required_fields = {date_key, ref_key}
    if None in required_fields or not all(required_fields):
        raise ValueError("Missing required columns: Date/Дата and RefNo")

    inserted_ids: List[int] = []
    for row in reader:
        try:
            tx = Transaction(
                date=parse_date(row.get(date_key, "")),
                category=row.get("Category") or row.get("Категория") or None,
                ref_no=row.get(ref_key) or None,
                withdrawal=parse_float(row.get(withdrawal_key)) if withdrawal_key else None,
                deposit=parse_float(row.get(deposit_key)) if deposit_key else None,
                balance=parse_float(row.get(balance_key)) if balance_key else None,
                description=row.get(descr_key) if descr_key else None,
                user_id=user_id,
            )
            db.add(tx)
            db.flush()
            inserted_ids.append(tx.id)
        except Exception:
            db.rollback()
            continue
    db.commit()
    return len(inserted_ids), inserted_ids

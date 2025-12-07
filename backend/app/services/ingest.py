import csv
from datetime import date, datetime
from io import StringIO
from typing import List, Tuple

from sqlalchemy.orm import Session

from ..models.transaction import Transaction


def parse_date(value: str) -> date:
    value = (value or "").strip()
    value = value.replace(".", "/")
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
    decoded = content.decode("utf-8-sig")
    sample = decoded[:4096]
    try:
        dialect = csv.Sniffer().sniff(sample, delimiters=",;")
    except csv.Error:
        dialect = None
    reader = csv.DictReader(StringIO(decoded), dialect=dialect) if dialect else csv.DictReader(StringIO(decoded))
    # Support English/Russian headers in any case
    raw_headers = reader.fieldnames or []
    normalized = {h.strip().lower(): h for h in raw_headers if h}

    def pick_header(*candidates: str) -> str | None:
        for cand in candidates:
            if not cand:
                continue
            target = normalized.get(cand.lower())
            if target:
                return target
        return None

    date_key = pick_header("Date", "Дата", "Date.1")
    ref_key = pick_header("RefNo", "Ref", "RefNo/ID")
    withdrawal_key = pick_header("Withdrawal", "Вывод средств")
    deposit_key = pick_header("Deposit", "Депозит")
    balance_key = pick_header("Balance", "Баланс")
    descr_key = pick_header("Description", "Описание", "Merchant")
    category_key = pick_header("Category", "Категория")

    required_fields = {date_key, ref_key}
    if None in required_fields or not all(required_fields):
        raise ValueError("Missing required columns: Date/Дата and RefNo")

    inserted_ids: List[int] = []
    for row in reader:
        if not any((row or {}).values()):
            continue
        try:
            tx = Transaction(
                date=parse_date(row.get(date_key, "")),
                category=row.get(category_key) if category_key else None,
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

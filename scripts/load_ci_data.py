"""
Utility script to load ci_data.csv into the configured DATABASE_URL using the existing SQLAlchemy models.
Usage:
  PYENV_VERSION=3.11.9 PYTHONPATH=. DATABASE_URL=sqlite:////absolute/path/to/artifacts/local.db python scripts/load_ci_data.py
If DATABASE_URL is not set, the backend default will be used.
"""
import csv
import os
import sys
from datetime import datetime
from pathlib import Path
from typing import List, Tuple

# Ensure repo root on sys.path
ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from backend.app.core.auth import hash_password
from backend.app.core.database import Base, SessionLocal, engine
from backend.app.models.transaction import Transaction
from backend.app.models.user import User

DATA_PATH = Path(__file__).resolve().parent.parent / "ci_data.csv"
SEED_USERNAME = os.getenv("SEED_USERNAME") or os.getenv("APP_USER", "admin")
SEED_PASSWORD = os.getenv("SEED_PASSWORD") or os.getenv("APP_PASSWORD", "admin")


def parse_date(val: str):
    val = val.strip()
    # Try multiple formats, incl. short years
    formats = ["%m/%d/%Y", "%d/%m/%Y", "%d/%m/%y", "%m/%d/%y"]
    for fmt in formats:
        try:
            return datetime.strptime(val, fmt).date()
        except ValueError:
            continue
    raise ValueError(f"bad_date:{val}")


def parse_float(val: str | None):
    if val is None:
        return None
    val = val.strip()
    if val == "":
        return None
    try:
        return float(val)
    except ValueError:
        return None


def parse_row(row: dict, user_id: int) -> Tuple[Transaction | None, str | None]:
    date_val = row.get("Date") or row.get("Date.1")
    if not date_val:
        return None, "missing_date"
    try:
        tx = Transaction(
            date=parse_date(date_val),
            category=row.get("Category") or None,
            ref_no=row.get("RefNo") or None,
            withdrawal=parse_float(row.get("Withdrawal")),
            deposit=parse_float(row.get("Deposit")),
            balance=parse_float(row.get("Balance")),
            user_id=user_id,
        )
        return tx, None
    except Exception as e:
        return None, str(e)


def load():
    Base.metadata.create_all(bind=engine)
    session = SessionLocal()
    owner = session.query(User).filter(User.username == SEED_USERNAME).first()
    if not owner:
        owner = User(username=SEED_USERNAME, password_hash=hash_password(SEED_PASSWORD))
        session.add(owner)
        session.commit()
        session.refresh(owner)
    inserted = 0
    failed = 0
    errors: List[Tuple[int, str]] = []
    with DATA_PATH.open("r", encoding="utf-8-sig") as f:
        reader = csv.DictReader(f)
        for idx, row in enumerate(reader, start=1):
            if not any(row.values()):
                continue
            tx, err = parse_row(row, owner.id)
            if tx:
                try:
                    session.add(tx)
                    session.commit()
                    inserted += 1
                except Exception as e:
                    session.rollback()
                    failed += 1
                    errors.append((idx, f"db_error: {e}"))
            else:
                failed += 1
                errors.append((idx, err or "parse_error"))
    session.close()
    print(f"Inserted {inserted} rows (failed {failed}) into DB at {engine.url}")
    if errors:
        log_path = Path("artifacts/load_errors.log")
        log_path.parent.mkdir(exist_ok=True, parents=True)
        with log_path.open("w", encoding="utf-8") as log_f:
            for idx, err in errors[:200]:
                log_f.write(f"row {idx}: {err}\n")
        print(f"First {min(200, len(errors))} errors saved to {log_path}")


if __name__ == "__main__":
    load()

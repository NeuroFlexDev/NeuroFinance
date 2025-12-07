from io import StringIO
import csv
import random
from typing import List, Optional

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from fastapi.responses import StreamingResponse
from pydantic import BaseModel
from sqlalchemy.orm import Session

from ..core.auth import verify_basic
from ..core.database import get_db
from ..models.transaction import Transaction
from ..models.user import User
from ..schemas.pagination import Page
from ..schemas.transaction import LabelRequest, TransactionOut
from ..services import ingest, ml_client, statement_parser

router = APIRouter()


class PredictRequest(BaseModel):
    model: Optional[str] = None
    config: Optional[dict] = None


@router.post("/import")
async def import_transactions(
    file: UploadFile = File(...),
    file_type: Optional[str] = Form(None),
    db: Session = Depends(get_db),
    current_user: User = Depends(verify_basic),
) -> dict:
    content = await file.read()
    if not content:
        raise HTTPException(status_code=400, detail="Empty file")

    filename = (file.filename or "").lower()
    kind = (file_type or file.content_type or "").lower()
    is_pdf = filename.endswith(".pdf") or "pdf" in kind

    if is_pdf:
        try:
            records = statement_parser.parse_pdf_bytes(content)
        except Exception as e:
            raise HTTPException(status_code=400, detail=f"Ошибка разбора PDF: {e}") from e
        csv_bytes = statement_parser.records_to_csv_bytes(records)
        summary = statement_parser.summarize_records(records)
        try:
            count, ids = ingest.ingest_csv(csv_bytes, db, user_id=current_user.id)
        except Exception as e:
            raise HTTPException(status_code=400, detail=str(e)) from e
        return {"imported": count, "ids": ids, "mode": "pdf", "summary": summary}

    try:
        count, ids = ingest.ingest_csv(content, db, user_id=current_user.id)
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e)) from e
    return {"imported": count, "ids": ids, "mode": "csv"}


@router.get("", response_model=Page[TransactionOut])
def list_transactions(
    needs_review: Optional[bool] = None,
    category: Optional[str] = None,
    search: Optional[str] = None,
    limit: int = 50,
    offset: int = 0,
    sort_by: Optional[str] = "date",
    sort_dir: Optional[str] = "desc",
    db: Session = Depends(get_db),
    current_user: User = Depends(verify_basic),
) -> Page[TransactionOut]:
    query = db.query(Transaction).filter(Transaction.user_id == current_user.id)
    if needs_review is not None:
        query = query.filter(Transaction.needs_review == needs_review)
    if category:
        query = query.filter(Transaction.category == category)
    if search:
        like = f"%{search}%"
        query = query.filter(
            (Transaction.description.ilike(like))
            | (Transaction.ref_no.ilike(like))
            | (Transaction.predicted_category.ilike(like))
            | (Transaction.category.ilike(like))
        )
    sort_map = {
        "date": Transaction.date,
        "withdrawal": Transaction.withdrawal,
        "deposit": Transaction.deposit,
        "balance": Transaction.balance,
        "category": Transaction.category,
    }
    sort_col = sort_map.get(sort_by, Transaction.date)
    order_clause = sort_col.asc() if sort_dir == "asc" else sort_col.desc()

    total = query.count()
    rows = query.order_by(order_clause, Transaction.id.desc()).limit(limit).offset(offset).all()
    items = [TransactionOut.from_orm(r) for r in rows]
    return Page(total=total, items=items, limit=limit, offset=offset)


@router.get("/categories")
def list_categories(
    db: Session = Depends(get_db),
    current_user: User = Depends(verify_basic),
) -> dict:
    rows = (
        db.query(Transaction.category)
        .filter(Transaction.user_id == current_user.id, Transaction.category.isnot(None))
        .distinct()
        .all()
    )
    categories = sorted({r[0] for r in rows if r[0]})
    return {"categories": categories}


@router.get("/models")
def list_prediction_models(
    current_user: User = Depends(verify_basic),
):
    models = ml_client.list_models()
    if not models:
        raise HTTPException(status_code=500, detail="Нет доступных моделей классификации")
    return {"models": models, "default": ml_client.get_default_model_id()}


@router.post("/categorize/batch")
def categorize_batch(
    payload: PredictRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(verify_basic),
) -> dict:
    rows: List[Transaction] = db.query(Transaction).filter(Transaction.user_id == current_user.id).all()
    cfg = payload.config or {}
    threshold = float(cfg.get("threshold", 0.5))
    model_id = payload.model or ml_client.get_default_model_id()
    try:
        predictions = ml_client.predict_batch(rows, model=model_id, threshold=threshold)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    for tx, pred in zip(rows, predictions):
        tx.predicted_category = pred["category"]
        tx.confidence = pred["confidence"]
        tx.needs_review = pred["needs_review"]
    db.commit()
    avg_conf = sum(p.get("confidence", 0) or 0 for p in predictions) / max(len(predictions), 1)
    needs_review = sum(1 for p in predictions if p.get("needs_review"))
    return {
        "processed": len(rows),
        "avg_confidence": avg_conf,
        "needs_review": needs_review,
        "model": model_id,
    }


@router.post("/categorize/clear")
def clear_predictions(
    db: Session = Depends(get_db),
    current_user: User = Depends(verify_basic),
) -> dict:
    rows: List[Transaction] = db.query(Transaction).filter(Transaction.user_id == current_user.id).all()
    for tx in rows:
        tx.predicted_category = None
        tx.confidence = None
        tx.needs_review = False
    db.commit()
    return {"cleared": len(rows)}


@router.delete("")
def delete_all(
    db: Session = Depends(get_db),
    current_user: User = Depends(verify_basic),
) -> dict:
    deleted = db.query(Transaction).filter(Transaction.user_id == current_user.id).delete()
    db.commit()
    return {"deleted": deleted}


@router.post("/{transaction_id}/label")
def label_transaction(
    transaction_id: int,
    payload: LabelRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(verify_basic),
) -> dict:
    tx = (
        db.query(Transaction)
        .filter(Transaction.id == transaction_id, Transaction.user_id == current_user.id)
        .first()
    )
    if not tx:
        raise HTTPException(status_code=404, detail="Transaction not found")
    tx.category = payload.category
    tx.needs_review = False
    db.commit()
    return {"transaction_id": transaction_id, "category": payload.category, "status": "stored"}


@router.get("/export")
def export_transactions(
    needs_review: Optional[bool] = None,
    category: Optional[str] = None,
    search: Optional[str] = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(verify_basic),
):
    query = db.query(Transaction).filter(Transaction.user_id == current_user.id)
    if needs_review is not None:
        query = query.filter(Transaction.needs_review == needs_review)
    if category:
        query = query.filter(Transaction.category == category)
    if search:
        like = f"%{search}%"
        query = query.filter(
            (Transaction.description.ilike(like))
            | (Transaction.ref_no.ilike(like))
            | (Transaction.predicted_category.ilike(like))
            | (Transaction.category.ilike(like))
        )
    rows = query.order_by(Transaction.date.asc(), Transaction.id.asc()).all()

    buffer = StringIO()
    fieldnames = ["Date", "Category", "RefNo", "Withdrawal", "Deposit", "Balance", "Description", "PredictedCategory", "Confidence"]
    writer = csv.DictWriter(buffer, fieldnames=fieldnames)
    writer.writeheader()
    for tx in rows:
        writer.writerow(
            {
                "Date": tx.date.isoformat() if tx.date else "",
                "Category": tx.category or "",
                "RefNo": tx.ref_no or "",
                "Withdrawal": tx.withdrawal if tx.withdrawal is not None else "",
                "Deposit": tx.deposit if tx.deposit is not None else "",
                "Balance": tx.balance if tx.balance is not None else "",
                "Description": tx.description or "",
                "PredictedCategory": tx.predicted_category or "",
                "Confidence": tx.confidence if tx.confidence is not None else "",
            }
        )
    buffer.seek(0)
    return StreamingResponse(buffer, media_type="text/csv", headers={"Content-Disposition": 'attachment; filename="transactions_export.csv"'})


@router.get("/export_split")
def export_split(
    part: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(verify_basic),
):
    if part not in {"train", "test"}:
        raise HTTPException(status_code=400, detail="part must be 'train' or 'test'")
    rows = db.query(Transaction).filter(Transaction.user_id == current_user.id).all()
    data = [
        {
            "Date": tx.date.isoformat() if tx.date else "",
            "Category": tx.category or "",
            "RefNo": tx.ref_no or "",
            "Withdrawal": tx.withdrawal if tx.withdrawal is not None else "",
            "Deposit": tx.deposit if tx.deposit is not None else "",
            "Balance": tx.balance if tx.balance is not None else "",
            "Description": tx.description or "",
            "PredictedCategory": tx.predicted_category or "",
            "Confidence": tx.confidence if tx.confidence is not None else "",
        }
        for tx in rows
    ]
    # stratified split by Category (simple)
    random.seed(42)
    by_cat = {}
    for row in data:
        by_cat.setdefault(row["Category"], []).append(row)
    train, test = [], []
    for cat, items in by_cat.items():
        random.shuffle(items)
        split = int(len(items) * 0.8)
        train.extend(items[:split])
        test.extend(items[split:])
    selected = train if part == "train" else test
    buffer = StringIO()
    fieldnames = ["Date", "Category", "RefNo", "Withdrawal", "Deposit", "Balance", "Description", "PredictedCategory", "Confidence"]
    writer = csv.DictWriter(buffer, fieldnames=fieldnames)
    writer.writeheader()
    for row in selected:
        writer.writerow(row)
    buffer.seek(0)
    fname = f"transactions_{part}.csv"
    return StreamingResponse(buffer, media_type="text/csv", headers={"Content-Disposition": f'attachment; filename=\"{fname}\"'})

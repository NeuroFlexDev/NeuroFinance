from datetime import date, datetime
from typing import Optional

from pydantic import BaseModel


class TransactionBase(BaseModel):
    date: date
    category: Optional[str] = None
    ref_no: Optional[str] = None
    withdrawal: Optional[float] = None
    deposit: Optional[float] = None
    balance: Optional[float] = None
    description: Optional[str] = None


class TransactionCreate(TransactionBase):
    pass


class TransactionOut(TransactionBase):
    id: int
    predicted_category: Optional[str] = None
    confidence: Optional[float] = None
    needs_review: bool = False
    created_at: datetime
    updated_at: datetime

    class Config:
        orm_mode = True


class LabelRequest(BaseModel):
    category: str


class TransactionPageRequest(BaseModel):
    limit: int = 50
    offset: int = 0
    category: Optional[str] = None
    search: Optional[str] = None

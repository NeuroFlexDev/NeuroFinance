from datetime import datetime
from sqlalchemy import Boolean, Column, DateTime, ForeignKey, Integer, String, Text
from sqlalchemy.orm import relationship

from ..core.database import Base


class CategoryRule(Base):
    __tablename__ = "category_rules"

    id = Column(Integer, primary_key=True, index=True)
    pattern = Column(String(256), nullable=False)  # merchant/refno/regex pattern
    category = Column(String(128), nullable=False)
    user_id = Column(Integer, nullable=True)
    is_regex = Column(Boolean, default=False)
    created_at = Column(DateTime, default=datetime.utcnow)


class UserLabel(Base):
    __tablename__ = "user_labels"

    id = Column(Integer, primary_key=True, index=True)
    transaction_id = Column(Integer, ForeignKey("transactions.id"), nullable=False)
    category = Column(String(128), nullable=False)
    user_id = Column(Integer, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)

    transaction = relationship("Transaction", backref="labels")


class AlertRule(Base):
    __tablename__ = "alert_rules"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(128), nullable=False)
    rule_type = Column(String(64), nullable=False)  # limit, cushion, anomaly
    params = Column(Text, nullable=True)  # json serialized
    is_active = Column(Boolean, default=True)
    created_at = Column(DateTime, default=datetime.utcnow)

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from ..core.auth import hash_password, verify_password
from ..core.database import get_db
from ..models.user import User
from ..schemas.auth import RegisterRequest, TokenResponse

router = APIRouter()


@router.post("/register", response_model=TokenResponse)
def register(payload: RegisterRequest, db: Session = Depends(get_db)):
    existing = db.query(User).filter(User.username == payload.username).first()
    if existing:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Пользователь уже существует",
        )
    hashed = hash_password(payload.password)
    user = User(username=payload.username, password_hash=hashed)
    db.add(user)
    db.commit()
    token = f"{payload.username}:{payload.password}"
    from base64 import b64encode

    return TokenResponse(token=b64encode(token.encode()).decode())

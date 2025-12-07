import os
import secrets
import hashlib
import hmac
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPBasic, HTTPBasicCredentials
from sqlalchemy.orm import Session

from ..core.database import get_db
from ..models.user import User

security = HTTPBasic()


def hash_password(password: str, salt: str = None) -> str:
    salt = salt or os.urandom(16).hex()
    digest = hashlib.sha256((salt + password).encode()).hexdigest()
    return f"{salt}${digest}"


def verify_password(password: str, stored: str) -> bool:
    try:
        salt, digest = stored.split("$", 1)
    except ValueError:
        return False
    check = hashlib.sha256((salt + password).encode()).hexdigest()
    return hmac.compare_digest(check, digest)


def _get_or_create_env_user(db: Session, username: str, password: str) -> User:
    user = db.query(User).filter(User.username == username).first()
    if user:
        return user
    hashed = hash_password(password)
    user = User(username=username, password_hash=hashed)
    db.add(user)
    db.commit()
    db.refresh(user)
    return user


def verify_basic(credentials: HTTPBasicCredentials = Depends(security), db: Session = Depends(get_db)) -> User:
    # fallback to env user if no DB users
    env_user = os.getenv("APP_USER", "admin")
    env_pass = os.getenv("APP_PASSWORD", "admin")
    user = db.query(User).filter(User.username == credentials.username).first()
    if user and verify_password(credentials.password, user.password_hash):
        return user
    if secrets.compare_digest(credentials.username, env_user) and secrets.compare_digest(credentials.password, env_pass):
        return _get_or_create_env_user(db, env_user, env_pass)
    raise HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Unauthorized",
        headers={"WWW-Authenticate": "Basic"},
    )

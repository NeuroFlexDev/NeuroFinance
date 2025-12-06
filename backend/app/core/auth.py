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


def verify_basic(credentials: HTTPBasicCredentials = Depends(security), db: Session = Depends(get_db)) -> str:
    # fallback to env user if no DB users
    env_user = os.getenv("APP_USER", "admin")
    env_pass = os.getenv("APP_PASSWORD", "admin")
    user = db.query(User).filter(User.username == credentials.username).first()
    if user:
        if verify_password(credentials.password, user.password_hash):
            return credentials.username
    else:
        if secrets.compare_digest(credentials.username, env_user) and secrets.compare_digest(credentials.password, env_pass):
            return credentials.username
    raise HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Unauthorized",
        headers={"WWW-Authenticate": "Basic"},
    )

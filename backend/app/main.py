from pathlib import Path

from fastapi import Depends, FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from sqlalchemy import inspect, text
from sqlalchemy.exc import SQLAlchemyError

from .core.database import Base, engine
from .core.auth import verify_basic
from .routers import analytics, alerts, auth as auth_router, forecast, transactions

app = FastAPI(
    title="NeuroFlex Finance API",
    version="0.1.0",
    docs_url="/api/docs",
    openapi_url="/api/openapi.json",
    redoc_url="/api/redoc",
)

# CORS for local dev frontend
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "http://localhost:5178",
        "http://127.0.0.1:5178",
        "http://localhost:8000",
        "http://127.0.0.1:8000",
        "https://finance.neuroflex.ru",
    ],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)

@app.on_event("startup")
def startup() -> None:
    # Simple auto-create tables for prototype; replace with migrations in prod.
    from .models import rules, transaction, user  # noqa: F401

    Base.metadata.create_all(bind=engine)
    try:
        inspector = inspect(engine)
        columns = {col["name"] for col in inspector.get_columns("transactions")}
        if "user_id" not in columns:
            with engine.begin() as conn:
                conn.execute(text("ALTER TABLE transactions ADD COLUMN user_id INTEGER"))
                conn.execute(text("CREATE INDEX IF NOT EXISTS ix_transactions_user_id ON transactions (user_id)"))
    except SQLAlchemyError:
        pass


@app.get("/health")
def health() -> dict:
    return {"status": "ok"}


app.include_router(
    transactions.router,
    prefix="/transactions",
    tags=["transactions"],
    dependencies=[Depends(verify_basic)],
)
app.include_router(
    analytics.router,
    prefix="/analytics",
    tags=["analytics"],
    dependencies=[Depends(verify_basic)],
)
app.include_router(
    forecast.router,
    prefix="",
    tags=["forecast"],
    dependencies=[Depends(verify_basic)],
)
app.include_router(
    alerts.router,
    prefix="/alerts",
    tags=["alerts"],
    dependencies=[Depends(verify_basic)],
)
app.include_router(auth_router.router, prefix="/auth", tags=["auth"])

# expose docs (md reports) as static files for frontend downloads
ROOT_DIR = Path(__file__).resolve().parents[2]
DOCS_DIR = ROOT_DIR / "docs"
if DOCS_DIR.exists():
    app.mount("/docs", StaticFiles(directory=DOCS_DIR), name="docs")

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from .core.database import Base, engine
from .routers import analytics, alerts, forecast, transactions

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
    from .models import rules, transaction  # noqa: F401

    Base.metadata.create_all(bind=engine)


@app.get("/health")
def health() -> dict:
    return {"status": "ok"}


app.include_router(transactions.router, prefix="/transactions", tags=["transactions"])
app.include_router(analytics.router, prefix="/analytics", tags=["analytics"])
app.include_router(forecast.router, prefix="", tags=["forecast"])
app.include_router(alerts.router, prefix="/alerts", tags=["alerts"])

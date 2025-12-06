# NeuroFlex Personal Finance Intelligence

Skeleton for the personal finance intelligence system: transaction categorization, forecasting, recommendations, and demo UI. Aligns with the provided SOTA requirements (rules + ML variants, human-in-the-loop, API, UI, infra).

## Repository Layout
- `backend/` – FastAPI service (ingest, categorize, forecast, recommendations, alerts), Postgres schemas, swagger.
- `frontend/` – React/Vite (transactions feed with inline edits, analytics, forecasts, alerts).
- `ml/` – Training/eval/inference pipelines for 4 switchable classifiers + forecasting baselines.
- `infra/` – docker-compose for API + DB + frontend; seeds and local stacking.
- `docs/` – specs, experiment notes, API contracts, evaluation reports.
- `artifacts/` – saved models, metrics, and experiment configs (gitignored later).

## Immediate Next Steps
1) Write detailed specs in `docs/tech_spec.md` (data audit, splits, models, evaluation, human-in-loop, production plan).
2) Scaffold FastAPI app (`backend/app/main.py`) with endpoints from contract; define SQL models and migrations.
3) Scaffold ML pipelines in `ml/` with config-driven runner covering baselines + SOTA variants; include evaluation notebook/report.
4) Scaffold frontend pages (transactions, analytics, forecast, alerts) with mock API wiring.
5) Add docker-compose with Postgres + API + frontend; add seed CSV and import flow.

## Current Scaffold
- Backend FastAPI app with routers for transactions (CSV import, batch categorize, label), analytics, forecast, alerts; SQLAlchemy models and simple auto-create tables (`backend/app/`). Replace auto-create with Alembic in prod.
- ML runner with working baseline TF-IDF + LogisticRegression training/eval/persistence; configs for CatBoost, transformer, embedding kNN, LLM-distill, forecast baseline (`ml/pipeline.py`, `ml/configs/`). `ml/requirements.txt` lists deps.
- Frontend Vite/React wired to live API with fallback mocks; pages show analytics bars and forecast line chart (`frontend/src/`).
- Docker Compose wiring for Postgres + backend + frontend (`infra/docker-compose.yml`), seed CSV at `infra/seeds/transactions.csv`, and backend `.env.example`.

## Run (dev, stubbed)
- Backend: `cd backend && uvicorn app.main:app --reload`
- Frontend: `cd frontend && npm install && npm run dev`
- Compose (placeholder images): `cd infra && docker-compose up --build`

## Minimal Usage Targets
- Import CSV → auto-categorize (rules + ML) → allow manual fixes → persist corrections for retrain/personal rules.
- Dashboard: spend/income breakdown, limits, alerts for over-spend and low cushion.
- Forecast: 7/14/30d cash and expense projections with MAE/MAPE reporting.

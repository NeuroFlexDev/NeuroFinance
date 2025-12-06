# Tech Spec – Personal Finance Intelligence

Goal: deliver auto-categorization of transactions, financial forecasting, recommendations, and a demo UI with human-in-the-loop corrections. Spec reflects the provided SOTA brief and turns it into actionable tasks.

## Data Assumptions
- CSV fields: `Date`, `Category` (label), `RefNo`, `Withdrawal`, `Deposit`, `Balance`, optional `Description/Merchant` (assume exists; fall back to numeric-only mode if absent).
- Derived: `amount = Deposit - Withdrawal`, `abs_amount`, `log1p_abs_amount`, `delta_balance`, rolling spend/income (7/30d), time features (dow, dom, month, is_month_end, payday proximity), periodicity flags by `RefNo`/merchant/amount.
- Quality checks: missing values, duplicates, balance consistency vs cash flows, category imbalance, rare/dirty categories (merge candidates), seasonality/regular payments detection.

## Evaluation Protocol
- Time-based split (train past → test future) plus GroupKFold by `RefNo` or merchant for cross-val without leakage.
- Metrics: macro-F1, weighted-F1, accuracy, top-3 accuracy, Brier/ECE for calibration; error buckets (e.g., groceries vs cafes, utilities vs telecom, transfers/withdrawals).
- Forecast metrics: MAE/MAPE for expenses/income/balance on 7/14/30d; backtesting on rolling time splits.
- UX proxies: share of transactions requiring manual review (uncertainty threshold), clicks to correct.

## Classification Variants (switchable)
1) **Rules-first + Linear baseline** (fast strong baseline)
   - Merchant dictionary, regex, amount ranges/sign, day-of-week, periodicity by `RefNo`/description.
   - ML: TF-IDF on text + numeric features via FeatureUnion; LogisticRegression or Linear SVM with class weights.
   - Output top-3 + confidences; uncertainty flag if `max_proba < τ` or close top-2.

2) **CatBoost/LightGBM (tabular + text)**
   - Text features: CatBoost built-in text or TF-IDF n-grams; numeric features above.
   - Class weights; calibration (temperature/isotonic); SHAP for explanations.

3) **Transformer fine-tune (RuBERT/mBERT/DeBERTa)**
   - Input text normalized; concat pooled embedding with numeric features → MLP head.
   - Tricks: focal or class-balanced loss, label smoothing, early stopping on macro-F1.
   - Explanations: key tokens/attention; optional nearest neighbors in embedding space.

4) **Embedding + kNN / linear head**
   - SentenceTransformer encoder for text+context → embedding.
   - Classifier: kNN/Faiss voting or LogisticRegression on embeddings; return similar transactions for rationale.

5) **LLM-assisted + distillation (optional demo mode)**
   - Prompt with category definitions and few-shot examples; JSON output `{category, confidence, rationale}`.
   - Self-consistency (multi-sample majority) and schema validation; distill pseudo-labels into CatBoost/Transformer for prod.

## Forecasting & Recommendations
- Baselines: seasonal naive; moving averages; Prophet/ARIMA; LightGBM regressor on lags/seasonality; optional TFT/N-BEATS if time.
- Outputs: balance projection + category-level expense projection with prediction intervals.
- Cushion rule: median monthly expenses * k (k=3/6 configurable); alerts when projected balance < cushion or category limit breached.
- Anomaly/overspend: z-score or IsolationForest vs personal norms; rule-based alerts feed.

## Human-in-the-Loop
- If `max_proba < τ` or conflicting top-1/top-2 → mark `needs_review`.
- User corrections saved as:
  - personal rules (merchant/ref → category override)
  - labeled buffer for incremental training/active learning.
- Track correction counts and time-to-fix as UX metric.

## Backend (FastAPI)
- Endpoints:
  - `POST /transactions/import` (CSV upload)
  - `GET /transactions?from&to&category&needs_review`
  - `POST /categorize/batch`
  - `POST /transactions/{id}/label` (store manual correction)
  - `GET /analytics/categories`
  - `GET /forecast?horizon=30`
  - `GET /recommendations`
  - `GET/POST /alerts/rules`, `GET /alerts/feed`
- Storage: Postgres tables for users, transactions, categories, user_labels, model_runs, alerts; Redis optional for cache/queue.
- Model registry: `artifacts/` or MLflow-lite with configs and metrics.

## Frontend (React/Vite)
- Pages: transactions feed with inline category edit + uncertainty highlight; analytics (pie + time series); forecast view (balance trajectory + cushion status); alerts/notifications list.
- “Similar transactions” panel for explanations; top-3 suggestion dropdown.
- Optimistic updates + API integration; responsive layout.

## Infra
- docker-compose: Postgres, backend API, frontend, optional Redis.
- Seed dataset in `infra/seeds/transactions.csv` for demo import (one-click).
- `.env.example` for API/DB settings; volumes for artifacts.

## Deliverables to Implement
1) `ml/`: config-driven runner covering the 4 variants + forecasting baselines; calibration, evaluation reports, confusion matrices; markdown report with metrics and decision rationale.
2) `backend/`: FastAPI app with models, services, routers matching contract; swagger; persistence of corrections and rules; batch categorize and forecast endpoints.
3) `frontend/`: React/Vite UI with the four pages and inline edit flow; hooks to call API; uncertainty badges and alerts.
4) `infra/`: docker-compose, seed CSV, startup scripts.
5) `docs/`: experiment report, API docs, onboarding instructions.

## Build Plan (initial sprints)
- Sprint 1: backend skeleton + DB schema + CSV import & batch categorize (rules+baseline ML stub); basic transactions UI with inline edit using mock API.
- Sprint 2: implement ML variants runner + evaluation; plug inference service into API; analytics and forecast views; alerts rules.
- Sprint 3: calibration, human-in-loop tuning, report; docker-compose polish; seed demo.

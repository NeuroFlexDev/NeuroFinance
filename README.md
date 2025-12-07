# NeuroFlex Финансы — интеллектуальная платформа личных финансов

Платформа сочетает автоматическую категоризацию транзакций, прогнозирование баланса, витрину аналитики и систему уведомлений. Архитектура соответствует SOTA‑требованиям кейса: гибрид правил+ML, несколько готовых моделей клаcсификации, human‑in‑the‑loop, живой UI, PDF/CSV импорт и docker‑стек для быстрого запуска.

## Структура репозитория
- `backend/` — FastAPI, Postgres, аутентификация, роуты (транзакции, аналитика, прогноз, уведомления), загрузка PDF/CSV.
- `frontend/` — React/Vite интерфейс: логин, поток транзакций с inline‑правкой, дашборд‑мозаика, прогноз, R&D страница, виджет алертов.
- `ml/` — пайплайны обучения/оценки/инференса (CatBoost, LightGBM и др.), эксперименты, скрипты генерации артефактов.
- `infra/` — docker-compose (API + фронт + Postgres), настройки Nginx, seed‑файлы.
- `docs/` — тех.задание, отчёты по экспериментам, гипотезы, R&D материалы.
- `artifacts/` — сохранённые модели, registry, метрики, логи, конвертированные CSV из PDF (gitkeep).
- `scripts/` — утилиты: загрузка датасета в БД (`load_ci_data.py`), конвертация банковских выписок (`convert_statements.py`).

## Ключевой функционал
- **Аутентификация** — регистрация/логин (Basic, валидаторы, приветственный тост), пользователь видит только свои транзакции.
- **Импорт**: 
  * CSV → прямая загрузка в `/transactions/import`; 
  * PDF → `statement_parser` извлекает операции, конвертирует в целевой формат и затем загружает в БД; всплывающее окно со статистикой импорта.
- **Категоризация** — список обученных моделей (CatBoost standard / cost‑sensitive, LightGBM); UI показывает описание, дефолтный порог, метрики; батч‑предсказание (`/transactions/categorize/batch`) + очистка.
- **Human-in-the-loop** — таблица транзакций с фильтрами/поиском, ручная правка категорий (иконки, кнопка «Сохранить» на одной линии), подсветка строк `needs_review`.
- **Аналитика** — мозаичный dashboard с drag&drop и скрытием плиток; KPI, прогнозные срезы, визуал подушки (лоза), обязательные платежи, рекомендации, история баланса, месячный поток. Плитки адаптируются по контенту.
- **Прогноз** — интерактивная страница: даты начала/конца, выбор модели (moving average, ARIMA и др.), график с CI, таблица, сводка горизонта.
- **Оповещения** — виджет, который подтягивает `/alerts/feed`; можно скрывать алерты (сохранение в localStorage, опциональный просмотр скрытых).
- **R&D** — страница с отчётами/графиками (metrics, confusion, calibration, SHAP), ссылками на трейн/тест, описанием гипотез.

## ML: обучение и артефакты
1. Установить зависимости: `cd ml && pip install -r requirements.txt`.
2. Сгенерировать модели и registry:
   ```bash
   PYENV_VERSION=3.11.9 pyenv exec python ml/train_model_variants.py
   ```
   Скрипт создаёт `artifacts/models/*.pkl` + `registry.json`, где хранятся ID, описания и метрики (accuracy, macro-F1).
3. Дополнительные эксперименты/метрики:
   - cost-sensitive поиск α — `PYENV_VERSION=3.11.9 pyenv exec python ml/cost_sensitive_experiments.py`.
   - другие сценарии — см. файлы в `ml/*experiments.py` и отчёты в `docs/`.

## Backend (dev)
```bash
cd backend
pip install -r requirements.txt
cp .env.example .env       # указать DATABASE_URL, BASIC_AUTH_* и т.д.
uvicorn app.main:app --reload
```
API включает:
- `POST /transactions/import` (CSV/PDF)
- `GET /transactions`, `POST /transactions/{id}/label`, `POST /transactions/categorize/batch`, `POST /transactions/categorize/clear`, `GET /transactions/models`
- `GET /analytics/categories`
- `GET /forecast`
- `GET /alerts/feed`
- `POST /auth/register`, `POST /auth/login` (Basic)

## Frontend (dev)
```bash
cd frontend
npm install
VITE_API_URL=http://localhost:8000 npm run dev
```
Основные страницы: логин, транзакции, аналитика (мозаика), прогноз, R&D. Поддержаны адаптив и фирменный стиль Центр‑Инвест.

## Docker / Infra
```bash
cd infra
docker compose up --build
```
Состав: `frontend` (Vite, порт 5173), `backend` (FastAPI 8000), `db` (Postgres 15). В `infra/seeds/transactions.csv` лежит seed; скрипт `scripts/load_ci_data.py` заполняет базу. Для продовых развёртываний добавлены инструкции по Nginx/SSL (см. docs+deploy.sh).

## Типичный user flow
1. Регистрация/логин.
2. Импорт выписки (CSV или PDF) → подтверждение статистики.
3. Просмотр таблицы транзакций → автоматическая категоризация выбранной моделью → ручные корректировки.
4. Аналитика: настройка фильтров/периода, изучение KPI, рекомендаций и прогноза.
5. Прогноз: выбор модели/дат, получение сценария баланса и CI.
6. Оповещения: просмотр, скрытие, повторное открытие скрытых.

## Дополнительно
- `docs/tech_spec.md` — актуальное ТЗ и архитектурные решения.
- `docs/experiment_report.md`, `docs/imbalance_report.md`, `docs/hypotheses_report.md` — все гипотезы и результаты (CatBoost, LightGBM, imbalance, group split, т.д.).
- `scripts/convert_statements.py` — универсальный конвертер банковских выписок в целевой CSV (используется как на сервере, так и локально).

Платформа готова к демо: один импорт → автокатегоризация → правки → аналитика → прогноз → уведомления. Для продакшена остаётся подключить Alembic, покрыть больше сценариев тестами и запустить CI/CD.

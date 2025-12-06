# Экспериментальный отчёт по `ci_data.csv`

Датасет: только табличные поля `Date, Category (label), RefNo, Withdrawal, Deposit, Balance`. Текстового описания мерчанта нет, использовался `RefNo` как суррогат текста.

## Предобработка
- Очистка текста (RefNo): удаление дат, валют, номеров карт/REF, лишних символов.
- Признаки: `amount = Deposit - Withdrawal`, `log_amount`, `balance`, биннинг баланса, флаги пропусков (`has_desc`, `has_amount`), временные признаки (dow/month/start/end of month).
- Редкие классы: для стабильной стратификации удалялись метки с частотой < 2.

## Гипотезы по данным (резюме)
- Очистка описаний: дала прирост macro-F1 (0.185 → 0.353) на линейной модели.
- Анонимизация PERSON/LOC/ORG: на RefNo эффекта нет (метрики как у raw).
- Дедупликация по TF-IDF+косинус > 0.9: weighted-F1 просел, не использовать.
- Признаки пропусков/сумм: лучший прирост (weighted-F1 ~0.69, macro-F1 ~0.39).
- Лог/бины сумм: умеренный прирост macro-F1 (~0.47), ниже weighted-F1 vs пропуски+суммы.
- Временные признаки: ухудшили качество, выключить.
- Валюта/счета: колонок нет, не проверено.

## Модели и результаты (RefNo как текст, редкие классы удалены)
- Logistic Regression (TF-IDF): acc 0.446, macro-F1 0.353, weighted-F1 0.509
- Linear SVM (TF-IDF): acc 0.612, macro-F1 0.309, weighted-F1 0.512
- Random Forest (TF-IDF → SVD): acc 0.633, macro-F1 0.333, weighted-F1 0.564
- HistGradientBoosting (TF-IDF → SVD): acc 0.629, macro-F1 0.327, weighted-F1 0.551
- MLP (TF-IDF → SVD): acc 0.629, macro-F1 0.327, weighted-F1 0.551
- Лучший набор признаков (TF-IDF + суммы/баланс + флаги пропусков, без SVD): weighted-F1 ~0.691, macro-F1 ~0.387 (из предыдущей гипотезы “missing_numeric”).
- Новый сет с ручными бинами/флагами + реф-правилом (мажоритарная категория по RefNo на трейне): acc ≈ 0.803, macro-F1 ≈ 0.391, weighted-F1 ≈ 0.782 (`ml/structured_experiments.py`).
- Boosting (CatBoost/LightGBM) с расширенными фичами (TF-IDF→SVD по RefNo, p(class|RefNo), суммы/логи/бинны, флаги крупных сумм, one-hot категориальные):
  - CatBoost: acc ≈ 0.929, macro-F1 ≈ 0.568, weighted-F1 ≈ 0.927, precision_w ≈ 0.928, recall_w ≈ 0.929
  - LightGBM: acc ≈ 0.912, macro-F1 ≈ 0.494, weighted-F1 ≈ 0.911, precision_w ≈ 0.913, recall_w ≈ 0.912
  (см. `ml/boosting_experiments.py`)
- Дополнительно: для CatBoost собрана confusion-matrix (см. R&D вкладку фронтенда) и базовая SHAP-интерпретация (топ влияющих фичей: p(class|RefNo), amount/log_amount, бины withdrawal/deposit, TF-IDF компоненты).
- Проверка на утечки по RefNo (StratifiedGroupKFold, 5 фолдов, `ml/boosting_group_experiments.py`):
  - CatBoost (с RefNo текст + p(class|RefNo)): acc 0.925, macro-F1 0.527, weighted-F1 0.913
  - LightGBM (с RefNo текст + p(class|RefNo)): acc 0.930, macro-F1 0.586, weighted-F1 0.920
  - CatBoost (без RefNo текста и без p(class|RefNo), только числовые/бины): acc 0.923, macro-F1 0.627, weighted-F1 0.919
  - LightGBM (без RefNo текста и без p(class|RefNo)): acc 0.916, macro-F1 0.641, weighted-F1 0.912
  → Итог: даже без RefNo сигналов бустинги держатся ~0.91–0.92 weighted-F1; разброс по макро-F1 ~0.53–0.64. Метрики со случайным сплитом чуть выше, поэтому для честных оценок используем group-CV.

## Итоговые выводы
- Без текстового описания мерчанта потолок метрик ограничен, но CatBoost/LightGBM с богатыми табличными фичами и p(class|RefNo) дали weighted-F1 ~0.93, accuracy ~0.93, macro-F1 ~0.57.
- Добавление бинов/флагов по суммам и правила по RefNo даёт скачок до ~0.78 weighted-F1 и ~0.80 accuracy; прирост macro-F1 умеренный (0.39). На бустингах — лучший баланс метрик.
- Для роста к 0.9 нужны новые сигналы: реальное текстовое описание, правила по мерчанту/RefNo, либо агрегации/история транзакций.
- Рекомендованный продовый baseline на текущих данных: очистка текста + TF-IDF, добавить числовые признаки (`amount`, `log_amount`, `balance`, биннинг), флаги пропусков, линейный классификатор или бустинг (CatBoost/LightGBM при наличии). Выключить дедуп и временные признаки в текущем виде.
- Для защиты от утечек оценивать по GroupKFold/StratifiedGroupKFold по `RefNo`; на фронте в R&D вкладке ссылаться на экспортированные train/test сплиты.
- Отдельный блок по дисбалансу классов: см. `docs/imbalance_report.md` (class_weights, SMOTE).

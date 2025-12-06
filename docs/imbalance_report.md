# Эксперименты по балансировке классов (ci_data.csv)

Датасет: `ci_data.csv` (поля `Date, Category/Категория, RefNo, Withdrawal, Deposit, Balance`). Текста мерчанта нет, использован `RefNo` как суррогат. Стратифицированный train/test 80/20.

Метрики: accuracy, macro-F1, weighted-F1, precision_weighted, recall_weighted.

Модели и приёмы дисбаланса:
- LR_balanced (class_weight="balanced", TF-IDF RefNo → SVD + numeric): acc 0.476, macro-F1 0.300, weighted-F1 0.505
- RF_balanced (class_weight, тот же фичсет): acc 0.881, macro-F1 0.481, weighted-F1 0.877
- CatBoost_balanced (class_weights по обратной частоте): acc 0.912, macro-F1 0.538, weighted-F1 0.919
- LR_SMOTE (SMOTE с k_neighbors=1–5 adapt, TF-IDF→SVD + numeric): acc 0.548, macro-F1 0.381, weighted-F1 0.560

Выводы:
- Лучший балансный вариант — CatBoost с class_weights: метрики близки к основному CatBoost без балансировки, macro-F1 чуть выше (0.538), weighted-F1 0.919.
- SMOTE + линейная модель даёт небольшой прирост macro-F1 vs LR_balanced, но сильно уступает бустингам.
- RF_balanced сохраняет высокую точность для частых классов, но macro-F1 ниже CatBoost.
- Рекомендация: в проде использовать class_weights в CatBoost/LightGBM; SMOTE не нужен на текущем объёме/сигналах.

## Поиск class_weights (cost-sensitive grid)
- Скрипт: `ml/cost_sensitive_experiments.py` (holdout 80/20, CatBoost, веса = inv_freq * alpha, alpha ∈ {1.0, 1.5, 2.0, 3.0})
- Лучшее по macro-F1: alpha=2.0 → acc 0.932, macro-F1 0.705, weighted-F1 0.935
- alpha=1.0 (база inv_freq): acc 0.932, macro-F1 0.701, weighted-F1 0.936
- Наблюдение: небольшой прирост macro-F1 за счёт усиления малых классов, но один редкий класс (“Transport”) остаётся с низким recall → нужны либо агрегации/больше данных, либо ручные правила.

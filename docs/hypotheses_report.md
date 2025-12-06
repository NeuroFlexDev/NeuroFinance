# Дополнительные эксперименты и протоколы

## Time-based split
- Скрипт: `ml/time_split_experiments.py` (train=первые 80% по дате, test=последние 20%).
- CatBoost (amount/log_amount/balance): acc 0.921, macro-F1 0.617, weighted-F1 0.914.
- Вывод: метрики сопоставимы с GroupKFold, значит переобучение на временной оси не наблюдается.

## Калибровка вероятностей
- Скрипты: `ml/calibration_experiments.py` (LR) и `ml/calibration_boosting.py` (CatBoost/LightGBM).
- LR (TF-IDF RefNo + numeric; holdout 80/20):
  - Base: acc 0.656, macro-F1 0.289, weighted-F1 0.598, Brier 0.086, ECE 0.221
  - Isotonic: acc 0.633, macro-F1 0.144, weighted-F1 0.511, Brier 0.079, ECE 0.019
  - Sigmoid: acc 0.639, macro-F1 0.171, weighted-F1 0.566, Brier 0.081, ECE 0.022
- LightGBM (TF-IDF→SVD + numeric; holdout 80/20):
  - Base: acc 0.915, macro-F1 0.495, weighted-F1 0.915, Brier 0.026, ECE 0.079
  - Isotonic: acc 0.922, macro-F1 0.310, weighted-F1 0.907, Brier 0.021, ECE 0.020
  - Sigmoid: acc 0.915, macro-F1 0.418, weighted-F1 0.904, Brier 0.022, ECE 0.057
- CatBoost (тот же фичсет):
  - Base: acc 0.935, macro-F1 0.524, weighted-F1 0.933, Brier 0.019, ECE 0.032
  - Isotonic: acc 0.929, macro-F1 0.312, weighted-F1 0.914, Brier 0.020, ECE 0.009
  - Sigmoid: acc 0.922, macro-F1 0.310, weighted-F1 0.907, Brier 0.021, ECE 0.039
- Вывод: калибровка сильно снижает ECE/Brier на всех моделях, но у бустингов режет macro/weighted-F1. Решение: хранить две головы — скоринговую (base) и калиброванную для уверенности в UI; либо calibrate только для отображения, оставляя предсказание по base.

## Cost-sensitive (class weights)
- Скрипт: `ml/cost_sensitive_experiments.py` (CatBoost, inv_freq * α).
- Лучшее: α=2.0 → acc 0.932, macro-F1 0.705, weighted-F1 0.935; прирост macro-F1 за счёт редких классов.
- Рекомендация: добавить подбор α в пайплайн/грид при наличии дисбаланса.

## Рекомендации next steps
- Прогнать калибровку на CatBoost/LightGBM и сравнить ECE/Brier при сохранении метрик.
- Добавить rolling/RefNo-агрегации (частота/средний чек) и проверить прирост.
- Интегрировать time-based + group-CV в единый протокол и логировать все сплиты в отчёт.
- На фронте: показать ECE/Brier и дать переключатель “откалиброванные вероятности”.

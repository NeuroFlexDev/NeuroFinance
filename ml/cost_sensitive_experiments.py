"""
Cost-sensitive search over class weights for CatBoost on ci_data.csv.
- Builds weights = inv_freq * alpha, alpha in grid.
- Evaluates on stratified holdout; reports macro/weighted metrics and per-class recall.
Usage:
  PYENV_VERSION=3.11.9 pyenv exec python ml/cost_sensitive_experiments.py
"""

from collections import Counter
from pathlib import Path
import numpy as np
import pandas as pd
from sklearn.model_selection import train_test_split
from sklearn.metrics import accuracy_score, f1_score, precision_score, recall_score
from catboost import CatBoostClassifier, Pool

DATA = Path("ci_data.csv")


def prep(df: pd.DataFrame):
    df = df.copy()
    label_col = "Category" if "Category" in df.columns else "Категория"
    df = df.rename(columns={label_col: "label"})
    df = df.dropna(subset=["label"]).reset_index(drop=True)
    df["amount"] = df.get("Deposit", 0).fillna(0) - df.get("Withdrawal", 0).fillna(0)
    df["log_amount"] = np.sign(df["amount"]) * np.log1p(np.abs(df["amount"]))
    df["balance"] = df.get("Balance", 0).fillna(0)
    return df


def get_metrics(y_true, y_pred):
    labels = sorted(set(y_true))
    per_class_recall = {cls: recall_score(y_true, y_pred, labels=[cls], average="macro", zero_division=0) for cls in labels}
    return dict(
        accuracy=accuracy_score(y_true, y_pred),
        macro_f1=f1_score(y_true, y_pred, average="macro"),
        weighted_f1=f1_score(y_true, y_pred, average="weighted"),
        precision_weighted=precision_score(y_true, y_pred, average="weighted", zero_division=0),
        recall_weighted=recall_score(y_true, y_pred, average="weighted"),
        per_class_recall=per_class_recall,
    )


def run():
    df = pd.read_csv(DATA, encoding="utf-8-sig")
    df = prep(df)
    train_df, test_df = train_test_split(df, test_size=0.2, random_state=42, stratify=df["label"])

    X_train = train_df[["amount", "log_amount", "balance"]]
    X_test = test_df[["amount", "log_amount", "balance"]]
    y_train = train_df["label"]
    y_test = test_df["label"]

    counts = Counter(y_train)
    inv_freq = {c: 1.0 / v for c, v in counts.items()}
    alphas = [1.0, 1.5, 2.0, 3.0]
    results = []

    for alpha in alphas:
        weights = {c: inv_freq[c] * alpha for c in counts}
        model = CatBoostClassifier(
            iterations=200,
            depth=8,
            learning_rate=0.1,
            loss_function="MultiClass",
            random_seed=42,
            verbose=False,
            class_weights=[weights[c] for c in sorted(counts.keys())],
        )
        model.fit(Pool(X_train, y_train))
        preds = model.predict(Pool(X_test, y_test))
        metrics = get_metrics(y_test, preds)
        results.append((alpha, metrics))
        print(f"alpha={alpha}", metrics)

    # best by macro_F1
    best = max(results, key=lambda x: x[1]["macro_f1"])
    print("Best alpha by macro_f1:", best[0], best[1])


if __name__ == "__main__":
    run()

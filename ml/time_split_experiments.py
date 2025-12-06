"""
Time-based split evaluation to compare with group/random splits.
- Sort by Date, use past 80% for train, future 20% for test.
- Model: CatBoost on numeric features (amount, log_amount, balance).
Metrics: accuracy, macro_f1, weighted_f1, precision_weighted, recall_weighted.
Usage:
  PYENV_VERSION=3.11.9 pyenv exec python ml/time_split_experiments.py
"""

from pathlib import Path
import numpy as np
import pandas as pd
from sklearn.metrics import accuracy_score, f1_score, precision_score, recall_score
from catboost import CatBoostClassifier, Pool

DATA = Path("ci_data.csv")


def prep(df: pd.DataFrame):
    df = df.copy()
    label_col = "Category" if "Category" in df.columns else "Категория"
    df = df.rename(columns={label_col: "label"})
    df = df.dropna(subset=["label", "Date"]).reset_index(drop=True)
    df["Date"] = pd.to_datetime(df["Date"], dayfirst=True, errors="coerce")
    df = df.dropna(subset=["Date"])
    df = df.sort_values("Date")
    df["amount"] = df.get("Deposit", 0).fillna(0) - df.get("Withdrawal", 0).fillna(0)
    df["log_amount"] = np.sign(df["amount"]) * np.log1p(np.abs(df["amount"]))
    df["balance"] = df.get("Balance", 0).fillna(0)
    return df


def metrics(y_true, y_pred):
    return dict(
        accuracy=accuracy_score(y_true, y_pred),
        macro_f1=f1_score(y_true, y_pred, average="macro"),
        weighted_f1=f1_score(y_true, y_pred, average="weighted"),
        precision_weighted=precision_score(y_true, y_pred, average="weighted", zero_division=0),
        recall_weighted=recall_score(y_true, y_pred, average="weighted"),
    )


if __name__ == "__main__":
    df = pd.read_csv(DATA, encoding="utf-8-sig")
    df = prep(df)
    split = int(len(df) * 0.8)
    train_df = df.iloc[:split]
    test_df = df.iloc[split:]

    X_train = train_df[["amount", "log_amount", "balance"]]
    X_test = test_df[["amount", "log_amount", "balance"]]
    y_train = train_df["label"]
    y_test = test_df["label"]

    model = CatBoostClassifier(
        iterations=200,
        depth=8,
        learning_rate=0.1,
        loss_function="MultiClass",
        random_seed=42,
        verbose=False,
    )
    model.fit(Pool(X_train, y_train))
    preds = model.predict(Pool(X_test, y_test))
    print("Time-based split metrics:", metrics(y_test, preds))

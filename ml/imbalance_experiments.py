"""
Experiments with imbalance handling (class weights, SMOTE) on ci_data.csv.
- Models: LogisticRegression (class_weight=balanced), RandomForest (class_weight=balanced),
  CatBoost (class_weights), and SMOTE + LogisticRegression on numeric + text embeddings.
- Metrics: accuracy, macro_f1, weighted_f1, precision_weighted, recall_weighted.
Usage:
  PYENV_VERSION=3.11.9 pyenv exec python ml/imbalance_experiments.py
"""

from pathlib import Path
from collections import Counter
import numpy as np
import pandas as pd
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.decomposition import TruncatedSVD
from sklearn.model_selection import train_test_split
from sklearn.metrics import accuracy_score, f1_score, precision_score, recall_score
from sklearn.linear_model import LogisticRegression
from sklearn.ensemble import RandomForestClassifier
from imblearn.over_sampling import SMOTE
from catboost import CatBoostClassifier, Pool


DATA = Path("ci_data.csv")


def clean_text(series: pd.Series) -> pd.Series:
    return (
        series.fillna("")
        .str.replace(r"\d{1,2}[./-]\d{1,2}[./-]\d{2,4}", " ", regex=True)
        .str.replace(r"[^\w\sа-яА-ЯёЁ]+", " ", regex=True)
        .str.replace(r"\s+", " ", regex=True)
        .str.lower()
        .str.strip()
    )


def get_metrics(y_true, y_pred):
    return dict(
        accuracy=accuracy_score(y_true, y_pred),
        macro_f1=f1_score(y_true, y_pred, average="macro"),
        weighted_f1=f1_score(y_true, y_pred, average="weighted"),
        precision_weighted=precision_score(y_true, y_pred, average="weighted", zero_division=0),
        recall_weighted=recall_score(y_true, y_pred, average="weighted"),
    )


def prep(df: pd.DataFrame):
    df = df.copy()
    label_col = "Category" if "Category" in df.columns else "Категория"
    df = df.rename(columns={label_col: "label"})
    df = df.dropna(subset=["label"]).reset_index(drop=True)
    df["text"] = clean_text(df["RefNo"])
    df["amount"] = df.get("Deposit", 0).fillna(0) - df.get("Withdrawal", 0).fillna(0)
    df["log_amount"] = np.sign(df["amount"]) * np.log1p(np.abs(df["amount"]))
    df["balance"] = df.get("Balance", 0).fillna(0)
    return df


def vectorize_text(train_df, test_df, max_features=15000, n_components=80):
    tfidf = TfidfVectorizer(max_features=max_features, ngram_range=(1, 2))
    X_train = tfidf.fit_transform(train_df["text"])
    X_test = tfidf.transform(test_df["text"])
    n_components = min(n_components, X_train.shape[1] - 1) if X_train.shape[1] > 1 else 1
    svd = TruncatedSVD(n_components=n_components, random_state=42)
    X_train_svd = svd.fit_transform(X_train)
    X_test_svd = svd.transform(X_test)
    return X_train_svd, X_test_svd


def run():
    df = pd.read_csv(DATA, encoding="utf-8-sig")
    df = prep(df)

    # stratified split
    train_df, test_df = train_test_split(df, test_size=0.2, random_state=42, stratify=df["label"])
    X_train_text, X_test_text = vectorize_text(train_df, test_df)
    num_cols = ["amount", "log_amount", "balance"]
    X_train_num = train_df[num_cols].fillna(0).to_numpy()
    X_test_num = test_df[num_cols].fillna(0).to_numpy()

    # concatenate text embeddings + numeric
    X_train = np.hstack([X_train_text, X_train_num])
    X_test = np.hstack([X_test_text, X_test_num])
    y_train = train_df["label"]
    y_test = test_df["label"]

    results = {}

    # 1) Logistic Regression with balanced class_weight
    lr_bal = LogisticRegression(max_iter=200, class_weight="balanced", n_jobs=-1)
    lr_bal.fit(X_train, y_train)
    results["LR_balanced"] = get_metrics(y_test, lr_bal.predict(X_test))

    # 2) RandomForest with class_weight
    rf_bal = RandomForestClassifier(
        n_estimators=300,
        max_depth=None,
        n_jobs=-1,
        class_weight="balanced_subsample",
        random_state=42,
    )
    rf_bal.fit(X_train, y_train)
    results["RF_balanced"] = get_metrics(y_test, rf_bal.predict(X_test))

    # 3) CatBoost with computed class_weights
    class_counts = Counter(y_train)
    total = sum(class_counts.values())
    class_weights = {cls: total / (len(class_counts) * cnt) for cls, cnt in class_counts.items()}
    cat = CatBoostClassifier(
        iterations=200,
        depth=8,
        learning_rate=0.1,
        loss_function="MultiClass",
        random_seed=42,
        verbose=False,
        class_weights=[class_weights[c] for c in sorted(class_counts.keys())],
    )
    cat.fit(Pool(X_train, y_train))
    results["CatBoost_balanced"] = get_metrics(y_test, cat.predict(Pool(X_test, y_test)))

    # 4) SMOTE + Logistic Regression (on numeric + SVD text)
    min_class = min(Counter(y_train).values())
    k_neighbors = max(1, min(5, min_class - 1))
    try:
        smote = SMOTE(random_state=42, k_neighbors=k_neighbors)
        X_train_sm, y_train_sm = smote.fit_resample(X_train, y_train)
        lr_sm = LogisticRegression(max_iter=400, n_jobs=-1)
        lr_sm.fit(X_train_sm, y_train_sm)
        results["LR_SMOTE"] = get_metrics(y_test, lr_sm.predict(X_test))
    except Exception as e:
        results["LR_SMOTE"] = {"error": str(e)}

    for name, met in results.items():
        print(name, met)


if __name__ == "__main__":
    run()

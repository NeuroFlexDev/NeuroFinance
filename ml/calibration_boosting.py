"""
Calibration on stronger models (CatBoost, LightGBM) with dense features.
- Features: TF-IDF (RefNo) -> SVD (dense) + numeric (amount/log_amount/balance).
- Split: stratified 80/20 holdout.
- Calibrators: isotonic and sigmoid via CalibratedClassifierCV.
Metrics: accuracy, macro/weighted F1, Brier, ECE.
Usage:
  PYENV_VERSION=3.11.9 pyenv exec python ml/calibration_boosting.py
"""

from pathlib import Path
import numpy as np
import pandas as pd
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.decomposition import TruncatedSVD
from sklearn.model_selection import train_test_split
from sklearn.preprocessing import LabelEncoder
from sklearn.calibration import CalibratedClassifierCV
from sklearn.metrics import accuracy_score, f1_score, precision_score, recall_score, brier_score_loss
from lightgbm import LGBMClassifier
from catboost import CatBoostClassifier

DATA = Path("ci_data.csv")


def clean_text(series: pd.Series) -> pd.Series:
    return (
        series.fillna("")
        .str.replace(r"[^\w\sа-яА-ЯёЁ]+", " ", regex=True)
        .str.replace(r"\s+", " ", regex=True)
        .str.lower()
        .str.strip()
    )


def ece(probs, y_true, n_bins=10):
    bins = np.linspace(0, 1, n_bins + 1)
    ece_val = 0.0
    pred_labels = probs.argmax(axis=1)
    confidences = probs.max(axis=1)
    for i in range(n_bins):
        idx = (confidences >= bins[i]) & (confidences < bins[i + 1])
        if not np.any(idx):
            continue
        acc_bin = np.mean(pred_labels[idx] == y_true[idx])
        conf_bin = np.mean(confidences[idx])
        ece_val += np.abs(acc_bin - conf_bin) * (np.sum(idx) / len(y_true))
    return float(ece_val)


def metrics(y_true, y_pred):
    return dict(
        accuracy=accuracy_score(y_true, y_pred),
        macro_f1=f1_score(y_true, y_pred, average="macro"),
        weighted_f1=f1_score(y_true, y_pred, average="weighted"),
        precision_weighted=precision_score(y_true, y_pred, average="weighted", zero_division=0),
        recall_weighted=recall_score(y_true, y_pred, average="weighted"),
    )


def prepare_data():
    df = pd.read_csv(DATA, encoding="utf-8-sig")
    label_col = "Category" if "Category" in df.columns else "Категория"
    df = df.rename(columns={label_col: "label"})
    df = df.dropna(subset=["label"]).reset_index(drop=True)
    df["text"] = clean_text(df["RefNo"])
    df["amount"] = df.get("Deposit", 0).fillna(0) - df.get("Withdrawal", 0).fillna(0)
    df["log_amount"] = np.sign(df["amount"]) * np.log1p(np.abs(df["amount"]))
    df["balance"] = df.get("Balance", 0).fillna(0)

    train_df, test_df = train_test_split(df, test_size=0.2, random_state=42, stratify=df["label"])

    tfidf = TfidfVectorizer(max_features=20000, ngram_range=(1, 2))
    X_train_text = tfidf.fit_transform(train_df["text"])
    X_test_text = tfidf.transform(test_df["text"])
    svd = TruncatedSVD(n_components=min(100, X_train_text.shape[1] - 1), random_state=42)
    X_train_text = svd.fit_transform(X_train_text)
    X_test_text = svd.transform(X_test_text)

    num_cols = ["amount", "log_amount", "balance"]
    X_train_num = train_df[num_cols].fillna(0).to_numpy()
    X_test_num = test_df[num_cols].fillna(0).to_numpy()

    X_train = np.hstack([X_train_text, X_train_num])
    X_test = np.hstack([X_test_text, X_test_num])

    le = LabelEncoder()
    y_train = le.fit_transform(train_df["label"].astype(str))
    y_test = le.transform(test_df["label"].astype(str))
    return X_train, X_test, y_train, y_test


def evaluate_model(name, base_model, X_train, y_train, X_test, y_test):
    base_model.fit(X_train, y_train)
    base_probs = base_model.predict_proba(X_test)
    results = {}
    results["base"] = {
        **metrics(y_test, base_probs.argmax(axis=1)),
        "brier": brier_score_loss(pd.get_dummies(y_test).values.ravel(), base_probs.ravel()),
        "ece": ece(base_probs, y_test),
    }

    for method in ["isotonic", "sigmoid"]:
        cal = CalibratedClassifierCV(estimator=base_model, method=method, cv=2)
        cal.fit(X_train, y_train)
        probs = cal.predict_proba(X_test)
        results[method] = {
            **metrics(y_test, probs.argmax(axis=1)),
            "brier": brier_score_loss(pd.get_dummies(y_test).values.ravel(), probs.ravel()),
            "ece": ece(probs, y_test),
        }
    print(name, results)


if __name__ == "__main__":
    X_train, X_test, y_train, y_test = prepare_data()

    lgbm = LGBMClassifier(
        n_estimators=200,
        learning_rate=0.1,
        num_leaves=63,
        subsample=0.9,
        colsample_bytree=0.9,
        random_state=42,
    )
    evaluate_model("LightGBM", lgbm, X_train, y_train, X_test, y_test)

    cat = CatBoostClassifier(
        iterations=200,
        depth=8,
        learning_rate=0.1,
        loss_function="MultiClass",
        random_seed=42,
        verbose=False,
    )
    evaluate_model("CatBoost", cat, X_train, y_train, X_test, y_test)

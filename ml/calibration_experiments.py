"""
Probability calibration experiment on stratified holdout (80/20).
- Base model: LogisticRegression on TF-IDF (RefNo) + numeric (amount/log_amount/balance).
- Calibrators: isotonic and sigmoid (CalibratedClassifierCV).
- Metrics: accuracy, macro/weighted F1, precision/recall, Brier score, ECE.
Usage:
  PYENV_VERSION=3.11.9 pyenv exec python ml/calibration_experiments.py
"""

from pathlib import Path
import numpy as np
import pandas as pd
from sklearn.model_selection import train_test_split
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.decomposition import TruncatedSVD
from sklearn.linear_model import LogisticRegression
from sklearn.calibration import CalibratedClassifierCV
from sklearn.metrics import accuracy_score, f1_score, precision_score, recall_score, brier_score_loss
from sklearn.preprocessing import LabelEncoder

DATA = Path("ci_data.csv")


def clean_text(series: pd.Series) -> pd.Series:
    return (
        series.fillna("")
        .str.replace(r"[^\w\sа-яА-ЯёЁ]+", " ", regex=True)
        .str.replace(r"\s+", " ", regex=True)
        .str.lower()
        .str.strip()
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


def metrics(y_true, y_pred):
    return dict(
        accuracy=accuracy_score(y_true, y_pred),
        macro_f1=f1_score(y_true, y_pred, average="macro"),
        weighted_f1=f1_score(y_true, y_pred, average="weighted"),
        precision_weighted=precision_score(y_true, y_pred, average="weighted", zero_division=0),
        recall_weighted=recall_score(y_true, y_pred, average="weighted"),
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
    return ece_val


if __name__ == "__main__":
    df = pd.read_csv(DATA, encoding="utf-8-sig")
    df = prep(df)
    train_df, test_df = train_test_split(df, test_size=0.2, random_state=42, stratify=df["label"])

    tfidf = TfidfVectorizer(max_features=20000, ngram_range=(1, 2))
    X_train_text = tfidf.fit_transform(train_df["text"])
    X_test_text = tfidf.transform(test_df["text"])
    svd = TruncatedSVD(n_components=min(120, X_train_text.shape[1] - 1), random_state=42)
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

    base = LogisticRegression(max_iter=400, n_jobs=-1)
    base.fit(X_train, y_train)
    base_probs = base.predict_proba(X_test)

    iso = CalibratedClassifierCV(estimator=base, method="isotonic", cv=2)
    iso.fit(X_train, y_train)
    iso_probs = iso.predict_proba(X_test)

    sig = CalibratedClassifierCV(estimator=base, method="sigmoid", cv=2)
    sig.fit(X_train, y_train)
    sig_probs = sig.predict_proba(X_test)

    for name, probs in [("base", base_probs), ("isotonic", iso_probs), ("sigmoid", sig_probs)]:
        y_pred = probs.argmax(axis=1)
        print(
            name,
            {
                **metrics(y_test, y_pred),
                "brier": brier_score_loss(pd.get_dummies(y_test).values.ravel(), probs.ravel()),
                "ece": ece(probs, y_test),
            },
        )

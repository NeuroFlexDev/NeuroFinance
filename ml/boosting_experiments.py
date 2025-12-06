"""
Boosting experiments on ci_data.csv using CatBoost and LightGBM.
Features:
- cleaned RefNo text -> TF-IDF -> SVD
- numeric: amount, log_amount, balance
- categorical: quantile bins for withdrawal/deposit/balance, majority category per RefNo (from train)
- flags: large_withdrawal, large_deposit
Metrics: accuracy, macro_f1, weighted_f1, precision_weighted, recall_weighted.
"""
import re
from pathlib import Path
import pandas as pd
import numpy as np
from sklearn.model_selection import train_test_split
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.decomposition import TruncatedSVD
from sklearn.preprocessing import OneHotEncoder
from sklearn.compose import ColumnTransformer
from sklearn.pipeline import Pipeline
from sklearn.metrics import (
    accuracy_score,
    f1_score,
    precision_score,
    recall_score,
)

from lightgbm import LGBMClassifier
from catboost import CatBoostClassifier, Pool

DATA = Path("ci_data.csv")


def clean_text(text: str) -> str:
    noise_pattern = r"""(\d{1,2}[./-]\d{1,2}[./-]\d{2,4})|(\*{0,2}\d{4,6})|(USD|EUR|RUB|KZT|KGS|GBP)|([A-Z]{2}\d{6,})|(\d{6,})"""
    text = text or ""
    text = re.sub(noise_pattern, " ", text, flags=re.IGNORECASE)
    text = re.sub(r"[^\w\sа-яА-ЯёЁ]+", " ", text)
    text = re.sub(r"\s+", " ", text).strip().lower()
    return text


def prepare_dataframe(df: pd.DataFrame) -> pd.DataFrame:
    # ensure columns
    assert "RefNo" in df.columns and ("Category" in df.columns or "Категория" in df.columns)
    label_col = "Category" if "Category" in df.columns else "Категория"
    df = df.rename(columns={label_col: "label"})
    # drop rare labels <2
    counts = df["label"].value_counts()
    keep = counts[counts >= 2].index
    df = df[df["label"].isin(keep)].copy()
    # basic features
    df["text"] = df["RefNo"].fillna("").apply(clean_text)
    df["amount"] = (df.get("Deposit", 0).fillna(0) - df.get("Withdrawal", 0).fillna(0))
    df["log_amount"] = np.sign(df["amount"]) * np.log1p(np.abs(df["amount"]))
    df["balance"] = df.get("Balance", 0).fillna(0)
    # bins
    df["withdrawal_bin"] = pd.qcut(df["Withdrawal"].fillna(0), q=5, duplicates="drop")
    df["deposit_bin"] = pd.qcut(df["Deposit"].fillna(0), q=5, duplicates="drop")
    df["balance_bin"] = pd.qcut(df["balance"], q=5, duplicates="drop")
    df["large_withdrawal"] = (df["Withdrawal"] > df["Withdrawal"].quantile(0.9)).astype(int)
    df["large_deposit"] = (df["Deposit"] > df["Deposit"].quantile(0.9)).astype(int)
    return df


def train_eval(df: pd.DataFrame):
    df = prepare_dataframe(df)
    train_df, test_df = train_test_split(df, test_size=0.2, stratify=df["label"], random_state=42)
    # refno majority mapping from train
    ref_majority = train_df.groupby("RefNo")["label"].agg(lambda s: s.value_counts().idxmax())
    train_df["ref_majority"] = train_df["RefNo"].map(ref_majority)
    test_df["ref_majority"] = test_df["RefNo"].map(ref_majority)

    # text pipeline
    vectorizer = TfidfVectorizer(max_features=20000, ngram_range=(1, 2))
    vectorizer.fit(train_df["text"])
    svd_components = min(100, len(vectorizer.vocabulary_) - 1 if vectorizer.vocabulary_ else 50)
    svd = TruncatedSVD(n_components=svd_components, random_state=42)
    text_pipe = Pipeline([("tfidf", vectorizer), ("svd", svd)])

    # transform text
    X_train_text = text_pipe.fit_transform(train_df["text"])
    X_test_text = text_pipe.transform(test_df["text"])

    # numeric
    num_cols = ["amount", "log_amount", "balance", "large_withdrawal", "large_deposit"]
    X_train_num = train_df[num_cols].fillna(0).to_numpy()
    X_test_num = test_df[num_cols].fillna(0).to_numpy()

    # categorical one-hot
    cat_cols = ["withdrawal_bin", "deposit_bin", "balance_bin", "ref_majority"]
    ohe = OneHotEncoder(handle_unknown="ignore")
    X_train_cat = ohe.fit_transform(train_df[cat_cols])
    X_test_cat = ohe.transform(test_df[cat_cols])

    # combine sparse matrices
    from scipy.sparse import hstack

    X_train = hstack([X_train_text, X_train_cat, X_train_num])
    X_test = hstack([X_test_text, X_test_cat, X_test_num])

    y_train, y_test = train_df["label"], test_df["label"]

    results = {}

    # LightGBM (sklearn API)
    lgbm = LGBMClassifier(
        n_estimators=500,
        learning_rate=0.1,
        max_depth=-1,
        num_leaves=63,
        subsample=0.9,
        colsample_bytree=0.9,
        random_state=42,
    )
    lgbm.fit(X_train, y_train)
    y_pred = lgbm.predict(X_test)
    results["lightgbm"] = {
        "accuracy": accuracy_score(y_test, y_pred),
        "macro_f1": f1_score(y_test, y_pred, average="macro"),
        "weighted_f1": f1_score(y_test, y_pred, average="weighted"),
        "precision_weighted": precision_score(y_test, y_pred, average="weighted", zero_division=0),
        "recall_weighted": recall_score(y_test, y_pred, average="weighted"),
    }

    # CatBoost (use precomputed features)
    # CatBoostClassifier can consume sparse matrices
    cat_model = CatBoostClassifier(
        iterations=500,
        depth=8,
        learning_rate=0.1,
        loss_function="MultiClass",
        random_seed=42,
        verbose=False,
    )
    train_pool = Pool(X_train, y_train)
    test_pool = Pool(X_test, y_test)
    cat_model.fit(train_pool)
    cat_pred = cat_model.predict(test_pool)
    results["catboost"] = {
        "accuracy": accuracy_score(y_test, cat_pred),
        "macro_f1": f1_score(y_test, cat_pred, average="macro"),
        "weighted_f1": f1_score(y_test, cat_pred, average="weighted"),
        "precision_weighted": precision_score(y_test, cat_pred, average="weighted", zero_division=0),
        "recall_weighted": recall_score(y_test, cat_pred, average="weighted"),
    }

    return results


if __name__ == "__main__":
    df = pd.read_csv(DATA, encoding="utf-8-sig")
    res = train_eval(df)
    print(res)

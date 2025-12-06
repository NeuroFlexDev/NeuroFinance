"""
Group-based evaluation to reduce leakage by RefNo.
- GroupKFold on RefNo to avoid same RefNo in train/test.
- Two settings: (A) full features with p(class|RefNo); (B) no p(class|RefNo) and no text from RefNo (numeric only) to see upper bound without ID leakage.
Metrics: accuracy, macro_f1, weighted_f1, precision_weighted, recall_weighted (averaged across folds).
"""
import re
from pathlib import Path
import numpy as np
import pandas as pd
from sklearn.model_selection import StratifiedGroupKFold
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.decomposition import TruncatedSVD
from sklearn.preprocessing import OneHotEncoder
from sklearn.metrics import accuracy_score, f1_score, precision_score, recall_score
from lightgbm import LGBMClassifier
from catboost import CatBoostClassifier, Pool
from scipy.sparse import hstack

DATA = Path("ci_data.csv")


def clean_text(text: str) -> str:
    noise_pattern = r"""(\d{1,2}[./-]\d{1,2}[./-]\d{2,4})|(\*{0,2}\d{4,6})|(USD|EUR|RUB|KZT|KGS|GBP)|([A-Z]{2}\d{6,})|(\d{6,})"""
    text = text or ""
    text = re.sub(noise_pattern, " ", text, flags=re.IGNORECASE)
    text = re.sub(r"[^\w\sа-яА-ЯёЁ]+", " ", text)
    text = re.sub(r"\s+", " ", text).strip().lower()
    return text


def prep_df(df: pd.DataFrame):
    label_col = "Category" if "Category" in df.columns else "Категория"
    df = df.copy().rename(columns={label_col: "label"})
    counts = df["label"].value_counts()
    keep = counts[counts >= 2].index
    df = df[df["label"].isin(keep)].copy()
    df["text"] = df["RefNo"].fillna("").apply(clean_text)
    df["amount"] = (df.get("Deposit", 0).fillna(0) - df.get("Withdrawal", 0).fillna(0))
    df["log_amount"] = np.sign(df["amount"]) * np.log1p(np.abs(df["amount"]))
    df["balance"] = df.get("Balance", 0).fillna(0)
    df["withdrawal_bin"] = pd.qcut(df["Withdrawal"].fillna(0), q=5, duplicates="drop")
    df["deposit_bin"] = pd.qcut(df["Deposit"].fillna(0), q=5, duplicates="drop")
    df["balance_bin"] = pd.qcut(df["balance"], q=5, duplicates="drop")
    df["large_withdrawal"] = (df["Withdrawal"] > df["Withdrawal"].quantile(0.9)).astype(int)
    df["large_deposit"] = (df["Deposit"] > df["Deposit"].quantile(0.9)).astype(int)
    return df


def get_metrics(y_true, y_pred):
    return dict(
        accuracy=accuracy_score(y_true, y_pred),
        macro_f1=f1_score(y_true, y_pred, average="macro"),
        weighted_f1=f1_score(y_true, y_pred, average="weighted"),
        precision_weighted=precision_score(y_true, y_pred, average="weighted", zero_division=0),
        recall_weighted=recall_score(y_true, y_pred, average="weighted"),
    )


def run_fold(train_df, test_df, use_ref_rule=True, use_text=True):
    # mapping p(class|RefNo)
    ref_majority = train_df.groupby("RefNo")["label"].agg(lambda s: s.value_counts().idxmax()) if use_ref_rule else None
    for df_part in (train_df, test_df):
        df_part["ref_majority"] = df_part["RefNo"].map(ref_majority) if use_ref_rule else None
    # text block
    if use_text:
        vectorizer = TfidfVectorizer(max_features=20000, ngram_range=(1, 2))
        X_train_text = vectorizer.fit_transform(train_df["text"])
        X_test_text = vectorizer.transform(test_df["text"])
        svd_components = min(100, len(vectorizer.vocabulary_) - 1 if vectorizer.vocabulary_ else 50)
        svd = TruncatedSVD(n_components=svd_components, random_state=42)
        X_train_text = svd.fit_transform(X_train_text)
        X_test_text = svd.transform(X_test_text)
    else:
        from scipy.sparse import csr_matrix
        X_train_text = csr_matrix((len(train_df), 1))
        X_test_text = csr_matrix((len(test_df), 1))

    # numeric + flags
    num_cols = ["amount", "log_amount", "balance", "large_withdrawal", "large_deposit"]
    X_train_num = train_df[num_cols].fillna(0).to_numpy()
    X_test_num = test_df[num_cols].fillna(0).to_numpy()

    # categorical bins/ref
    cat_cols = ["withdrawal_bin", "deposit_bin", "balance_bin"] + (["ref_majority"] if use_ref_rule else [])
    ohe = OneHotEncoder(handle_unknown="ignore")
    X_train_cat = ohe.fit_transform(train_df[cat_cols])
    X_test_cat = ohe.transform(test_df[cat_cols])

    X_train = hstack([X_train_text, X_train_cat, X_train_num])
    X_test = hstack([X_test_text, X_test_cat, X_test_num])
    y_train, y_test = train_df["label"], test_df["label"]

    # CatBoost на готовых фичах (dense+categorical уже закодированы)
    cat_model = CatBoostClassifier(
        iterations=300,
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
    cat_metrics = get_metrics(y_test, cat_pred)

    # LightGBM
    lgbm = LGBMClassifier(
        n_estimators=200,
        learning_rate=0.1,
        max_depth=-1,
        num_leaves=63,
        subsample=0.9,
        colsample_bytree=0.9,
        random_state=42,
        verbosity=-1,
        force_col_wise=True,
    )
    lgbm.fit(X_train, y_train)
    lgb_pred = lgbm.predict(X_test)
    lgb_metrics = get_metrics(y_test, lgb_pred)

    return cat_metrics, lgb_metrics


if __name__ == "__main__":
    df = pd.read_csv(DATA, encoding="utf-8-sig")
    df = prep_df(df)
    groups = df["RefNo"].fillna("NA")
    y = df["label"]
    cv = StratifiedGroupKFold(n_splits=5, shuffle=True, random_state=42)

    cat_with, lgb_with, cat_no, lgb_no = [], [], [], []
    from scipy.sparse import hstack

    for train_idx, test_idx in cv.split(df, y, groups):
        train_df = df.iloc[train_idx].copy()
        test_df = df.iloc[test_idx].copy()
        cat_m, lgb_m = run_fold(train_df, test_df, use_ref_rule=True, use_text=True)
        cat_with.append(cat_m); lgb_with.append(lgb_m)
        cat_m2, lgb_m2 = run_fold(train_df, test_df, use_ref_rule=False, use_text=False)
        cat_no.append(cat_m2); lgb_no.append(lgb_m2)

    def avg(metrics_list):
        keys = metrics_list[0].keys()
        return {k: float(np.mean([m[k] for m in metrics_list])) for k in keys}

    print("CatBoost (group CV, with RefNo/text)", avg(cat_with))
    print("LightGBM (group CV, with RefNo/text)", avg(lgb_with))
    print("CatBoost (group CV, no RefNo/text)", avg(cat_no))
    print("LightGBM (group CV, no RefNo/text)", avg(lgb_no))

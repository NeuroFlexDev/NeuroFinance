import os
import pickle
from pathlib import Path
from typing import Dict, List, Optional

import numpy as np
import pandas as pd
from catboost import CatBoostClassifier
from sklearn.decomposition import TruncatedSVD
from sklearn.feature_extraction.text import TfidfVectorizer

from ..models.transaction import Transaction

# путь до корня репо (поднимаемся из backend/app/services -> backend/app -> backend -> repo_root)
REPO_ROOT = Path(__file__).resolve().parents[3]
BUNDLE_PATH = REPO_ROOT / "artifacts" / "catboost_bundle.pkl"
DATA_PATH = REPO_ROOT / "ci_data.csv"


class ModelBundle:
    def __init__(self, model, vectorizer, svd):
        self.model = model
        self.vectorizer = vectorizer
        self.svd = svd

    def save(self, path: Path) -> None:
        path.parent.mkdir(parents=True, exist_ok=True)
        with open(path, "wb") as f:
            pickle.dump(self, f)

    @staticmethod
    def load(path: Path) -> "ModelBundle":
        with open(path, "rb") as f:
            return pickle.load(f)


def _prep_dataframe(transactions: List[Transaction]) -> pd.DataFrame:
    df = pd.DataFrame(
        [
            {
                "Category": tx.category or "",
                "RefNo": tx.ref_no or "",
                "Withdrawal": tx.withdrawal or 0.0,
                "Deposit": tx.deposit or 0.0,
                "Balance": tx.balance or 0.0,
                "Description": tx.description or "",
            }
            for tx in transactions
        ]
    )
    return df


def _prep_static_df() -> Optional[pd.DataFrame]:
    if not DATA_PATH.exists():
        return None
    df = pd.read_csv(DATA_PATH, encoding="utf-8-sig")
    label_col = "Category" if "Category" in df.columns else "Категория"
    df = df.rename(columns={label_col: "Category"})
    return df


def _feature_matrix(df: pd.DataFrame, vectorizer: TfidfVectorizer, svd: TruncatedSVD, fit: bool = False):
    if "Description" in df.columns and not df["Description"].isnull().all():
        text = df["Description"]
    elif "RefNo" in df.columns:
        text = df["RefNo"]
    else:
        text = pd.Series([""] * len(df))
    text = text.fillna("").astype(str)
    text = text.str.replace(r"[^\w\sа-яА-ЯёЁ]+", " ", regex=True).str.replace(r"\s+", " ", regex=True).str.lower()
    if fit:
        tfidf = vectorizer.fit_transform(text)
        text_dense = svd.fit_transform(tfidf)
    else:
        tfidf = vectorizer.transform(text)
        text_dense = svd.transform(tfidf)
    amount = (df.get("Deposit", 0).fillna(0) - df.get("Withdrawal", 0).fillna(0)).to_numpy().reshape(-1, 1)
    log_amount = (np.sign(amount) * np.log1p(np.abs(amount))).reshape(-1, 1)
    balance = df.get("Balance", 0).fillna(0).to_numpy().reshape(-1, 1)
    X = np.hstack([text_dense, amount, log_amount, balance])
    return X


def _train_bundle() -> Optional[ModelBundle]:
    df = _prep_static_df()
    if df is None or df.empty:
        return None
    df = df.dropna(subset=["Category"]).reset_index(drop=True)
    vectorizer = TfidfVectorizer(max_features=20000, ngram_range=(1, 2))
    svd = TruncatedSVD(n_components=80, random_state=42)
    X = _feature_matrix(df, vectorizer, svd, fit=True)
    y = df["Category"].astype(str).to_numpy()
    model = CatBoostClassifier(
        iterations=200,
        depth=8,
        learning_rate=0.1,
        loss_function="MultiClass",
        random_seed=42,
        verbose=False,
    )
    model.fit(X, y)
    bundle = ModelBundle(model, vectorizer, svd)
    bundle.save(BUNDLE_PATH)
    return bundle


def _load_bundle() -> Optional[ModelBundle]:
    if BUNDLE_PATH.exists():
        try:
            return ModelBundle.load(BUNDLE_PATH)
        except Exception:
            pass
    return _train_bundle()


_BUNDLE = None


def predict_batch(
    transactions: List[Transaction],
    model: str = "catboost",
    threshold: float = 0.5,
) -> List[Dict[str, Optional[float]]]:
    """
    Реальный инференс CatBoost (TF-IDF RefNo/Description + суммы/баланс).
    Если артефакт отсутствует — обучается на ci_data.csv и кэшируется в artifacts/catboost_bundle.pkl.
    """
    global _BUNDLE
    if _BUNDLE is None:
        _BUNDLE = _load_bundle()
    if _BUNDLE is None:
        # fallback если нет данных
        return [{"category": "uncategorized", "confidence": 0.4, "needs_review": True} for _ in transactions]

    df = _prep_dataframe(transactions)
    X = _feature_matrix(df, _BUNDLE.vectorizer, _BUNDLE.svd, fit=False)
    proba = _BUNDLE.model.predict_proba(X)
    labels = _BUNDLE.model.classes_

    results = []
    for p in proba:
        best_idx = int(np.argmax(p))
        category = labels[best_idx]
        confidence = float(p[best_idx])
        needs_review = confidence < threshold
        results.append({"category": category, "confidence": confidence, "needs_review": needs_review})
    return results

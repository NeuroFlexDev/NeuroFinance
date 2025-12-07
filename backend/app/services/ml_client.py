import json
from pathlib import Path
from typing import Dict, List, Optional

import numpy as np
import pandas as pd
from catboost import CatBoostClassifier
from sklearn.decomposition import TruncatedSVD
from sklearn.feature_extraction.text import TfidfVectorizer

from ..models.transaction import Transaction
from .ml_bundle import ModelBundle

# путь до корня репо (поднимаемся из backend/app/services -> backend/app -> backend -> repo_root)
REPO_ROOT = Path(__file__).resolve().parents[3]
DATA_PATH = REPO_ROOT / "ci_data.csv"
MODELS_DIR = REPO_ROOT / "artifacts" / "models"
REGISTRY_PATH = MODELS_DIR / "registry.json"

MODELS_DIR.mkdir(parents=True, exist_ok=True)


def _normalize_path(path_value: str) -> str:
    path = Path(path_value)
    if not path.is_absolute():
        path = MODELS_DIR / path
    return str(path)


def _load_registry() -> (List[str], Dict[str, dict]):
    if not REGISTRY_PATH.exists():
        return [], {}
    with open(REGISTRY_PATH, "r", encoding="utf-8") as f:
        data = json.load(f)
    order: List[str] = []
    registry: Dict[str, dict] = {}
    for entry in data:
        entry = dict(entry)
        entry_id = entry["id"]
        entry["path"] = _normalize_path(entry.get("path") or f"{entry_id}.pkl")
        order.append(entry_id)
        registry[entry_id] = entry
    return order, registry


_MODEL_ORDER, _MODEL_REGISTRY = _load_registry()
_DEFAULT_MODEL_ID = _MODEL_ORDER[0] if _MODEL_ORDER else None
_BUNDLE_CACHE: Dict[str, ModelBundle] = {}


def _save_registry() -> None:
    payload = []
    for model_id in _MODEL_ORDER:
        entry = dict(_MODEL_REGISTRY[model_id])
        path = Path(entry["path"])
        try:
            entry["path"] = path.name if path.is_absolute() and MODELS_DIR in path.parents else str(path)
        except Exception:
            entry["path"] = str(path)
        payload.append(entry)
    with open(REGISTRY_PATH, "w", encoding="utf-8") as f:
        json.dump(payload, f, indent=2, ensure_ascii=False)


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


def _train_fallback_bundle() -> Optional[ModelBundle]:
    df = _prep_static_df()
    if df is None or df.empty:
        return None
    df = df.dropna(subset=["Category"]).reset_index(drop=True)
    vectorizer = TfidfVectorizer(max_features=20000, ngram_range=(1, 2))
    svd = TruncatedSVD(n_components=80, random_state=42)
    X = _feature_matrix(df, vectorizer, svd, fit=True)
    y = df["Category"].astype(str).to_numpy()
    model = CatBoostClassifier(
        iterations=160,
        depth=7,
        learning_rate=0.1,
        loss_function="MultiClass",
        random_seed=42,
        verbose=False,
    )
    model.fit(X, y)
    meta = {
        "id": "catboost_default",
        "name": "CatBoost (авто)",
        "description": "Fallback модель CatBoost, обученная на локальном датасете.",
        "type": "catboost",
        "path": str(MODELS_DIR / "catboost_default.pkl"),
        "default_threshold": 0.5,
        "metrics": {},
    }
    bundle = ModelBundle(model, vectorizer, svd, meta=meta)
    bundle.save(Path(meta["path"]))
    return bundle


def _ensure_default_model() -> None:
    global _DEFAULT_MODEL_ID
    if _MODEL_ORDER:
        return
    bundle = _train_fallback_bundle()
    if bundle is None:
        return
    meta = dict(bundle.meta)
    model_id = meta["id"]
    _MODEL_ORDER.append(model_id)
    _MODEL_REGISTRY[model_id] = meta
    _DEFAULT_MODEL_ID = model_id
    _save_registry()


def _load_bundle(model_id: str) -> Optional[ModelBundle]:
    if model_id in _BUNDLE_CACHE:
        return _BUNDLE_CACHE[model_id]
    entry = _MODEL_REGISTRY.get(model_id)
    if not entry:
        return None
    path = Path(entry["path"])
    if not path.exists():
        return None
    bundle = ModelBundle.load(path)
    if not bundle.meta:
        bundle.meta = entry
    _BUNDLE_CACHE[model_id] = bundle
    return bundle


def list_models() -> List[dict]:
    _ensure_default_model()
    return [
        {
            "id": model_id,
            "name": _MODEL_REGISTRY[model_id].get("name", model_id),
            "description": _MODEL_REGISTRY[model_id].get("description", ""),
            "type": _MODEL_REGISTRY[model_id].get("type", "catboost"),
            "default_threshold": _MODEL_REGISTRY[model_id].get("default_threshold", 0.5),
            "metrics": _MODEL_REGISTRY[model_id].get("metrics", {}),
        }
        for model_id in _MODEL_ORDER
    ]


def get_default_model_id() -> Optional[str]:
    _ensure_default_model()
    return _DEFAULT_MODEL_ID or (_MODEL_ORDER[0] if _MODEL_ORDER else None)


def predict_batch(
    transactions: List[Transaction],
    model: Optional[str] = None,
    threshold: Optional[float] = None,
) -> List[Dict[str, Optional[float]]]:
    """
    Инференс выбранной модели (CatBoost/LightGBM и т.д.), обученной оффлайн и хранящейся в artifacts/models.
    Если моделей нет — автоматически обучается fallback CatBoost на ci_data.csv.
    """
    _ensure_default_model()
    if not _MODEL_ORDER:
        return [{"category": "uncategorized", "confidence": 0.4, "needs_review": True} for _ in transactions]

    model_id = model or get_default_model_id()
    if model_id not in _MODEL_REGISTRY:
        raise ValueError(f"Unknown model '{model_id}'")

    bundle = _load_bundle(model_id)
    if bundle is None:
        raise ValueError(f"Artifacts for model '{model_id}' not found")

    df = _prep_dataframe(transactions)
    X = _feature_matrix(df, bundle.vectorizer, bundle.svd, fit=False)
    try:
        proba = bundle.model.predict_proba(X)
    except AttributeError:
        # некоторые модели (например, CatBoost с predict) возвращают shape (n_samples, n_classes)
        proba = bundle.model.predict(X, prediction_type="Probability")
    labels = getattr(bundle.model, "classes_", None)
    if labels is None:
        labels = sorted({tx.category for tx in transactions if tx.category})
        labels = np.array(labels)

    use_threshold = threshold
    if use_threshold is None:
        use_threshold = _MODEL_REGISTRY[model_id].get("default_threshold", 0.5)

    results = []
    for probs in proba:
        best_idx = int(np.argmax(probs))
        category = labels[best_idx] if len(labels) > best_idx else str(best_idx)
        confidence = float(probs[best_idx])
        needs_review = confidence < use_threshold
        results.append(
            {
                "category": category,
                "confidence": confidence,
                "needs_review": needs_review,
                "model": model_id,
            }
        )
    return results

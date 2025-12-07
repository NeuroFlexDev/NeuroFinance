"""
Скрипт для обучения нескольких вариантов моделей классификации транзакций.
Запускается из корня репозитория:

PYTHONPATH=. python ml/train_model_variants.py

Результат: артефакты в artifacts/models/*.pkl и обновлённый registry.json.
"""

import json
from pathlib import Path

import numpy as np
import pandas as pd
from catboost import CatBoostClassifier
from lightgbm import LGBMClassifier
from sklearn.decomposition import TruncatedSVD
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.metrics import accuracy_score, f1_score
from sklearn.utils.class_weight import compute_class_weight

from backend.app.services.ml_bundle import ModelBundle

REPO_ROOT = Path(__file__).resolve().parents[1]
DATA_PATH = REPO_ROOT / "ci_data.csv"
MODELS_DIR = REPO_ROOT / "artifacts" / "models"
REGISTRY_PATH = MODELS_DIR / "registry.json"
MODELS_DIR.mkdir(parents=True, exist_ok=True)


def load_dataset() -> pd.DataFrame:
    if not DATA_PATH.exists():
        raise FileNotFoundError(f"Не найден датасет {DATA_PATH}")
    df = pd.read_csv(DATA_PATH, encoding="utf-8-sig")
    label_col = "Category" if "Category" in df.columns else "Категория"
    df = df.rename(columns={label_col: "Category"})
    df = df.dropna(subset=["Category"]).reset_index(drop=True)
    return df


def clean_text(series: pd.Series) -> pd.Series:
    text = series.fillna("").astype(str)
    text = text.str.replace(r"[^\w\sа-яА-ЯёЁ]+", " ", regex=True).str.replace(r"\s+", " ", regex=True).str.lower()
    return text


def build_features(df: pd.DataFrame, vectorizer: TfidfVectorizer, svd: TruncatedSVD, fit: bool = False):
    if "Description" in df.columns and not df["Description"].isnull().all():
        text = df["Description"]
    elif "RefNo" in df.columns:
        text = df["RefNo"]
    else:
        text = pd.Series([""] * len(df))
    text = clean_text(text)
    if fit:
        tfidf = vectorizer.fit_transform(text)
        dense = svd.fit_transform(tfidf)
    else:
        tfidf = vectorizer.transform(text)
        dense = svd.transform(tfidf)
    amount = (df.get("Deposit", 0).fillna(0) - df.get("Withdrawal", 0).fillna(0)).to_numpy().reshape(-1, 1)
    log_amount = (np.sign(amount) * np.log1p(np.abs(amount))).reshape(-1, 1)
    balance = df.get("Balance", 0).fillna(0).to_numpy().reshape(-1, 1)
    X = np.hstack([dense, amount, log_amount, balance])
    return X


CONFIGS = [
    {
        "id": "catboost_standard",
        "name": "CatBoost — стандарт",
        "description": "CatBoost 300 деревьев, tf-idf + суммы/баланс.",
        "type": "catboost",
        "params": {"iterations": 300, "depth": 8, "learning_rate": 0.08, "loss_function": "MultiClass", "verbose": False},
        "default_threshold": 0.55,
    },
    {
        "id": "catboost_cost_sensitive",
        "name": "CatBoost — cost-sensitive",
        "description": "CatBoost с balance-weighting для редких категорий.",
        "type": "catboost",
        "params": {"iterations": 220, "depth": 7, "learning_rate": 0.07, "loss_function": "MultiClass", "verbose": False},
        "default_threshold": 0.6,
        "use_class_weights": True,
    },
    {
        "id": "lightgbm_tfidf",
        "name": "LightGBM tf-idf",
        "description": "Лёгкая LightGBM с tf-idf признаками и балансировкой.",
        "type": "lightgbm",
        "params": {"n_estimators": 280, "learning_rate": 0.06, "num_leaves": 48, "class_weight": "balanced"},
        "default_threshold": 0.5,
    },
]


def train_and_save(df: pd.DataFrame, cfg: dict) -> dict:
    vectorizer = TfidfVectorizer(max_features=20000, ngram_range=(1, 2))
    svd = TruncatedSVD(n_components=100, random_state=42)
    X = build_features(df, vectorizer, svd, fit=True)
    y = df["Category"].astype(str).to_numpy()

    model = None
    sample_weight = None
    if cfg["type"] == "catboost":
        model = CatBoostClassifier(
            **cfg["params"],
            random_seed=42,
        )
        if cfg.get("use_class_weights"):
            classes = np.unique(y)
            weights = compute_class_weight("balanced", classes=classes, y=y)
            weight_map = dict(zip(classes, weights))
            sample_weight = np.array([weight_map[val] for val in y])
        model.fit(X, y, sample_weight=sample_weight)
    elif cfg["type"] == "lightgbm":
        model = LGBMClassifier(**cfg["params"])
        model.fit(X, y)
    else:
        raise ValueError(f"Unsupported model type {cfg['type']}")

    preds = model.predict(X)
    if isinstance(preds, np.ndarray) and preds.ndim > 1:
        preds = preds.argmax(axis=1)
    preds = np.array(preds).astype(str)
    acc = float(accuracy_score(y, preds))
    macro = float(f1_score(y, preds, average="macro"))

    bundle = ModelBundle(model, vectorizer, svd, meta=cfg)
    bundle_path = MODELS_DIR / f"{cfg['id']}.pkl"
    bundle.save(bundle_path)

    meta = {
        "id": cfg["id"],
        "name": cfg["name"],
        "description": cfg.get("description", ""),
        "type": cfg["type"],
        "path": f"{cfg['id']}.pkl",
        "default_threshold": cfg.get("default_threshold", 0.5),
        "metrics": {"accuracy": acc, "macro_f1": macro},
    }
    return meta


def main():
    df = load_dataset()
    registry = []
    for cfg in CONFIGS:
        meta = train_and_save(df, cfg)
        registry.append(meta)
        print(f"✔ Trained {cfg['id']} — acc={meta['metrics']['accuracy']:.3f}")

    with open(REGISTRY_PATH, "w", encoding="utf-8") as f:
        json.dump(registry, f, indent=2, ensure_ascii=False)
    print(f"Registry saved to {REGISTRY_PATH}")


if __name__ == "__main__":
    main()

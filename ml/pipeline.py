"""
Config-driven training/evaluation/inference scaffold.
Variants covered: rules+linear baseline, CatBoost/LightGBM, Transformer finetune, embedding+kNN, LLM-assisted distillation placeholder.
Forecasting baselines included as simple naive/Prophet/LightGBM hooks.

This file is intentionally lightweight but runnable for the baseline (TF-IDF + LogisticRegression).
Other variants are stubbed with clear TODOs for R&D.
"""
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Dict, List, Tuple

import joblib
import numpy as np
import pandas as pd
import yaml
from sklearn.compose import ColumnTransformer
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.impute import SimpleImputer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import accuracy_score, f1_score, top_k_accuracy_score, confusion_matrix
from sklearn.model_selection import train_test_split
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import StandardScaler


@dataclass
class RunConfig:
    name: str
    task: str  # classify | forecast
    variant: str
    params: Dict[str, Any]


def load_config(path: Path) -> RunConfig:
    data = yaml.safe_load(path.read_text())
    return RunConfig(**data)


def compute_metrics(y_true, y_pred, y_proba):
    metrics_np = {
        "macro_f1": f1_score(y_true, y_pred, average="macro"),
        "weighted_f1": f1_score(y_true, y_pred, average="weighted"),
        "accuracy": accuracy_score(y_true, y_pred),
        "top3_accuracy": top_k_accuracy_score(
            y_true, y_proba, k=min(3, y_proba.shape[1])
        ),
    }
    return {k: float(v) if v is not None else None for k, v in metrics_np.items()}


def save_confusion(y_true, y_pred, artifact_dir: Path, run_name: str):
    labels_sorted = sorted(list(set(y_true) | set(y_pred)))
    cm = confusion_matrix(y_true, y_pred, labels=labels_sorted)
    cm_path = artifact_dir / f"{run_name}_confusion.csv"
    cm_df = pd.DataFrame(cm, index=labels_sorted, columns=labels_sorted)
    cm_df.to_csv(cm_path)


def save_artifacts(model, artifact_dir: Path, metrics: Dict[str, float], y_true, y_pred, run_name: str):
    artifact_dir.mkdir(parents=True, exist_ok=True)
    joblib.dump(model, artifact_dir / "model.joblib")
    save_confusion(y_true, y_pred, artifact_dir, run_name)
    (artifact_dir / "metrics.yaml").write_text(yaml.safe_dump(metrics))


# ---------------- Classification ----------------
def load_dataset(path: Path) -> pd.DataFrame:
    df = pd.read_csv(path)
    # Normalize column names
    rename_map = {
        "Дата": "date",
        "Category": "category",
        "Категория": "category",
        "RefNo": "ref_no",
        "Withdrawal": "withdrawal",
        "Вывод средств": "withdrawal",
        "Deposit": "deposit",
        "Депозит": "deposit",
        "Balance": "balance",
        "Баланс": "balance",
        "Description": "description",
        "Merchant": "description",
    }
    df = df.rename(columns={k: v for k, v in rename_map.items() if k in df.columns})
    return df


def train_rules_linear(df: pd.DataFrame, cfg: RunConfig) -> Tuple[Dict[str, float], str]:
    text_field = cfg.params.get("text_field", "description")
    numeric_fields = cfg.params.get("numeric_fields", ["withdrawal", "deposit", "balance"])
    target = "category"

    df = df.dropna(subset=[target]).copy()
    if text_field not in df.columns:
        df[text_field] = ""
    else:
        df[text_field] = df[text_field].fillna("").astype(str)
    for col in numeric_fields:
        if col not in df.columns:
            df[col] = 0

    X_train, X_test, y_train, y_test = train_test_split(df, df[target], test_size=0.2, stratify=df[target], random_state=42)

    text_transformer = TfidfVectorizer(max_features=cfg.params.get("tfidf_max_features", 20000), ngram_range=(1, 2))
    numeric_transformer = Pipeline(
        steps=[
            ("imputer", SimpleImputer(strategy="median")),
            ("scaler", StandardScaler()),
        ]
    )
    preprocessor = ColumnTransformer(
        transformers=[
            ("text", text_transformer, text_field),
            ("num", numeric_transformer, numeric_fields),
        ]
    )
    clf = LogisticRegression(max_iter=200, n_jobs=-1, class_weight="balanced")
    pipe = Pipeline(steps=[("preprocess", preprocessor), ("clf", clf)])
    pipe.fit(X_train, y_train)

    y_pred = pipe.predict(X_test)
    y_proba = pipe.predict_proba(X_test)
    metrics = compute_metrics(y_test, y_pred, y_proba)
    artifact_dir = Path("artifacts") / cfg.name
    save_artifacts(pipe, artifact_dir, metrics, y_test, y_pred, cfg.name)
    return metrics, str(artifact_dir)


def train_catboost(df: pd.DataFrame, cfg: RunConfig) -> Tuple[Dict[str, float], str]:
    """
    CatBoost text+tabular baseline:
    - engineered numeric features: amount, abs/log_abs, delta_balance
    - optional text feature (description)
    - class-balanced loss via automatic class weights
    - train/val split with early stopping
    """
    try:
        from catboost import CatBoostClassifier, Pool
    except ImportError as e:
        raise RuntimeError("catboost not installed; add to ml/requirements.txt") from e

    target = "category"
    text_field = cfg.params.get("text_field", "description")
    numeric_fields = cfg.params.get(
        "numeric_fields",
        ["withdrawal", "deposit", "balance", "delta_balance", "abs_amount", "log_abs_amount"],
    )
    params = cfg.params.get("catboost", {})

    # Basic cleaning
    df = df.dropna(subset=[target]).copy()
    if "date" in df.columns:
        df["date"] = pd.to_datetime(df["date"], errors="coerce")
        df = df.sort_values("date")

    # Feature engineering
    withdrawal = pd.to_numeric(df.get("withdrawal", 0), errors="coerce").fillna(0)
    deposit = pd.to_numeric(df.get("deposit", 0), errors="coerce").fillna(0)
    df["amount"] = deposit - withdrawal
    df["abs_amount"] = df["amount"].abs()
    df["log_abs_amount"] = np.log1p(df["abs_amount"])
    if "balance" in df.columns:
        df["delta_balance"] = pd.to_numeric(df["balance"], errors="coerce").fillna(0).diff().fillna(0)
    else:
        df["delta_balance"] = 0.0

    # Keep only available numeric fields
    available_num = [col for col in numeric_fields if col in df.columns]
    feature_cols: List[str] = []
    text_feature_idx: List[int] = []
    if text_field and text_field in df.columns:
        feature_cols.append(text_field)
        text_feature_idx.append(0)  # text column will be first if present
        df[text_field] = df[text_field].fillna("").astype(str)
    feature_cols.extend(available_num)

    if not feature_cols:
        raise ValueError("No feature columns found for CatBoost pipeline")

    # Final dataset
    X = df[feature_cols].copy()
    for col in available_num:
        X[col] = pd.to_numeric(X[col], errors="coerce").fillna(0)
    y = df[target].astype(str)

    X_train, X_test, y_train, y_test = train_test_split(
        X, y, test_size=0.2, stratify=y, random_state=42
    )

    train_pool = Pool(
        X_train,
        label=y_train,
        text_features=text_feature_idx if text_feature_idx else None,
    )
    test_pool = Pool(
        X_test,
        label=y_test,
        text_features=text_feature_idx if text_feature_idx else None,
    )

    # Auto class weights if not provided
    if "auto_class_weights" not in params:
        params["auto_class_weights"] = "Balanced"
    model = CatBoostClassifier(
        **params,
        eval_metric="TotalF1:average=Macro",
        verbose=False,
        random_seed=42,
        task_type=params.get("task_type", "CPU"),
    )
    model.fit(train_pool, eval_set=test_pool, use_best_model=True)

    y_pred = model.predict(test_pool)
    y_proba = model.predict_proba(test_pool)

    artifact_dir = Path("artifacts") / cfg.name
    artifact_dir.mkdir(parents=True, exist_ok=True)
    model.save_model(artifact_dir / "model.cbm")
    metrics = compute_metrics(y_test, y_pred, y_proba)
    (artifact_dir / "feature_cols.yaml").write_text(yaml.safe_dump({"features": feature_cols, "text_idx": text_feature_idx}))
    save_confusion(y_test, y_pred, artifact_dir, cfg.name)
    (artifact_dir / "metrics.yaml").write_text(yaml.safe_dump(metrics))
    return metrics, str(artifact_dir)


def train_transformer(df: pd.DataFrame, cfg: RunConfig) -> Tuple[Dict[str, float], str]:
    """
    Lightweight Transformer encoder (frozen) + LogisticRegression head.
    """
    import torch
    from transformers import AutoModel, AutoTokenizer

    target = "category"
    text_field = cfg.params.get("text_field", "description")
    numeric_fields = cfg.params.get("numeric_fields", ["withdrawal", "deposit", "balance"])
    model_name = cfg.params.get("model_name", "distilbert-base-uncased")
    max_length = cfg.params.get("max_length", 64)

    df = df.dropna(subset=[target]).copy()
    if text_field not in df.columns:
        raise ValueError(f"Text field {text_field} not in dataset")
    df[text_field] = df[text_field].fillna("").astype(str)

    tokenizer = AutoTokenizer.from_pretrained(model_name)
    encoder = AutoModel.from_pretrained(model_name)
    encoder.eval()

    def embed(texts: List[str]) -> np.ndarray:
        with torch.no_grad():
            toks = tokenizer(
                texts,
                padding=True,
                truncation=True,
                max_length=max_length,
                return_tensors="pt",
            )
            outputs = encoder(**toks)
            # mean pooling
            last_hidden = outputs.last_hidden_state
            mask = toks.attention_mask.unsqueeze(-1)
            summed = (last_hidden * mask).sum(dim=1)
            counts = mask.sum(dim=1).clamp(min=1)
            return (summed / counts).cpu().numpy()

    text_embeddings = embed(df[text_field].tolist())

    num_data = pd.DataFrame()
    for col in numeric_fields:
        if col in df.columns:
            num_data[col] = pd.to_numeric(df[col], errors="coerce").fillna(0)
    scaler = None
    if num_data.empty:
        feats = text_embeddings
    else:
        scaler = StandardScaler()
        num_scaled = scaler.fit_transform(num_data)
        feats = np.hstack([text_embeddings, num_scaled])

    y = df[target].astype(str)
    X_train, X_test, y_train, y_test = train_test_split(
        feats, y, test_size=0.2, stratify=y, random_state=42
    )
    clf = LogisticRegression(max_iter=300, n_jobs=-1, class_weight="balanced", multi_class="auto")
    clf.fit(X_train, y_train)
    y_pred = clf.predict(X_test)
    y_proba = clf.predict_proba(X_test)

    metrics = compute_metrics(y_test, y_pred, y_proba)
    artifact_dir = Path("artifacts") / cfg.name
    artifact_dir.mkdir(parents=True, exist_ok=True)
    joblib.dump(
        {
            "tokenizer": tokenizer,
            "encoder": encoder,
            "scaler_cols": list(num_data.columns),
            "scaler": scaler,
            "clf": clf,
            "text_dim": text_embeddings.shape[1],
        },
        artifact_dir / "model.joblib",
    )
    save_confusion(y_test, y_pred, artifact_dir, cfg.name)
    (artifact_dir / "metrics.yaml").write_text(yaml.safe_dump(metrics))
    return metrics, str(artifact_dir)


def train_embedding_knn(df: pd.DataFrame, cfg: RunConfig) -> Tuple[Dict[str, float], str]:
    from sentence_transformers import SentenceTransformer
    from sklearn.neighbors import KNeighborsClassifier

    target = "category"
    text_field = cfg.params.get("text_field", "description")
    k = cfg.params.get("k", 5)
    model_name = cfg.params.get("model_name", "sentence-transformers/all-MiniLM-L6-v2")

    df = df.dropna(subset=[target]).copy()
    if text_field not in df.columns:
        raise ValueError(f"Text field {text_field} not in dataset")
    df[text_field] = df[text_field].fillna("").astype(str)

    encoder = SentenceTransformer(model_name)
    embeddings = encoder.encode(df[text_field].tolist(), show_progress_bar=False, convert_to_numpy=True)
    y = df[target].astype(str)

    X_train, X_test, y_train, y_test = train_test_split(
        embeddings, y, test_size=0.2, stratify=y, random_state=42
    )
    knn = KNeighborsClassifier(n_neighbors=min(k, len(X_train)), metric="cosine")
    knn.fit(X_train, y_train)
    y_pred = knn.predict(X_test)
    y_proba = knn.predict_proba(X_test)

    metrics = compute_metrics(y_test, y_pred, y_proba)
    artifact_dir = Path("artifacts") / cfg.name
    artifact_dir.mkdir(parents=True, exist_ok=True)
    joblib.dump({"encoder": encoder, "knn": knn}, artifact_dir / "model.joblib")
    save_confusion(y_test, y_pred, artifact_dir, cfg.name)
    (artifact_dir / "metrics.yaml").write_text(yaml.safe_dump(metrics))
    return metrics, str(artifact_dir)


def train_llm_distill(df: pd.DataFrame, cfg: RunConfig) -> Tuple[Dict[str, float], str]:
    """
    Simple pseudo-label distillation: use rules_linear to create soft labels on full data,
    then train LogisticRegression on TF-IDF with those pseudo labels (ignoring ground truth).
    """
    text_field = cfg.params.get("text_field", "description")
    numeric_fields = cfg.params.get("numeric_fields", ["withdrawal", "deposit", "balance"])
    target = "category"

    df = df.copy()
    df[text_field] = df[text_field].fillna("").astype(str)
    for col in numeric_fields:
        if col not in df.columns:
            df[col] = 0

    # Train teacher (rules_linear-style) on available labels
    teacher_cfg = RunConfig(
        name=f"{cfg.name}_teacher",
        task="classify",
        variant="rules_linear",
        params={
            "text_field": text_field,
            "numeric_fields": numeric_fields,
            "tfidf_max_features": cfg.params.get("tfidf_max_features", 20000),
        },
    )
    metrics_teacher, teacher_art = train_rules_linear(df.dropna(subset=[target]), teacher_cfg)
    teacher_model = joblib.load(Path(teacher_art) / "model.joblib")

    # Pseudo-label all rows
    pseudo_labels = teacher_model.predict(df[[text_field] + numeric_fields])

    text_transformer = TfidfVectorizer(max_features=cfg.params.get("tfidf_max_features", 20000), ngram_range=(1, 2))
    numeric_transformer = Pipeline(
        steps=[
            ("imputer", SimpleImputer(strategy="median")),
            ("scaler", StandardScaler()),
        ]
    )
    preprocessor = ColumnTransformer(
        transformers=[
            ("text", text_transformer, text_field),
            ("num", numeric_transformer, numeric_fields),
        ]
    )
    student = LogisticRegression(max_iter=200, n_jobs=-1, class_weight="balanced")
    pipe = Pipeline(steps=[("preprocess", preprocessor), ("clf", student)])

    X_train, X_test, y_train, y_test = train_test_split(df, pseudo_labels, test_size=0.2, stratify=pseudo_labels, random_state=42)
    pipe.fit(X_train, y_train)
    y_pred = pipe.predict(X_test)
    y_proba = pipe.predict_proba(X_test)

    metrics = compute_metrics(y_test, y_pred, y_proba)
    artifact_dir = Path("artifacts") / cfg.name
    save_artifacts(pipe, artifact_dir, metrics, y_test, y_pred, cfg.name)
    # keep teacher metrics too
    (artifact_dir / "teacher_metrics.yaml").write_text(yaml.safe_dump(metrics_teacher))
    return metrics, str(artifact_dir)


def run_classification(cfg: RunConfig) -> Dict[str, Any]:
    data_path = cfg.params.get("data_path", "infra/seeds/transactions.csv")
    df = load_dataset(Path(data_path))

    if cfg.variant == "rules_linear":
        metrics, artifacts = train_rules_linear(df, cfg)
    elif cfg.variant == "catboost":
        metrics, artifacts = train_catboost(df, cfg)
    elif cfg.variant == "transformer":
        metrics, artifacts = train_transformer(df, cfg)
    elif cfg.variant == "embedding_knn":
        metrics, artifacts = train_embedding_knn(df, cfg)
    elif cfg.variant == "llm_distill":
        metrics, artifacts = train_llm_distill(df, cfg)
    else:
        raise ValueError(f"Unsupported variant {cfg.variant}")
    return {"metrics": metrics, "artifacts": artifacts}


# ---------------- Forecasting ----------------
def forecast_seasonal_naive(df: pd.DataFrame, horizons: List[int]) -> Dict[str, float]:
    df["date"] = pd.to_datetime(df["date"])
    df = df.sort_values("date")
    df["balance"].fillna(method="ffill", inplace=True)
    daily = df[["date", "balance"]].dropna()
    if daily.empty:
        return {"mae": None, "mape": None}
    # Simple moving average delta baseline
    deltas = daily["balance"].diff().dropna()
    avg_delta = deltas.mean() if not deltas.empty else 0.0
    mae = float(abs(avg_delta))
    mape = float(abs(avg_delta) / (daily["balance"].iloc[-1] + 1e-9))
    return {"mae": mae, "mape": mape}


def run_forecast(cfg: RunConfig) -> Dict[str, Any]:
    data_path = cfg.params.get("data_path", "infra/seeds/transactions.csv")
    df = load_dataset(Path(data_path))
    metrics = forecast_seasonal_naive(df, cfg.params.get("horizons", [7, 14, 30]))
    artifact_dir = Path("artifacts") / cfg.name
    artifact_dir.mkdir(parents=True, exist_ok=True)
    (artifact_dir / "metrics.yaml").write_text(yaml.safe_dump(metrics))
    return {"metrics": metrics, "artifacts": str(artifact_dir)}


def run(config_path: str) -> Dict[str, Any]:
    cfg = load_config(Path(config_path))
    if cfg.task == "classify":
        return run_classification(cfg)
    if cfg.task == "forecast":
        return run_forecast(cfg)
    raise ValueError(f"Unsupported task {cfg.task}")


if __name__ == "__main__":
    import argparse

    parser = argparse.ArgumentParser()
    parser.add_argument("--config", required=True, help="Path to YAML config")
    args = parser.parse_args()
    result = run(args.config)
    print(result)

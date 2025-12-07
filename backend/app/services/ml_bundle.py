import pickle
from pathlib import Path
from typing import Any, Dict, Optional


class ModelBundle:
    """
    Обёртка поверх ML модели + TF-IDF/SVD пайплайна.
    В meta можно прокидывать произвольную информацию о модели.
    """

    def __init__(self, model: Any, vectorizer: Any, svd: Any, meta: Optional[Dict[str, Any]] = None):
        self.model = model
        self.vectorizer = vectorizer
        self.svd = svd
        self.meta = meta or {}

    def save(self, path: Path) -> None:
        path.parent.mkdir(parents=True, exist_ok=True)
        with open(path, "wb") as f:
            pickle.dump(self, f)

    @staticmethod
    def load(path: Path) -> "ModelBundle":
        with open(path, "rb") as f:
            bundle: "ModelBundle" = pickle.load(f)
        if not hasattr(bundle, "meta"):
            bundle.meta = {}
        return bundle

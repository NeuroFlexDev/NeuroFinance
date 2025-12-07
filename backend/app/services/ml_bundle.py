import pickle
import sys
import types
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
        # Старые артефакты ссылались на модуль backend.app.services.ml_bundle.
        # В контейнере модуль называется app.services.ml_bundle, поэтому прокидываем алиас.
        if "backend.app.services.ml_bundle" not in sys.modules:
            backend_pkg = sys.modules.setdefault("backend", types.ModuleType("backend"))
            app_pkg = sys.modules.setdefault("backend.app", types.ModuleType("backend.app"))
            services_pkg = sys.modules.setdefault("backend.app.services", types.ModuleType("backend.app.services"))
            sys.modules["backend.app.services.ml_bundle"] = sys.modules[__name__]
            backend_pkg.app = getattr(backend_pkg, "app", app_pkg)
            backend_pkg.app.services = getattr(backend_pkg.app, "services", services_pkg)
        with open(path, "rb") as f:
            bundle: "ModelBundle" = pickle.load(f)
        if not hasattr(bundle, "meta"):
            bundle.meta = {}
        return bundle

import { useEffect, useMemo, useRef, useState } from "react";
import CustomSelect, { CategorySelect } from "../components/CustomSelect/CustomSelect";
import { createPortal } from "react-dom";
import {
  FiChevronLeft,
  FiChevronRight,
  FiFilePlus,
  FiRotateCcw,
  FiSave,
  FiSliders,
  FiTrash2,
  FiTrendingUp,
  FiUpload,
  FiDownload,
  FiX,
} from "react-icons/fi";

const suggested = [
  "продукты",
  "транспорт",
  "аренда",
  "коммуналка",
  "зарплата",
  "перевод",
  "наличные",
];

const categoryIcon = (c) => {
  const base = { label: "?", color: "#00a758" };
  if (!c) return base;
  const key = c.toLowerCase();
  if (key.includes("food") || key.includes("проду")) return { label: "F", color: "#2bd087" };
  if (key.includes("rent") || key.includes("аренда")) return { label: "R", color: "#f3c300" };
  if (key.includes("transport") || key.includes("taxi")) return { label: "T", color: "#4fb1ff" };
  if (key.includes("salary") || key.includes("salary")) return { label: "S", color: "#7dffc1" };
  if (key.includes("shopping") || key.includes("магаз")) return { label: "S", color: "#ff9f6e" };
  if (key.includes("misc") || key.includes("проч")) return { label: "M", color: "#b0bec5" };
  return base;
};

export default function TransactionsPage({
  page,
  onLabel,
  onPageChange,
  onImport,
  onExport,
}) {
  const [pending, setPending] = useState(null);
  const [search, setSearch] = useState("");
  const [filterCategory, setFilterCategory] = useState("");
  const [sortBy, setSortBy] = useState("date");
  const [sortDir, setSortDir] = useState("desc");
  const [model, setModel] = useState("");
  const [confThreshold, setConfThreshold] = useState(0.5);
  const [running, setRunning] = useState(false);
  const [toast, setToast] = useState(null);
  const [allCategories, setAllCategories] = useState([]);
  const [showImportModal, setShowImportModal] = useState(false);
  const [modelOptions, setModelOptions] = useState([]);
  const [modelsError, setModelsError] = useState("");
  const [importMode, setImportMode] = useState("csv");
  const [importFile, setImportFile] = useState(null);
  const [importLoading, setImportLoading] = useState(false);
  const [importError, setImportError] = useState("");
  const [importResult, setImportResult] = useState(null);
  const fileInputRef = useRef(null);
  const modelInitRef = useRef(false);
  useEffect(() => {
    import("../api/client")
      .then((m) => m.fetchCategories())
      .then((cats) => setAllCategories(cats))
      .catch(() => {});
  }, []);

  useEffect(() => {
    let mounted = true;
    import("../api/client")
      .then((m) => (m.fetchModelRegistry ? m.fetchModelRegistry() : null))
      .then((payload) => {
        if (!mounted || !payload) return;
        const list = payload.models || [];
        setModelOptions(list);
        if (list.length && (!modelInitRef.current || !model)) {
          const defaultId = payload.default || list[0].id;
          modelInitRef.current = true;
          setModel(defaultId);
          const meta = list.find((item) => item.id === defaultId);
          if (meta?.default_threshold !== undefined) {
            setConfThreshold(meta.default_threshold);
          }
        }
      })
      .catch(() => {
        if (mounted) setModelsError("Не удалось загрузить список моделей");
      });
    return () => {
      mounted = false;
    };
  }, []);

  const { filterCategories, labelCategories } = useMemo(() => {
    const present = Array.from(new Set(allCategories));
    return {
      filterCategories: present,
      labelCategories: present
    };
  }, [allCategories]);

  const selectedModelMeta = useMemo(
    () => modelOptions.find((m) => m.id === model),
    [model, modelOptions],
  );

  const totalPages = Math.ceil((page.total || 0) / page.limit || 1);
  const currentPage = Math.floor(page.offset / page.limit) + 1;

  const applyFilters = () => {
    onPageChange({
      offset: 0,
      search,
      category: filterCategory,
      sort_by: sortBy,
      sort_dir: sortDir,
    });
  };

  const handlePredict = async () => {
    try {
      setRunning(true);
      setToast(null);
      const modelToUse = model || modelOptions[0]?.id || undefined;
      const res = await import("../api/client").then((m) =>
        m.predictTransactions(modelToUse, { threshold: confThreshold }),
      );
      setToast({
        title: "Готово",
        body: `Обновлено ${res?.updated ?? "—"} записей, средняя уверенность ${
          res?.avg_confidence ? Math.round(res.avg_confidence * 100) + "%" : "—"
        }. Нуждается в ревью: ${res?.needs_review ?? "—"}`,
      });
      applyFilters();
    } catch (e) {
      setToast({ title: "Ошибка", body: "Не удалось выполнить предсказание." });
    } finally {
      setRunning(false);
      setTimeout(() => setToast(null), 5000);
    }
  };

  const handleClear = async () => {
    try {
      setRunning(true);
      setToast(null);
      await import("../api/client").then((m) => m.clearPredictions());
      setToast({ title: "Очищено", body: "Предсказания сброшены." });
      applyFilters();
    } catch {
      setToast({ title: "Ошибка", body: "Не удалось очистить предсказания." });
    } finally {
      setRunning(false);
      setTimeout(() => setToast(null), 4000);
    }
  };

  const handleDeleteAll = async () => {
    const ok = window.confirm(
      "Удалить все транзакции из базы? Это действие нельзя отменить.",
    );
    if (!ok) return;
    try {
      setRunning(true);
      setToast(null);
      await import("../api/client").then((m) => m.deleteAllTransactions());
      setToast({ title: "Готово", body: "Все транзакции удалены." });
      applyFilters();
    } catch {
      setToast({ title: "Ошибка", body: "Не удалось удалить транзакции." });
    } finally {
      setRunning(false);
      setTimeout(() => setToast(null), 4000);
    }
  };

  // Опции для селектов
  const filterCategoryOptions = [
    { value: "", label: "Все категории" },
    ...filterCategories.map(c => ({ value: c, label: c }))
  ];

  const sortByOptions = [
    { value: "date", label: "Дата" },
    { value: "withdrawal", label: "Вывод" },
    { value: "deposit", label: "Депозит" },
    { value: "balance", label: "Баланс" },
    { value: "category", label: "Категория" }
  ];

  const sortDirOptions = [
    { value: "desc", label: "Убыв." },
    { value: "asc", label: "Возр." }
  ];

  const modelOptions = [
    { value: "catboost", label: "CatBoost (best)" },
    { value: "lgbm", label: "LightGBM" },
    { value: "cost_sensitive", label: "CatBoost cost-sensitive" }
  ];
  const handleModelChange = (value) => {
    setModel(value);
    const meta = modelOptions.find((m) => m.id === value);
    if (meta?.default_threshold !== undefined) {
      setConfThreshold(meta.default_threshold);
    }
  };

  return (
    <section>
      <div className="section-header">
        <div>
          <h2>Транзакции</h2>
          <p>
            Редактируйте категории мгновенно; сомнительные операции подсвечены.
          </p>
        </div>
        <div className="pill">Авторазметка + ручные правки</div>
      </div>

      <div className="card controls">
        <input
          placeholder="Поиск по описанию/RefNo"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="search-input"
        />

        <CustomSelect
          value={filterCategory}
          onChange={setFilterCategory}
          options={filterCategoryOptions}
          placeholder="Все категории"
          style={{ flex: 1 }}
        />

        <CustomSelect
          value={sortBy}
          onChange={setSortBy}
          options={sortByOptions}
          placeholder="Сортировка"
          style={{ flex: 1 }}
        />

        <CustomSelect
          value={sortDir}
          onChange={setSortDir}
          options={sortDirOptions}
          placeholder="Направление"
          style={{ flex: 1 }}
        />

        <button className="primary" onClick={applyFilters}>
          <FiSliders className="btn-icon" />
          Применить
        </button>

        <div className="import-export">
          <button
            onClick={() => {
              setShowImportModal(true);
              setImportResult(null);
              setImportError("");
            }}
          >
            <FiUpload className="btn-icon" />
            Импорт
          </button>
          <button onClick={() => onExport?.()}>
            <FiDownload className="btn-icon" />
            Экспорт CSV
          </button>
        </div>
      </div>

      <div className="card controls">
        <div className="filter-group toggle">
          <span className="muted">Модель</span>
          <select value={model} onChange={(e) => handleModelChange(e.target.value)}>
            {modelOptions.length === 0 ? (
              <option value="">CatBoost (локально)</option>
            ) : (
              modelOptions.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.name}
                </option>
              ))
            )}
          </select>
          {selectedModelMeta ? (
            <div className="model-hint">
              <div>{selectedModelMeta.description}</div>
              {selectedModelMeta.metrics?.accuracy && (
                <div className="muted small">
                  acc {(selectedModelMeta.metrics.accuracy * 100).toFixed(1)}% · macro-F1{" "}
                  {(selectedModelMeta.metrics.macro_f1 * 100).toFixed(1)}%
                </div>
              )}
            </div>
          ) : modelsError ? (
            <div className="model-hint warn">{modelsError}</div>
          ) : null}
        </div>

        <div className="filter-group toggle">
          <span className="muted">Порог уверенности</span>
          <input
            type="number"
            min={0}
            max={1}
            step={0.05}
            value={confThreshold}
            onChange={(e) => setConfThreshold(parseFloat(e.target.value) || 0)}
            className="threshold-input"
          />
        </div>

        <div className="actions">
          <button className="primary" onClick={handlePredict} disabled={running}>
            <FiTrendingUp className="btn-icon" />
            {running ? "Считаем..." : "Предсказать batch"}
          </button>

          <button onClick={handleClear} disabled={running}>
            <FiRotateCcw className="btn-icon" />
            Очистить предсказания
          </button>

          <button onClick={handleDeleteAll} disabled={running}>
            <FiTrash2 className="btn-icon" />
            Удалить все транзакции
          </button>
        </div>

        {toast && (
          <div className="toast">
            <div className="toast-title">{toast.title}</div>
            <div className="toast-body">{toast.body}</div>
          </div>
        )}
      </div>

      <div className="table-scroll card table-card">
        <table>
          <thead>
            <tr>
              <th>Дата</th>
              <th>RefNo</th>
              <th>Описание</th>
              <th>Вывод</th>
              <th>Депозит</th>
              <th>Баланс</th>
              <th>Категория</th>
              <th>Предсказание</th>
            </tr>
          </thead>
          <tbody>
            {page.items?.map((tx, idx) => (
            <tr
              key={tx.id}
              className={`${tx.needs_review ? "needs-review" : ""} fade-in`}
              style={{ animationDelay: `${idx * 20}ms` }}
            >
              <td>{tx.date}</td>
              <td>{tx.ref_no}</td>
              <td>{tx.description}</td>
              <td className="neg">{tx.withdrawal ?? "—"}</td>
              <td className="pos">{tx.deposit ?? "—"}</td>
              <td>{tx.balance ?? "—"}</td>
              <td className="actions">
                <div className="cat-row">
                  {(() => {
                    const ico = categoryIcon(tx.category);
                    return (
                      <span className="cat-icon" style={{ background: ico.color }}>
                        {ico.label}
                      </span>
                    );
                  })()}
                  <select
                    value={
                      pending?.id === tx.id ? pending.category : tx.category || ""
                    }
                    onChange={(e) =>
                      setPending({ id: tx.id, category: e.target.value })
                    }
                  >
                    <option value="">
                      {tx.category ? `Текущая: ${tx.category}` : "Выбрать"}
                    </option>
                    {labelCategories.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                  <button
                    className="primary"
                    onClick={() =>
                      pending?.id === tx.id && onLabel(tx.id, pending.category)
                    }
                    disabled={!(pending?.id === tx.id && pending.category)}
                  >
                    <FiSave className="btn-icon" />
                    Сохранить
                  </button>
     </div>

      {showImportModal &&
        createPortal(
          <div className="modal-overlay">
            <div className="modal card">
              <div className="modal-header">
                <h3>Импорт транзакций</h3>
                <button
                  type="button"
                  onClick={() => {
                    setShowImportModal(false);
                    setImportFile(null);
                    setImportResult(null);
                  }}
                  title="Закрыть"
                >
                  <FiX />
                </button>
              </div>
              <div className="modal-body">
                <label className="muted">Тип файла</label>
                <select
                  value={importMode}
                  onChange={(e) => {
                    setImportMode(e.target.value);
                    setImportFile(null);
                    setImportResult(null);
                  }}
                >
                  <option value="csv">CSV (готовый датасет)</option>
                  <option value="pdf">PDF (банковская выписка)</option>
                </select>
                <label className="muted">Файл</label>
                <input
                  type="file"
                  ref={fileInputRef}
                  style={{ display: "none" }}
                  accept={importMode === "pdf" ? ".pdf" : ".csv"}
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    setImportFile(file || null);
                    setImportResult(null);
                    setImportError("");
                  }}
                />
                <div className="file-picker">
                  <button
                    type="button"
                    className="secondary"
                    onClick={() => {
                      setImportResult(null);
                      setImportError("");
                      fileInputRef.current?.click();
                    }}
                  >
                    <FiFilePlus className="btn-icon" />
                    Выбрать файл
                  </button>
                  <span className="muted small">
                    {importFile ? importFile.name : "Файл не выбран"}
                  </span>
                </div>
                {importError && <div className="input-error">{importError}</div>}
                {importResult && (
                  <div className="import-summary">
                    <div>Импортировано: {importResult.imported}</div>
                    {importResult.summary && (
                      <>
                        <div>Строк: {importResult.summary.rows}</div>
                        <div>
                          Сумма выводов:{" "}
                          {typeof importResult.summary.withdrawal_sum === "number"
                            ? importResult.summary.withdrawal_sum.toLocaleString("ru-RU")
                            : importResult.summary.withdrawal_sum}
                        </div>
                        <div>
                          Сумма депозитов:{" "}
                          {typeof importResult.summary.deposit_sum === "number"
                            ? importResult.summary.deposit_sum.toLocaleString("ru-RU")
                            : importResult.summary.deposit_sum}
                        </div>
                      </>
                    )}
                  </div>
                )}
              </div>
              <div className="modal-actions">
                <button type="button" onClick={() => setShowImportModal(false)}>
                  Закрыть
                </button>
                <button
                  className="primary"
                  type="button"
                  onClick={async () => {
                    if (!importFile) {
                      setImportError("Выберите файл");
                      return;
                    }
                    try {
                      setImportLoading(true);
                      setImportError("");
                      const res = await onImport?.(importFile, importMode);
                      setImportResult(res || null);
                      if (fileInputRef.current) {
                        fileInputRef.current.value = "";
                      }
                      setImportFile(null);
                    } catch (e) {
                      setImportError("Не удалось импортировать файл");
                    } finally {
                      setImportLoading(false);
                    }
                  }}
                  disabled={importLoading}
                >
                  {importLoading ? (
                    "Загрузка..."
                  ) : (
                    <>
                      <FiUpload className="btn-icon" />
                      Импортировать
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )}
              </td>
              <td>
                <span className="prediction">
                  {(() => {
                    const ico = categoryIcon(tx.predicted_category || tx.category);
                    return (
                      <span className="cat-icon" style={{ background: ico.color }}>
                        {ico.label}
                      </span>
                    );
                  })()}
                  {tx.predicted_category || "—"}{" "}
                  <small>({Math.round((tx.confidence || 0) * 100)}%)</small>
                </span>
              </td>
            </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="pagination">
        <button
          disabled={currentPage <= 1}
          onClick={() =>
            onPageChange({
              offset: page.offset - page.limit,
              search,
              category: filterCategory,
              sort_by: sortBy,
              sort_dir: sortDir,
            })
          }
        >
          <FiChevronLeft className="btn-icon" />
          Назад
        </button>
        <span>
          Стр. {currentPage} / {totalPages || 1} • Всего {page.total}
        </span>
        <button
          disabled={page.offset + page.limit >= page.total}
          onClick={() =>
            onPageChange({
              offset: page.offset + page.limit,
              search,
              category: filterCategory,
              sort_by: sortBy,
              sort_dir: sortDir,
            })
          }
        >
          Вперёд
          <FiChevronRight className="btn-icon trailing" />
        </button>
      </div>
      {showImportModal &&
        createPortal(
          <div className="modal-overlay">
            <div className="modal card">
              <div className="modal-header">
                <h3>Импорт транзакций</h3>
                <button
                  type="button"
                  onClick={() => {
                    setShowImportModal(false);
                    setImportFile(null);
                    setImportResult(null);
                  }}
                >
                  ✕
                </button>
              </div>
              <div className="modal-body">
                <label className="muted">Тип файла</label>
                <select
                  value={importMode}
                  onChange={(e) => {
                    setImportMode(e.target.value);
                    setImportFile(null);
                    setImportResult(null);
                  }}
                >
                  <option value="csv">CSV (готовый датасет)</option>
                  <option value="pdf">PDF (банковская выписка)</option>
                </select>
                <label className="muted">Файл</label>
                <input
                  type="file"
                  ref={fileInputRef}
                  style={{ display: "none" }}
                  accept={importMode === "pdf" ? ".pdf" : ".csv"}
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    setImportFile(file || null);
                    setImportResult(null);
                    setImportError("");
                  }}
                />
                <div className="file-picker">
                  <button
                    type="button"
                    className="secondary"
                    onClick={() => {
                      setImportResult(null);
                      setImportError("");
                      fileInputRef.current?.click();
                    }}
                  >
                    Выбрать файл
                  </button>
                  <span className="muted small">
                    {importFile ? importFile.name : "Файл не выбран"}
                  </span>
                </div>
                {importError && <div className="input-error">{importError}</div>}
                {importResult && (
                  <div className="import-summary">
                    <div>Импортировано: {importResult.imported}</div>
                    {importResult.summary && (
                      <>
                        <div>Строк: {importResult.summary.rows}</div>
                        <div>
                          Сумма выводов:{" "}
                          {typeof importResult.summary.withdrawal_sum === "number"
                            ? importResult.summary.withdrawal_sum.toLocaleString("ru-RU")
                            : importResult.summary.withdrawal_sum}
                        </div>
                        <div>
                          Сумма депозитов:{" "}
                          {typeof importResult.summary.deposit_sum === "number"
                            ? importResult.summary.deposit_sum.toLocaleString("ru-RU")
                            : importResult.summary.deposit_sum}
                        </div>
                      </>
                    )}
                  </div>
                )}
              </div>
              <div className="modal-actions">
                <button type="button" onClick={() => setShowImportModal(false)}>
                  Закрыть
                </button>
                <button
                  className="primary"
                  type="button"
                  onClick={async () => {
                    if (!importFile) {
                      setImportError("Выберите файл");
                      return;
                    }
                    try {
                      setImportLoading(true);
                      setImportError("");
                      const res = await onImport?.(importFile, importMode);
                      setImportResult(res || null);
                      if (fileInputRef.current) {
                        fileInputRef.current.value = "";
                      }
                      setImportFile(null);
                    } catch (e) {
                      setImportError("Не удалось импортировать файл");
                    } finally {
                      setImportLoading(false);
                    }
                  }}
                  disabled={importLoading}
                >
                  {importLoading ? "Загрузка..." : "Импортировать"}
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </section>
  );
}

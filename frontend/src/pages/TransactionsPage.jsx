import { useEffect, useMemo, useRef, useState } from "react";

const suggested = [
  "продукты",
  "транспорт",
  "аренда",
  "коммуналка",
  "зарплата",
  "перевод",
  "наличные",
];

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
  const [fileName, setFileName] = useState("");
  const [model, setModel] = useState("catboost");
  const [confThreshold, setConfThreshold] = useState(0.5);
  const [running, setRunning] = useState(false);
  const [toast, setToast] = useState(null);
  const [allCategories, setAllCategories] = useState([]);
  const fileInputRef = useRef(null);
  useEffect(() => {
    import("../api/client")
      .then((m) => m.fetchCategories())
      .then((cats) => setAllCategories(cats))
      .catch(() => {});
  }, []);

  const { filterCategories, labelCategories } = useMemo(() => {
    const present = new Set(allCategories);
    const filterCategories = Array.from(present);
    const labelSet = new Set(filterCategories);
    suggested.forEach((s) => labelSet.add(s));
    const labelCategories = Array.from(labelSet);
    return { filterCategories, labelCategories };
  }, [page.items, allCategories]);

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
      const res = await import("../api/client").then((m) =>
        m.predictTransactions(model, { threshold: confThreshold }),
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
        />
        <select
          value={filterCategory}
          onChange={(e) => setFilterCategory(e.target.value)}
        >
          <option value="">Все категории</option>
          {filterCategories.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
        <select value={sortBy} onChange={(e) => setSortBy(e.target.value)}>
          <option value="date">Дата</option>
          <option value="withdrawal">Вывод</option>
          <option value="deposit">Депозит</option>
          <option value="balance">Баланс</option>
          <option value="category">Категория</option>
        </select>
        <select value={sortDir} onChange={(e) => setSortDir(e.target.value)}>
          <option value="desc">Убыв.</option>
          <option value="asc">Возр.</option>
        </select>
        <button className="primary" onClick={applyFilters}>
          Применить
        </button>
        <div className="import-export">
          <input
            type="file"
            accept=".csv"
            ref={fileInputRef}
            style={{ display: "none" }}
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) {
                setFileName(file.name);
                onImport?.(file);
                e.target.value = "";
              }
            }}
          />
          <button onClick={() => fileInputRef.current?.click()}>
            {fileName ? `Импорт: ${fileName}` : "Импорт CSV"}
          </button>
          <button onClick={() => onExport?.()}>Экспорт CSV</button>
        </div>
      </div>

      <div className="card controls">
        <div className="filter-group toggle">
          <span className="muted">Модель</span>
          <select value={model} onChange={(e) => setModel(e.target.value)}>
            <option value="catboost">CatBoost (best)</option>
            <option value="lgbm">LightGBM</option>
            <option value="cost_sensitive">CatBoost cost-sensitive</option>
          </select>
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
          />
        </div>
        <div className="actions">
          <button
            className="primary"
            onClick={handlePredict}
            disabled={running}
          >
            {running ? "Считаем..." : "Предсказать batch"}
          </button>
          <button onClick={handleClear} disabled={running}>
            Очистить предсказания
          </button>
          <button onClick={handleDeleteAll} disabled={running}>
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
                  Сохранить
                </button>
              </td>
              <td>
                <span className="prediction">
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
          ← Назад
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
          Вперёд →
        </button>
      </div>
    </section>
  );
}

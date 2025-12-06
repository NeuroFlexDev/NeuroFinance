import { useEffect, useMemo, useRef, useState } from "react";
import CustomSelect, { CategorySelect } from "../components/CustomSelect/CustomSelect";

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
    const present = Array.from(new Set(allCategories));
    return {
      filterCategories: present,
      labelCategories: present
    };
  }, [allCategories]);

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
          <svg className="btn-icon" viewBox="0 0 24 24" aria-hidden>
            <path
              d="M4 5h16M8 5v6l4 4v4"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              fill="none"
            />
          </svg>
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
            <svg className="btn-icon" viewBox="0 0 24 24" aria-hidden>
              <path
                d="M12 3v12m0 0-5-5m5 5 5-5M5 19h14"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                fill="none"
              />
            </svg>
            {fileName ? `Импорт: ${fileName}` : "Импорт CSV"}
          </button>
          <button onClick={() => onExport?.()}>
            <svg className="btn-icon" viewBox="0 0 24 24" aria-hidden>
              <path
                d="M12 21V9m0 0-5 5m5-5 5 5M5 5h14"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                fill="none"
              />
            </svg>
            Экспорт CSV
          </button>
        </div>
      </div>

      <div className="card controls">
        <div className="filter-group toggle">
          <span className="muted">Модель</span>
          <CustomSelect
            value={model}
            onChange={setModel}
            options={modelOptions}
            placeholder="Выберите модель"
            style={{ width: '200px' }}
          />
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
          <button
            className="primary"
            onClick={handlePredict}
            disabled={running}
          >
            <svg className="btn-icon" viewBox="0 0 24 24" aria-hidden>
              <path
                d="M5 12h14M5 12l4-4m-4 4 4 4"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                fill="none"
              />
            </svg>
            {running ? "Считаем..." : "Предсказать batch"}
          </button>

          <button onClick={handleClear} disabled={running}>
            <svg className="btn-icon" viewBox="0 0 24 24" aria-hidden>
              <path
                d="M4 7h16M10 11v6m4-6v6M9 7l1-3h4l1 3"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                fill="none"
              />
            </svg>
            Очистить предсказания
          </button>

          <button onClick={handleDeleteAll} disabled={running}>
            <svg className="btn-icon" viewBox="0 0 24 24" aria-hidden>
              <path
                d="M5 7h14M10 11v6m4-6v6M9 7l1-3h4l1 3M6 7v12a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2V7"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                fill="none"
              />
            </svg>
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

                    <CategorySelect
                      value={pending?.id === tx.id ? pending.category : tx.category || ""}
                      onChange={(value) => setPending({ id: tx.id, category: value })}
                      options={[
                        { value: "", label: tx.category ? `Текущая: ${tx.category}` : "Выбрать" },
                        ...labelCategories.map(c => ({ value: c, label: c }))
                      ]}
                      placeholder="Выбрать"
                      style={{ minWidth: '180px', maxWidth: '220px' }}
                    />

                    <button
                      className="primary save-btn"
                      onClick={() =>
                        pending?.id === tx.id && onLabel(tx.id, pending.category)
                      }
                      disabled={!(pending?.id === tx.id && pending.category)}
                    >
                      Сохранить
                    </button>
                  </div>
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
          <svg className="btn-icon" viewBox="0 0 24 24" aria-hidden>
            <path
              d="M15 6 9 12l6 6"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              fill="none"
            />
          </svg>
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
          <svg className="btn-icon" viewBox="0 0 24 24" aria-hidden>
            <path
              d="m9 6 6 6-6 6"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              fill="none"
            />
          </svg>
        </button>
      </div>
    </section>
  );
}

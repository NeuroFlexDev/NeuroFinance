import { useCallback, useEffect, useState } from "react";
import * as api from "./api/client";
import { api as mockApi } from "./api/mock";
import TransactionsPage from "./pages/TransactionsPage";
import AnalyticsPage from "./pages/AnalyticsPage";
import ForecastPage from "./pages/ForecastPage";
import RnDPage from "./pages/RnDPage";
import brandLogo from "./assets/centerinvest-logo.svg";

const tabs = ["Транзакции", "Аналитика", "Прогноз", "R&D"];

export default function App() {
  const [active, setActive] = useState("Транзакции");
  const [transactions, setTransactions] = useState({
    items: [],
    total: 0,
    limit: 20,
    offset: 0,
  });
  const [query, setQuery] = useState({
    limit: 20,
    offset: 0,
    search: "",
    category: "",
    sort_by: "date",
    sort_dir: "desc",
  });
  const [analytics, setAnalytics] = useState(null);
  const [forecast, setForecast] = useState([]);
  const [alerts, setAlerts] = useState([]);
  const [showAlerts, setShowAlerts] = useState(false);

  const buildDerivedAlerts = (analyticsData, forecastData) => {
    const list = [];
    const summary = analyticsData?.summary || {};
    const buffer = summary.buffer_months;
    if (buffer !== undefined && buffer < 1) {
      list.push({
        severity: "high",
        title: "Подушка < 1 месяца",
        detail: "Пополните резерв: текущие расходы съедят подушку менее чем за месяц.",
      });
    } else if (buffer !== undefined && buffer < 3) {
      list.push({
        severity: "medium",
        title: "Подушка < 3 месяцев",
        detail: "Увеличьте резерв до 3–6 месяцев расходов.",
      });
    }
    const needsReview = summary.needs_review || 0;
    if (needsReview > 0) {
      list.push({
        severity: "medium",
        title: "Есть операции на ревью",
        detail: `Транзакций, требующих подтверждения: ${needsReview}.`,
      });
    }
    const forecastPoints = Array.isArray(forecastData?.points)
      ? forecastData.points
      : Array.isArray(forecastData)
        ? forecastData
        : [];
    if (forecastPoints.length > 1) {
      const first = forecastPoints[0].balance ?? 0;
      const last = forecastPoints[forecastPoints.length - 1].balance ?? 0;
      if (last < first) {
        list.push({
          severity: "medium",
          title: "Негативный тренд прогноза",
          detail: `Прогнозное падение баланса на ${Math.round(last - first)} ₽ за горизонт.`,
        });
      }
    }
    return list;
  };

  const load = useCallback(
    async (params = query) => {
      try {
        const tx = await api.fetchTransactions(params);
        setTransactions(tx);
        setAnalytics(await api.fetchAnalytics());
        setForecast((await api.fetchForecast()).points || []);
        const apiAlerts = (await api.fetchAlerts()).items || [];
        const derived = buildDerivedAlerts(await api.fetchAnalytics(), await api.fetchForecast());
        setAlerts([...derived, ...apiAlerts]);
      } catch (e) {
        console.warn("API unreachable, falling back to mock data", e);
        const mockTx = await mockApi.fetchTransactions();
        setTransactions({
          items: mockTx,
          total: mockTx.length,
          limit: mockTx.length,
          offset: 0,
        });
        const a = await mockApi.fetchAnalytics();
        const f = await mockApi.fetchForecast();
        setAnalytics(a);
        setForecast(f);
        const derived = buildDerivedAlerts(a, f);
        setAlerts([...derived, ...(await mockApi.fetchAlerts())]);
      }
    },
    [query],
  );

  useEffect(() => {
    load(query);
  }, [query, load]);

  const handleLabel = async (id, category) => {
    try {
      await api.submitLabel(id, category);
    } catch {
      // ignore and still optimistically update
    }
    setTransactions((prev) => ({
      ...prev,
      items: prev.items.map((t) =>
        t.id === id ? { ...t, category, needs_review: false } : t,
      ),
    }));
  };

  const handlePageChange = (opts) => {
    const nextOffset = Math.max(0, opts.offset ?? 0);
    setQuery((prev) => ({
      ...prev,
      offset: nextOffset,
      search: opts.search ?? prev.search,
      category: opts.category ?? prev.category,
      sort_by: opts.sort_by ?? prev.sort_by,
      sort_dir: opts.sort_dir ?? prev.sort_dir,
    }));
  };

  const handleImport = async (file) => {
    if (!file) return;
    try {
      await api.importTransactions(file);
      await load(query);
    } catch (e) {
      console.warn("Импорт не удался", e);
    }
  };

  const handleExport = async () => {
    try {
      const blob = await api.exportTransactions(query);
      const url = window.URL.createObjectURL(new Blob([blob]));
      const link = document.createElement("a");
      link.href = url;
      link.setAttribute("download", "transactions_export.csv");
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
    } catch (e) {
      console.warn("Экспорт не удался", e);
    }
  };

  return (
    <div className="app">
      <header>
        <div className="logo">
          <img className="brand-mark" src={brandLogo} alt="Центр-инвест" />
          <div>
            <h1>NeuroFlex Финансы</h1>
            <p className="logo-subtitle">Совместно с Банком Центр-инвест</p>
          </div>
        </div>
        <nav>
          {tabs.map((t) => (
            <button
              key={t}
              className={active === t ? "active" : ""}
              onClick={() => setActive(t)}
            >
              {t}
            </button>
          ))}
          <button
            className={`alert-button ${showAlerts ? "active" : ""}`}
            onClick={() => setShowAlerts((v) => !v)}
            title="Уведомления"
          >
            🔔
            {alerts?.length ? <span className="badge-dot" /> : null}
          </button>
        </nav>
      </header>

      <main>
        {active === "Транзакции" && (
          <TransactionsPage
            page={transactions}
            onLabel={handleLabel}
            onPageChange={handlePageChange}
            onImport={handleImport}
            onExport={handleExport}
          />
        )}
        {active === "Аналитика" && analytics && (
          <AnalyticsPage data={analytics} forecast={forecast} />
        )}
        {active === "Прогноз" && <ForecastPage data={forecast} />}
        {active === "R&D" && <RnDPage />}
      </main>

      {showAlerts && (
        <div className="toast-panel">
          <div className="toast-header">
            <strong>Оповещения</strong>
            <button onClick={() => setShowAlerts(false)}>×</button>
          </div>
          <div className="toast-list">
            {alerts?.length &&
              alerts.map((a, idx) => (
                <div key={idx} className="toast-item">
                  <span className={`badge ${a.severity}`}>{a.severity}</span>
                  <div>
                    <div className="alert-title">{a.title}</div>
                    <div className="alert-detail">{a.detail}</div>
                  </div>
                </div>
              ))}
          </div>
        </div>
      )}
    </div>
  );
}

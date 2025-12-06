import { useCallback, useEffect, useState } from "react";
import * as api from "./api/client";
import { api as mockApi } from "./api/mock";
import TransactionsPage from "./pages/TransactionsPage";
import AnalyticsPage from "./pages/AnalyticsPage";
import ForecastPage from "./pages/ForecastPage";
import AlertsPage from "./pages/AlertsPage";
import RnDPage from "./pages/RnDPage";
import brandLogo from "./assets/centerinvest-logo.svg";

const tabs = ["Транзакции", "Аналитика", "Прогноз", "Оповещения", "R&D"];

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

  const load = useCallback(
    async (params = query) => {
      try {
        const tx = await api.fetchTransactions(params);
        setTransactions(tx);
        setAnalytics(await api.fetchAnalytics());
        setForecast((await api.fetchForecast()).points || []);
        setAlerts((await api.fetchAlerts()).items || []);
      } catch (e) {
        console.warn("API unreachable, falling back to mock data", e);
        const mockTx = await mockApi.fetchTransactions();
        setTransactions({
          items: mockTx,
          total: mockTx.length,
          limit: mockTx.length,
          offset: 0,
        });
        setAnalytics(await mockApi.fetchAnalytics());
        setForecast(await mockApi.fetchForecast());
        setAlerts(await mockApi.fetchAlerts());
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
        {active === "Оповещения" && <AlertsPage data={alerts} />}
        {active === "R&D" && <RnDPage />}
      </main>
    </div>
  );
}

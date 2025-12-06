import { useCallback, useEffect, useState } from "react";
import * as api from "./api/client";
import { setAuthToken, register as apiRegister } from "./api/client";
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
  const [authToken, setAuth] = useState(localStorage.getItem("auth_basic") || "");
  const [authUser, setAuthUser] = useState(localStorage.getItem("auth_user") || "");
  const [authError, setAuthError] = useState("");
  const [authLoading, setAuthLoading] = useState(false);

  const handleLogin = async (user, pass) => {
    setAuthLoading(true);
    const token = btoa(`${user}:${pass}`);
    try {
      setAuthToken(token);
      // пробуем дернуть защищённый эндпоинт
      await api.fetchAnalytics();
      localStorage.setItem("auth_basic", token);
      localStorage.setItem("auth_user", user);
      setAuth(token);
      setAuthUser(user);
      setAuthError("");
    } catch (e) {
      setAuthToken(null);
      localStorage.removeItem("auth_basic");
      localStorage.removeItem("auth_user");
      setAuth("");
      setAuthUser("");
      setAuthError("Неверный логин или пароль");
      throw e;
    } finally {
      setTimeout(() => setAuthLoading(false), 400); // чуть длиннее, чтобы увидеть спиннер
    }
  };

  const handleLogout = () => {
    setAuthToken(null);
    localStorage.removeItem("auth_basic");
    localStorage.removeItem("auth_user");
    setAuth("");
    setAuthUser("");
  };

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
        setAuthError("");
      } catch (e) {
        console.warn("API unreachable, falling back to mock data", e);
        if (e?.response?.status === 401) {
          setAuthToken(null);
          localStorage.removeItem("auth_basic");
          setAuth("");
          setAuthError("Неверный логин или пароль");
          return;
        }
        setAuthError("Нужна авторизация или недоступен API");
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
    if (authToken) load(query);
  }, [query, load, authToken]);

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
      {!authToken ? (
        <div className="card login-card">
          <div className="login-brand">
            <img className="brand-mark" src={brandLogo} alt="Центр-инвест" />
            <div>
              <h2>NeuroFlex Финансы</h2>
              <p className="muted">Авторизуйтесь, чтобы попасть в систему.</p>
            </div>
          </div>
          <LoginForm
            onSubmit={handleLogin}
            error={authError}
            setError={setAuthError}
            authLoading={authLoading}
          />
        </div>
      ) : (
        <>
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
          <div className="user-chip">
            <span className="muted">{authUser || "Пользователь"}</span>
            <button onClick={handleLogout}>Выйти</button>
          </div>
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
        </>
      )}
    </div>
  );
}

function LoginForm({ onSubmit, error, setError, authLoading }) {
  const [user, setUser] = useState("");
  const [pass, setPass] = useState("");
  const [isRegister, setIsRegister] = useState(false);
  const [errors, setErrors] = useState({});
  const [info, setInfo] = useState("");

  const handleSubmit = (e) => {
    e.preventDefault();
    const errs = {};
    if (!user || user.length < 3) errs.user = "Логин от 3 символов";
    if (!pass || pass.length < 6) errs.pass = "Пароль от 6 символов";
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setInfo("");
    try {
      onSubmit(user, pass);
      setError("");
    } catch {
      setError("Неверные учетные данные");
    }
  };

  return (
    <form className="login-form" onSubmit={handleSubmit}>
      <label>
        Логин
        <input value={user} onChange={(e) => setUser(e.target.value)} />
        {errors.user && <small className="input-error">{errors.user}</small>}
      </label>
      <label>
        Пароль
        <input type="password" value={pass} onChange={(e) => setPass(e.target.value)} />
        {errors.pass && <small className="input-error">{errors.pass}</small>}
      </label>
      {error && <div className="muted" style={{ color: "#f87957" }}>{error}</div>}
      <div className="auth-actions">
        <button className="secondary" type="button" onClick={() => setIsRegister((v) => !v)}>
          {isRegister ? "Есть аккаунт" : "Регистрация"}
        </button>
        <button
          className="primary"
          type="submit"
          onClick={async (e) => {
            if (!isRegister) return;
            e.preventDefault();
            const errs = {};
            if (!user || user.length < 3) errs.user = "Логин от 3 символов";
            if (!pass || pass.length < 6) errs.pass = "Пароль от 6 символов";
            setErrors(errs);
            if (Object.keys(errs).length) return;
            try {
              const res = await apiRegister(user, pass);
              setAuthToken(res.token);
              localStorage.setItem("auth_basic", res.token);
              localStorage.setItem("auth_user", user);
              setInfo("Аккаунт создан, выполняем вход...");
              setError("");
              // сразу пробуем авторизацию
              await onSubmit(user, pass);
            } catch {
              setError("Не удалось зарегистрировать (логин может быть занят)");
            }
          }}
        >
          {isRegister ? "Зарегистрироваться" : "Войти"}
        </button>
      </div>
      {info && <div className="muted">{info}</div>}
      {authLoading && <div className="muted">Проверяем учётные данные...</div>}
    </form>
  );
}

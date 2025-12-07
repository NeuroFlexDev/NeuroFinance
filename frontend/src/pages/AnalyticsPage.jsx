import { useEffect, useMemo, useState } from "react";
import CustomSelect from "../components/CustomSelect/CustomSelect";
import { fetchForecast } from "../api/client";
import { FiActivity, FiBarChart2, FiCreditCard, FiEye, FiEyeOff, FiLoader, FiMove, FiPieChart, FiShield, FiTrendingUp } from "react-icons/fi";
import {
  Area,
  AreaChart,
  Bar,
  CartesianGrid,
  Cell,
  ComposedChart,
  Legend,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Responsive, WidthProvider } from "react-grid-layout";
import "react-grid-layout/css/styles.css";
import "react-resizable/css/styles.css";
import state1 from "../assets/loza/состояние 1.svg";
import state2 from "../assets/loza/состояние 2.svg";
import state3 from "../assets/loza/состояние 3.svg";
import state4 from "../assets/loza/состояние 4.svg";

const ResponsiveGridLayout = WidthProvider(Responsive);
const lozaStates = [state4, state3, state2, state1];

export default function AnalyticsPage({ data, forecast }) {
  const [filterCategory, setFilterCategory] = useState("Все");
  const [timeFrame, setTimeFrame] = useState("all");
  const [showForecast, setShowForecast] = useState(true);
  const [forecastModel, setForecastModel] = useState("moving_average");
  const [forecastHorizon, setForecastHorizon] = useState(30);
  const [forecastBundle, setForecastBundle] = useState(forecast || null);
  const [forecastLoading, setForecastLoading] = useState(false);

  const forecastModelOptions = [
    { value: "moving_average", label: "Moving average" },
    { value: "arima", label: "ARIMA" },
    { value: "sarima", label: "SARIMA 7д" },
    { value: "sarima_monthly", label: "SARIMA 30д" },
    { value: "gbm_lag", label: "LightGBM лаги" },
    { value: "fourier", label: "Fourier" },
  ];

  const horizonOptions = [
    { value: "30", label: "30 дней" },
    { value: "60", label: "60 дней" },
    { value: "90", label: "90 дней" },
  ];

  const categoryOptions = useMemo(() => {
    const unique = new Set(data.by_category.map((c) => c.category).filter(Boolean));
    return ["Все", ...unique];
  }, [data.by_category]);

  useEffect(() => {
    if (forecast) {
      setForecastBundle(forecast);
    }
  }, [forecast]);

  useEffect(() => {
    let cancelled = false;
    const loadForecast = async () => {
      try {
        setForecastLoading(true);
        const res = await fetchForecast(forecastHorizon, forecastModel);
        if (!cancelled) {
          setForecastBundle(res);
        }
      } catch (e) {
        console.warn("Не удалось подтянуть прогноз для аналитики", e);
      } finally {
        if (!cancelled) setForecastLoading(false);
      }
    };
    loadForecast();
    return () => {
      cancelled = true;
    };
  }, [forecastModel, forecastHorizon]);

  const categorySelectOptions = useMemo(
    () => categoryOptions.map((c) => ({ value: c, label: c })),
    [categoryOptions],
  );

  const filteredCategories = useMemo(() => {
    return data.by_category
      .filter((c) =>
        filterCategory === "Все" ? true : c.category === filterCategory,
      )
      .sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount));
  }, [data.by_category, filterCategory]);

  const sortedSeries = useMemo(() => {
    const arr = Object.entries(data.time_series || {})
      .map(([date, val]) => ({ date, balance: val }))
      .sort((a, b) => (a.date > b.date ? 1 : -1));
    if (timeFrame === "30") return arr.slice(-30);
    if (timeFrame === "90") return arr.slice(-90);
    return arr;
  }, [data.time_series, timeFrame]);

  const chartSeries = useMemo(
    () =>
      sortedSeries.map((p) => ({
        ...p,
        forecast: null,
      })),
    [sortedSeries],
  );

  const activeForecastPoints = useMemo(() => {
    const base = Array.isArray(forecastBundle?.forecast)
      ? forecastBundle.forecast
      : Array.isArray(forecastBundle?.points)
        ? forecastBundle.points
        : [];
    if (Array.isArray(forecastBundle?.models) && forecastBundle.models.length) {
      const match = forecastBundle.models.find((m) => m.model === forecastModel) || forecastBundle.models[0];
      if (match?.forecast?.length) {
        return match.forecast;
      }
    }
    return base;
  }, [forecastBundle, forecastModel]);

  const forecastSeries = useMemo(
    () =>
      activeForecastPoints.map((p) => ({
        date: p.date,
        forecast: p.balance,
        balance: null,
        lower: p.lower,
        upper: p.upper,
      })),
    [activeForecastPoints],
  );

  const mergedSeries = useMemo(() => {
    const map = new Map();
    chartSeries.forEach((p) => map.set(p.date, { ...p }));
    forecastSeries.forEach((p) => {
      const prev = map.get(p.date) || { date: p.date, balance: null, forecast: null };
      map.set(p.date, { ...prev, forecast: p.forecast });
    });
    const merged = Array.from(map.values()).sort((a, b) => (a.date > b.date ? 1 : -1));
    if (merged.length === 0 && forecastSeries.length > 0) {
      return forecastSeries;
    }
    if (merged.length === 0) {
      return [{ date: "—", balance: 0, forecast: 0 }];
    }
    return merged;
  }, [chartSeries, forecastSeries]);

  // KPI
  const totalTx = data.summary?.total_transactions || 0;
  const totalAmount = data.summary?.total_amount || 0;
  const bufferMonths = data.summary?.buffer_months || 0;
  const needsReview = data.summary?.needs_review || 0;
  const manualEdits = data.summary?.manual_edits || 0;
  const lastDate = data.summary?.last_date || "";
  const avgMonthlySpend = data.summary?.avg_monthly_spend || 0;
  const net = totalAmount;
  const latestBalance = useMemo(() => {
    if (!sortedSeries.length) return 0;
    return sortedSeries[sortedSeries.length - 1].balance ?? 0;
  }, [sortedSeries]);

  const forecastDelta = useMemo(() => {
    if (!forecastSeries.length) return null;
    const first = forecastSeries[0].forecast ?? 0;
    const last = forecastSeries[forecastSeries.length - 1].forecast ?? 0;
    return last - first;
  }, [forecastSeries]);

  const cushionScore = useMemo(() => {
    if (bufferMonths === null || bufferMonths === undefined) return 0;
    const normalized = Math.max(0, Math.min(1, bufferMonths / 6));
    return Math.round(normalized * 100);
  }, [bufferMonths]);

  const cushionStageIndex = useMemo(
    () => Math.min(lozaStates.length - 1, Math.floor((100 - cushionScore) / 25)),
    [cushionScore, lozaStates.length],
  );
  const cushionStageLabels = ["Стойкий запас", "Стабильно", "Внимание", "Критично"];
  const cushionStage = cushionStageLabels[cushionStageIndex] || cushionStageLabels[cushionStageLabels.length - 1];
  const computedLozaIndex = cushionStageIndex;

  const [lozaIndex, setLozaIndex] = useState(0);
  const [lozaFade, setLozaFade] = useState(false);

  const changeLoza = (idx) => {
    setLozaFade(true);
    setTimeout(() => {
      setLozaIndex(idx);
      setLozaFade(false);
    }, 200);
  };

  useEffect(() => {
    changeLoza(computedLozaIndex);
  }, [computedLozaIndex]);

  const horizonSnap = useMemo(() => {
    const byDate = {};
    forecastSeries.forEach((p) => {
      byDate[p.date] = p;
    });
    // tomorrow = first point; month = ~30th; year = ~365th if есть
    const tomorrow = forecastSeries[0];
    const month = forecastSeries[Math.min(29, forecastSeries.length - 1)];
    const year = forecastSeries[Math.min(364, forecastSeries.length - 1)];
    return { tomorrow, month, year };
  }, [forecastSeries]);

  const hasChartData = useMemo(
    () =>
      mergedSeries.some(
        (p) =>
          (p.balance !== null && p.balance !== undefined) ||
          (p.forecast !== null && p.forecast !== undefined),
      ),
    [mergedSeries],
  );

  const obligations = useMemo(() => {
    const expenses = data.by_category
      .filter((c) => c.amount < 0)
      .sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount))
      .slice(0, 3);
    const total = expenses.reduce((s, c) => s + Math.abs(c.amount), 0);
    return {
      items: expenses.map((c) => ({
        title: c.category,
        amount: Math.abs(c.amount),
        share: total ? Math.round((Math.abs(c.amount) / total) * 100) : 0,
      })),
      total,
    };
  }, [data.by_category]);

  const bufferAfterObligations = useMemo(() => {
    const daily = avgMonthlySpend ? avgMonthlySpend / 30 : Math.abs(net) / Math.max(30, sortedSeries.length || 1);
    if (!daily) return null;
    const after = latestBalance - obligations.total;
    return {
      months: after / (daily || 1) / 30,
      afterBalance: after,
    };
  }, [avgMonthlySpend, net, obligations.total, latestBalance, sortedSeries.length]);

  const recommendations = useMemo(() => {
    const recs = [];
    if (bufferMonths !== null && bufferMonths !== undefined && bufferMonths < 1) {
      recs.push({
        title: "Подушка < 1 мес",
        detail: "Увеличьте резерв и пересмотрите обязательные платежи.",
        severity: "high",
      });
    } else if (bufferMonths < 3) {
      recs.push({
        title: "Подушка снижена",
        detail: "Поддерживайте хотя бы 3 месяца расходов, урежьте необязательные покупки.",
        severity: "medium",
      });
    }
    if (forecastDelta < 0) {
      recs.push({
        title: "Прогноз падает",
        detail: "Баланс к концу горизонта снижается. Подумайте о переносе крупных трат.",
        severity: "medium",
      });
    }
    if (obligations.total > 0 && bufferAfterObligations?.afterBalance < 0) {
      recs.push({
        title: "Обязательные платежи",
        detail: "После выплат баланс уходит в минус — оптимизируйте суммы или график.",
        severity: "high",
      });
    }
    if (recs.length === 0) {
      recs.push({
        title: "Стабильное состояние",
        detail: "Резерв достаточный, прогноз нейтрален. Продолжайте текущую стратегию.",
        severity: "success",
      });
    }
    return recs;
  }, [bufferMonths, forecastDelta, obligations.total, bufferAfterObligations]);

  const timeframeOptions = [
    { label: "Всё время", value: "all" },
    { label: "30 дн", value: "30" },
    { label: "90 дн", value: "90" },
  ];
  const timeframeLabelMap = {
    all: "за всё время",
    30: "за 30 дней",
    90: "за 90 дней",
  };

  const totalAbsAmount = useMemo(
    () => data.by_category.reduce((acc, cur) => acc + Math.abs(cur.amount || 0), 0),
    [data.by_category],
  );

  const selectedCategoryInsight = useMemo(() => {
    if (filterCategory === "Все") return null;
    const found = data.by_category.find((c) => c.category === filterCategory);
    if (!found) return null;
    const share = totalAbsAmount ? Math.round((Math.abs(found.amount || 0) / totalAbsAmount) * 100) : 0;
    return { ...found, share };
  }, [data.by_category, filterCategory, totalAbsAmount]);

  const periodStart = sortedSeries[0]?.date || null;
  const periodEnd = sortedSeries[sortedSeries.length - 1]?.date || null;
  const periodNet = useMemo(() => {
    if (sortedSeries.length < 2) return 0;
    const start = sortedSeries[0].balance ?? 0;
    const end = sortedSeries[sortedSeries.length - 1].balance ?? 0;
    return end - start;
  }, [sortedSeries]);

  const periodVolatility = useMemo(() => {
    if (sortedSeries.length < 2) return 0;
    let acc = 0;
    for (let i = 1; i < sortedSeries.length; i += 1) {
      const prev = sortedSeries[i - 1].balance ?? 0;
      const curr = sortedSeries[i].balance ?? 0;
      acc += Math.abs(curr - prev);
    }
    return Math.round(acc / (sortedSeries.length - 1));
  }, [sortedSeries]);

  const monthlyFlow = useMemo(() => {
    if (!sortedSeries.length) return [];
    const grouped = new Map();
    sortedSeries.forEach((point) => {
      if (!point.date) return;
      const bucketDate = new Date(point.date);
      if (Number.isNaN(bucketDate.getTime())) return;
      const key = `${bucketDate.getFullYear()}-${String(bucketDate.getMonth() + 1).padStart(2, "0")}`;
      const arr = grouped.get(key) || [];
      arr.push(point);
      grouped.set(key, arr);
    });
    const result = Array.from(grouped.entries())
      .map(([month, values]) => {
        const first = values[0].balance ?? 0;
        const last = values[values.length - 1].balance ?? 0;
        return { month, delta: last - first };
      })
      .sort((a, b) => (a.month > b.month ? 1 : -1));
    return result.slice(-6);
  }, [sortedSeries]);

  const baseLayouts = useMemo(
    () => ({
      lg: [
        { i: "stats", x: 0, y: 0, w: 4, h: 3, minW: 3, minH: 3 },
        { i: "horizon", x: 4, y: 0, w: 4, h: 2, minW: 3, minH: 2 },
        { i: "cushion", x: 8, y: 0, w: 4, h: 3, minW: 3, minH: 3 },
        { i: "obligations", x: 0, y: 3, w: 4, h: 3, minW: 3, minH: 2 },
        { i: "category", x: 4, y: 2, w: 4, h: 2, minW: 3, minH: 2 },
        { i: "period", x: 8, y: 2, w: 4, h: 2, minW: 3, minH: 2 },
        { i: "recommendations", x: 4, y: 4, w: 4, h: 2, minW: 3, minH: 2 },
        { i: "balance", x: 0, y: 7, w: 8, h: 4, minW: 5, minH: 4 },
        { i: "monthly", x: 8, y: 7, w: 4, h: 3, minW: 3, minH: 3 },
      ],
      md: [
        { i: "stats", x: 0, y: 0, w: 5, h: 3, minW: 4, minH: 3 },
        { i: "horizon", x: 5, y: 0, w: 5, h: 2, minW: 4, minH: 2 },
        { i: "cushion", x: 0, y: 4, w: 5, h: 3, minW: 4, minH: 3 },
        { i: "obligations", x: 5, y: 3, w: 5, h: 3, minW: 4, minH: 2 },
        { i: "category", x: 0, y: 8, w: 5, h: 2, minW: 3, minH: 2 },
        { i: "period", x: 5, y: 6, w: 5, h: 2, minW: 3, minH: 2 },
        { i: "recommendations", x: 0, y: 10, w: 10, h: 2, minW: 4, minH: 2 },
        { i: "balance", x: 0, y: 13, w: 10, h: 4, minW: 6, minH: 4 },
        { i: "monthly", x: 0, y: 18, w: 10, h: 3, minW: 5, minH: 3 },
      ],
      sm: [
        { i: "stats", x: 0, y: 0, w: 6, h: 3 },
        { i: "horizon", x: 0, y: 4, w: 6, h: 2 },
        { i: "cushion", x: 0, y: 7, w: 6, h: 3 },
        { i: "obligations", x: 0, y: 10, w: 6, h: 3 },
        { i: "category", x: 0, y: 13, w: 6, h: 2 },
        { i: "period", x: 0, y: 15, w: 6, h: 2 },
        { i: "recommendations", x: 0, y: 17, w: 6, h: 2 },
        { i: "balance", x: 0, y: 19, w: 6, h: 4 },
        { i: "monthly", x: 0, y: 23, w: 6, h: 3 },
      ],
    }),
    [],
  );

  const tileLabels = {
    stats: "Основные цифры",
    horizon: "Горизонт прогноза",
    cushion: "Подушка",
    obligations: "Обязательные платежи",
    category: "Категория детально",
    period: "Динамика периода",
    recommendations: "Рекомендации",
    balance: "Баланс и прогноз",
    monthly: "Месячный поток",
  };

  const [layouts, setLayouts] = useState(baseLayouts);
  const [hiddenTiles, setHiddenTiles] = useState({});
  const [hiddenLayouts, setHiddenLayouts] = useState({});

  const hideTile = (key) => {
    const removedByBp = {};
    setLayouts((prev) => {
      const next = {};
      Object.entries(prev).forEach(([bp, arr]) => {
        const idx = arr.findIndex((item) => item.i === key);
        if (idx >= 0) {
          removedByBp[bp] = arr[idx];
          next[bp] = [...arr.slice(0, idx), ...arr.slice(idx + 1)];
        } else {
          next[bp] = arr;
        }
      });
      return next;
    });
    setHiddenLayouts((prev) => ({ ...prev, [key]: Object.keys(removedByBp).length ? removedByBp : prev[key] }));
    setHiddenTiles((prev) => ({ ...prev, [key]: true }));
  };

  const showTile = (key) => {
    const savedLayouts = hiddenLayouts[key] || {};
    setLayouts((prev) => {
      const next = {};
      Object.entries(prev).forEach(([bp, arr]) => {
        const saved = savedLayouts[bp] || baseLayouts[bp].find((item) => item.i === key);
        next[bp] = saved ? [...arr, saved] : arr;
      });
      return next;
    });
    setHiddenLayouts((prev) => {
      const next = { ...prev };
      delete next[key];
      return next;
    });
    setHiddenTiles((prev) => ({ ...prev, [key]: false }));
  };

  const visibleHiddenTiles = Object.keys(hiddenTiles).filter((k) => hiddenTiles[k]);

  return (
    <section className="analytics-page">
      <div className="section-header">
        <div>
          <h2>
            <FiActivity className="icon-inline" />
            <span className="icon-badge">AI</span>
            Аналитика
          </h2>
          <p>Баланс, прогноз, обязательные платежи и рекомендации по вашим транзакциям.</p>
        </div>
        <div className="pill soft">Данные на {lastDate || "—"}</div>
      </div>

      <div className="card analytics-filters">
        <div className="filter-block">
          <label>Категория фокуса</label>
          <CustomSelect
            value={filterCategory}
            onChange={setFilterCategory}
            options={categorySelectOptions}
            placeholder="Все"
          />
          <small className="muted small">Влияет на карточку «Категория детально» и графики расходов.</small>
        </div>
        <div className="filter-block">
          <label>Период анализа</label>
          <div className="btn-group">
            {timeframeOptions.map((option) => (
              <button
                key={option.value}
                className={timeFrame === option.value ? "active" : ""}
                onClick={() => setTimeFrame(option.value)}
                type="button"
              >
                {option.label}
              </button>
            ))}
          </div>
          <small className="muted small">Обновляет графики и карточку «Динамика периода».</small>
        </div>
        <div className="filter-block toggle">
          <label>
            <input type="checkbox" checked={showForecast} onChange={(e) => setShowForecast(e.target.checked)} /> Показывать прогноз
          </label>
        </div>
        <div className="filter-block">
          <label className="muted small">Модель прогноза</label>
          <CustomSelect
            value={forecastModel}
            onChange={setForecastModel}
            options={forecastModelOptions}
            placeholder="Выберите модель"
          />
        </div>
        <div className="filter-block">
          <label className="muted small">Горизонт</label>
          <CustomSelect
            value={String(forecastHorizon)}
            onChange={(v) => setForecastHorizon(Number(v))}
            options={horizonOptions}
            placeholder="Горизонт"
          />
          {forecastLoading && (
            <span className="muted small" style={{ display: "flex", alignItems: "center", gap: 4 }}>
              <FiLoader className="spin" /> Обновляем прогноз
            </span>
          )}
        </div>
      </div>

      {visibleHiddenTiles.length > 0 && (
        <div className="hidden-tiles">
          <span>Скрытые плитки:</span>
          {visibleHiddenTiles.map((key) => (
            <button type="button" key={key} className="pill ghost" onClick={() => showTile(key)}>
              <FiEye /> {tileLabels[key] || key}
            </button>
          ))}
        </div>
      )}

      <ResponsiveGridLayout
        className="mosaic-grid"
        layouts={layouts}
        cols={{ lg: 12, md: 10, sm: 6, xs: 4, xxs: 2 }}
        rowHeight={100}
        margin={[16, 16]}
        draggableHandle=".drag-handle"
        onLayoutChange={(layout, allLayouts) => setLayouts(allLayouts)}
      >
        {!hiddenTiles.stats && (
          <div key="stats" className="grid-tile">
            <div className="card overview-card stats-card mosaic-card">
              <div className="tile-header">
                <div className="tile-title">
                  <FiPieChart className="icon-inline" />
                  <span>Основные цифры</span>
                </div>
                <div className="tile-controls">
                  <button type="button" className="tile-action drag-handle" title="Переместить">
                    <FiMove />
                  </button>
                  <button type="button" className="tile-action" onClick={() => hideTile("stats")} title="Скрыть плитку">
                    <FiEyeOff />
                  </button>
                </div>
              </div>
              <div className="stats-grid">
                <div>
                  <span className="muted">Всего транзакций</span>
                  <strong>{totalTx}</strong>
                </div>
              <div>
                <span className="muted">Баланс (нетто)</span>
                <strong>{net.toLocaleString()}</strong>
              </div>
              <div>
                <span className="muted">Подушка (мес)</span>
                <strong className={bufferMonths < 1 ? "neg" : bufferMonths < 3 ? "warn" : "pos"}>
                  {bufferMonths?.toFixed ? bufferMonths.toFixed(1) : bufferMonths}
                </strong>
              </div>
              <div>
                <span className="muted">Средний расход / мес</span>
                <strong>{avgMonthlySpend?.toLocaleString?.() || "—"}</strong>
              </div>
              <div>
                <span className="muted">Нужны ревью</span>
                <strong className={needsReview ? "warn" : ""}>{needsReview}</strong>
              </div>
              <div>
                <span className="muted">Ручных правок</span>
                <strong>{manualEdits}</strong>
                </div>
              </div>
            </div>
          </div>
        )}

        {!hiddenTiles.horizon && (
          <div key="horizon" className="grid-tile">
            <div className="card overview-card horizon-card mosaic-card">
              <div className="tile-header">
                <div className="tile-title">
                  <FiTrendingUp className="icon-inline" />
                  <span>Горизонт прогноза</span>
                </div>
                <div className="tile-controls">
                  <button type="button" className="tile-action drag-handle" title="Переместить">
                    <FiMove />
                  </button>
                  <button type="button" className="tile-action" onClick={() => hideTile("horizon")} title="Скрыть плитку">
                    <FiEyeOff />
                  </button>
                </div>
              </div>
            <div className="quick-forecast-grid compact">
              <div>
                <span className="muted">Изменение</span>
                <strong className={forecastDelta >= 0 ? "pos" : "neg"}>
                  {forecastDelta !== null ? forecastDelta.toLocaleString() : "—"}
                </strong>
              </div>
              <div>
                <span className="muted">Завтра</span>
                <strong>
                  {horizonSnap.tomorrow?.forecast !== undefined
                    ? `${Math.round(horizonSnap.tomorrow.forecast).toLocaleString()} ₽`
                    : "—"}
                </strong>
              </div>
              <div>
                <span className="muted">Через месяц</span>
                <strong>
                  {horizonSnap.month?.forecast !== undefined
                    ? `${Math.round(horizonSnap.month.forecast).toLocaleString()} ₽`
                    : "—"}
                </strong>
              </div>
              <div>
                <span className="muted">Через год</span>
                <strong>
                  {horizonSnap.year?.forecast !== undefined
                    ? `${Math.round(horizonSnap.year.forecast).toLocaleString()} ₽`
                    : "—"}
                </strong>
              </div>
            </div>
            <div className="muted small">
              Диапазон прогноза:{" "}
              {forecastSeries?.[0]?.lower !== undefined
                ? `${Math.round(forecastSeries[0].lower)} / ${Math.round(forecastSeries[forecastSeries.length - 1]?.upper || 0)}`
                : "—"}
            </div>
          </div>
          </div>
        )}

        {!hiddenTiles.cushion && (
          <div key="cushion" className="grid-tile">
            <div className="card overview-card cushion-card mosaic-card">
              <div className="tile-header">
                <div className="tile-title">
                  <FiShield className="icon-inline" />
                  <span>Подушка</span>
                </div>
                <div className="tile-controls">
                  <button type="button" className="tile-action drag-handle" title="Переместить">
                    <FiMove />
                  </button>
                  <button type="button" className="tile-action" onClick={() => hideTile("cushion")} title="Скрыть плитку">
                    <FiEyeOff />
                  </button>
                </div>
              </div>
            <div className="score-line">
              <div className="score-value">{cushionScore}%</div>
              <div className="score-bar">
                <div className="score-bar-fill" style={{ width: `${cushionScore}%` }} />
              </div>
              <span className="muted small">{cushionStage}</span>
            </div>
            <div className="loza-visual">
              <img className={`fade-swap ${lozaFade ? "fade-out" : "fade-in"}`} src={lozaStates[lozaIndex]} alt="Состояние бюджета" />
            </div>
            <div className="muted small">
              После обязательных выплат:{" "}
              {bufferAfterObligations?.months !== null && bufferAfterObligations?.months !== undefined
                ? `${Math.max(bufferAfterObligations.months, 0).toFixed(1)} мес`
                : "—"}
            </div>
          </div>
          </div>
        )}

        {!hiddenTiles.obligations && (
          <div key="obligations" className="grid-tile">
            <div className="card overview-card obligations-card mosaic-card">
              <div className="tile-header">
                <div className="tile-title">
                  <FiCreditCard className="icon-inline" />
                  <span>Обязательные платежи</span>
                </div>
                <div className="tile-controls">
                  <button type="button" className="tile-action drag-handle" title="Переместить">
                    <FiMove />
                  </button>
                  <button type="button" className="tile-action" onClick={() => hideTile("obligations")} title="Скрыть плитку">
                    <FiEyeOff />
                  </button>
                </div>
              </div>
            <div className="obligations">
              {obligations.items.length ? (
                obligations.items.map((item, idx) => (
                  <div key={idx} className="ob-row">
                    <div>
                      <div className="muted small">{item.title}</div>
                      <strong>{Math.round(item.amount).toLocaleString()} ₽</strong>
                    </div>
                    <div className="progress">
                      <div className="progress-track">
                        <div className="progress-bar" style={{ width: `${item.share}%` }} />
                      </div>
                      <span>{item.share}%</span>
                    </div>
                  </div>
                ))
              ) : (
                <div className="muted small">Нет обязательных платежей</div>
              )}
            </div>
          </div>
          </div>
        )}

        {!hiddenTiles.category && (
          <div key="category" className="grid-tile">
            <div className="card overview-card category-card mosaic-card">
              <div className="tile-header">
                <div className="tile-title">
                  <FiBarChart2 className="icon-inline" />
                  <span>Категория детально</span>
                </div>
                <div className="tile-controls">
                  <button type="button" className="tile-action drag-handle" title="Переместить">
                    <FiMove />
                  </button>
                  <button type="button" className="tile-action" onClick={() => hideTile("category")} title="Скрыть плитку">
                    <FiEyeOff />
                  </button>
                </div>
              </div>
            {selectedCategoryInsight ? (
              <div className="category-detail">
                <div className="muted small">{selectedCategoryInsight.category}</div>
                <strong>{Math.round(selectedCategoryInsight.amount).toLocaleString()} ₽</strong>
                <div className="muted small">Доля расходов: {selectedCategoryInsight.share}%</div>
              </div>
            ) : (
              <div className="muted small">Выберите категорию, чтобы увидеть детали.</div>
            )}
          </div>
        </div>
        )}

        {!hiddenTiles.period && (
          <div key="period" className="grid-tile">
            <div className="card overview-card period-card mosaic-card">
              <div className="tile-header">
                <div className="tile-title">
                  <span>Динамика периода {timeframeLabelMap[timeFrame]}</span>
                </div>
                <div className="tile-controls">
                  <button type="button" className="tile-action drag-handle" title="Переместить">
                    <FiMove />
                  </button>
                  <button type="button" className="tile-action" onClick={() => hideTile("period")} title="Скрыть плитку">
                    <FiEyeOff />
                  </button>
                </div>
              </div>
            <div className="period-grid">
              <div>
                <span className="muted">Изменение баланса</span>
                <strong className={periodNet >= 0 ? "pos" : "neg"}>{periodNet.toLocaleString()} ₽</strong>
              </div>
              <div>
                <span className="muted">Ср. колебание/день</span>
                <strong>{periodVolatility.toLocaleString()} ₽</strong>
              </div>
            </div>
            <div className="muted small">
              Период: {periodStart || "—"} → {periodEnd || "—"}
            </div>
          </div>
        </div>
        )}

        {!hiddenTiles.recommendations && (
          <div key="recommendations" className="grid-tile">
            <div className="card overview-card recommendations-card mosaic-card">
              <div className="tile-header">
                <div className="tile-title">
                  <FiBarChart2 className="icon-inline" />
                  <span>Рекомендации</span>
                </div>
                <div className="tile-controls">
                  <button type="button" className="tile-action drag-handle" title="Переместить">
                    <FiMove />
                  </button>
                  <button type="button" className="tile-action" onClick={() => hideTile("recommendations")} title="Скрыть плитку">
                    <FiEyeOff />
                  </button>
                </div>
              </div>
            <ul className="simple-list">
              {recommendations.map((rec, idx) => (
                <li key={`${rec.title}-${idx}`}>
                  <strong>
                    {rec.title}
                    <span className={`badge ${rec.severity || "info"}`}>{rec.severity || "info"}</span>
                  </strong>
                  <span>{rec.detail}</span>
                </li>
              ))}
            </ul>
         </div>
        </div>
        )}

        {!hiddenTiles.balance && (
          <div key="balance" className="grid-tile">
            <div className="card chart-card mosaic-card">
              <div className="tile-header chart-title">
                <div className="tile-title column">
                  <h3>Баланс и прогноз</h3>
                  <div className="muted small">{showForecast ? "Баланс + прогноз" : "Только баланс"}</div>
                </div>
                <div className="tile-controls">
                  <button type="button" className="tile-action drag-handle" title="Переместить">
                    <FiMove />
                  </button>
                  <button type="button" className="tile-action" onClick={() => hideTile("balance")} title="Скрыть плитку">
                    <FiEyeOff />
                  </button>
                </div>
              </div>
            <div className="chart-block">
              {hasChartData ? (
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={mergedSeries} margin={{ top: 10, right: 32, left: 10, bottom: 16 }}>
                    <defs>
                      <linearGradient id="areaFill" x1="0" x2="0" y1="0" y2="1">
                        <stop offset="0%" stopColor="rgba(55,255,155,0.35)" />
                        <stop offset="100%" stopColor="rgba(55,255,155,0.05)" />
                      </linearGradient>
                    </defs>
                    <CartesianGrid stroke="rgba(255,255,255,0.08)" />
                    <XAxis dataKey="date" tick={{ fill: "#cde7d4" }} tickMargin={10} minTickGap={28} />
                    <YAxis tick={{ fill: "#cde7d4" }} tickMargin={10} width={80} />
                    <Tooltip
                      contentStyle={{ background: "rgba(12,25,18,0.92)", border: "1px solid rgba(255,255,255,0.12)" }}
                      labelStyle={{ color: "#e5ffe9", fontWeight: 600 }}
                      formatter={(value, name) => [value?.toLocaleString?.() ?? value, name === "balance" ? "Баланс" : "Прогноз"]}
                    />
                    <Legend />
                    <Area
                      type="monotone"
                      dataKey="balance"
                      stroke="#37ff9b"
                      fill="url(#areaFill)"
                      strokeWidth={3}
                      dot={{ r: 3, fill: "#37ff9b", strokeWidth: 0 }}
                      activeDot={{ r: 5, stroke: "#0f1f17", strokeWidth: 2 }}
                      name="Баланс"
                      connectNulls
                    />
                    {showForecast && (
                      <Area
                        type="monotone"
                        dataKey="forecast"
                        stroke="none"
                        fill="rgba(243, 195, 0, 0.12)"
                        activeDot={false}
                        connectNulls
                        name="Зона прогноза"
                      />
                    )}
                    {showForecast && (
                      <Line
                        type="monotone"
                        dataKey="forecast"
                        stroke="#f3c300"
                        strokeDasharray="4 4"
                        strokeWidth={3}
                        dot={{ r: 4, fill: "#f3c300", strokeWidth: 0 }}
                        activeDot={{ r: 6, stroke: "#0f1f17", strokeWidth: 2 }}
                        name="Прогноз"
                        connectNulls
                      />
                    )}
                  </AreaChart>
                </ResponsiveContainer>
              ) : (
                <div className="muted no-data">Нет данных для графика</div>
              )}
            </div>
          </div>
        </div>
        )}

        {!hiddenTiles.monthly && (
          <div key="monthly" className="grid-tile">
            <div className="card chart-card mosaic-card">
              <div className="tile-header chart-title">
                <div className="tile-title column">
                  <h3>Месячный поток</h3>
                  <div className="muted small">Разница баланса по месяцам выбранного периода</div>
                </div>
                <div className="tile-controls">
                  <button type="button" className="tile-action drag-handle" title="Переместить">
                    <FiMove />
                  </button>
                  <button type="button" className="tile-action" onClick={() => hideTile("monthly")} title="Скрыть плитку">
                    <FiEyeOff />
                  </button>
                </div>
              </div>
            <div className="chart-block">
              {monthlyFlow.length ? (
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={monthlyFlow} margin={{ top: 10, right: 16, left: -4, bottom: 16 }}>
                    <CartesianGrid stroke="rgba(255,255,255,0.08)" />
                    <XAxis dataKey="month" tick={{ fill: "#cde7d4" }} tickMargin={10} />
                    <YAxis tick={{ fill: "#cde7d4" }} tickMargin={10} width={70} />
                    <Tooltip
                      contentStyle={{ background: "rgba(12,25,18,0.92)", border: "1px solid rgba(255,255,255,0.12)" }}
                      formatter={(value) => [Math.round(value).toLocaleString(), "Баланс"]}
                      labelFormatter={(label) => `Месяц ${label}`}
                    />
                    <ReferenceLine y={0} stroke="rgba(255,255,255,0.2)" strokeDasharray="3 3" />
                    <Bar dataKey="delta" radius={[6, 6, 0, 0]}>
                      {monthlyFlow.map((entry) => (
                        <Cell key={entry.month} fill={entry.delta >= 0 ? "#37ff9b" : "#ff6f91"} />
                      ))}
                    </Bar>
                  </ComposedChart>
                </ResponsiveContainer>
              ) : (
                <div className="muted no-data">Недостаточно данных в выбранном периоде</div>
              )}
            </div>
          </div>
        </div>
        )}
      </ResponsiveGridLayout>
    </section>
  );
}

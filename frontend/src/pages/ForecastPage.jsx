import { useEffect, useMemo, useState } from "react";
import {
  FiActivity,
  FiAlertTriangle,
  FiCalendar,
  FiDownload,
  FiRefreshCw,
  FiRotateCcw,
  FiSettings,
} from "react-icons/fi";
import {
  Area,
  AreaChart,
  CartesianGrid,
  Legend,
  Line,
  Scatter,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import CustomSelect from "../components/CustomSelect/CustomSelect";

const modelMeta = {
  moving_average: {
    label: "Moving average (baseline)",
    description: "Скользящее среднее по нетто-движению за 14 дней с доверительным интервалом по σ.",
  },
  arima: {
    label: "ARIMA",
    description: "ARIMA(1,0,1) подстраивается под тренд, хорошо ловит долговременные изменения доходов/расходов.",
  },
  sarima: {
    label: "SARIMA (7-дн.)",
    description: "SARIMA с недельной сезонностью фиксирует паттерны выходных/рабочих дней.",
  },
  sarima_monthly: {
    label: "SARIMA (30-дн.)",
    description: "SARIMA с месячной сезонностью следит за зарплатными циклами и обязательными платежами.",
  },
  gbm_lag: {
    label: "LightGBM лаги",
    description: "Градиентный бустинг по лагам и дню недели — быстрый ML-прогноз по регулярным платежам.",
  },
  fourier: {
    label: "Fourier trend",
    description: "Гармоническая регрессия с трендом, ловит комбинированную недельную и месячную сезонность.",
  },
};

const modelOrder = ["moving_average", "arima", "sarima", "sarima_monthly", "gbm_lag", "fourier"];

export default function ForecastPage({ data }) {
  const [horizon, setHorizon] = useState(30);
  const [showCi, setShowCi] = useState(true);
  const [localData, setLocalData] = useState(
    Array.isArray(data?.forecast) ? data.forecast : Array.isArray(data) ? data : [],
  );
  const [history, setHistory] = useState(Array.isArray(data?.history) ? data.history : []);
  const [markers, setMarkers] = useState(Array.isArray(data?.markers) ? data.markers : []);
  const [loading, setLoading] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [model, setModel] = useState("moving_average");
  const [initializedModel, setInitializedModel] = useState(false);
  const [forecastOutOfRange, setForecastOutOfRange] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const [tableSearch, setTableSearch] = useState("");
  const [sortKey, setSortKey] = useState("date");
  const [sortDir, setSortDir] = useState("asc");

  useEffect(() => {
    if (!data) return;
    const toNum = (v, fallback = 0) => {
      const n = Number(v);
      return Number.isFinite(n) ? n : fallback;
    };
    const normForecast = Array.isArray(data?.forecast || data)
      ? (data.forecast || data).map((p) => ({
          ...p,
          balance: toNum(p.balance),
          lower:
            p.lower !== null && p.lower !== undefined ? toNum(p.lower, null) : null,
          upper:
            p.upper !== null && p.upper !== undefined ? toNum(p.upper, null) : null,
        }))
      : [];
    const normHistory = Array.isArray(data?.history)
      ? data.history.map((p) => ({ ...p, balance: toNum(p.balance) }))
      : [];
    if (normForecast.length) setLocalData(normForecast);
    if (normHistory.length) setHistory(normHistory);
    if (Array.isArray(data?.markers)) setMarkers(data.markers);
    setHorizon(
      Array.isArray(data?.forecast)
        ? data.forecast.length
        : Array.isArray(data)
          ? data.length
          : 30,
    );
    if (!initializedModel && Array.isArray(data?.models) && data.models.length > 0) {
      setModel(data.models[0].model || "moving_average");
      setInitializedModel(true);
    }
  }, [data, initializedModel]);

  const refresh = async () => {
    try {
      setLoading(true);
      setRefreshKey((k) => k + 1);
      setLocalData([]);
      setHistory([]);
      const api = await import("../api/client");
      const parsedFrom = parseDate(fromDate);
      const parsedTo = parseDate(toDate);
      const diffDays = () => {
        if (parsedFrom && parsedTo) {
          const diff = Math.round((parsedTo - parsedFrom) / (1000 * 60 * 60 * 24)) + 1;
          return diff > 0 ? diff : 1;
        }
        return horizon;
      };
      const hRaw = diffDays();
      // бекенд ограничен на 1..90
      const h = Math.max(1, Math.min(hRaw, 90));
      const safeStart = parsedFrom ? parsedFrom.toISOString().slice(0, 10) : undefined;
      const res = await api.fetchForecast(h, model, safeStart);
      const toNum = (v, fallback = 0) => {
        const n = Number(v);
        return Number.isFinite(n) ? n : fallback;
      };
      const normForecast = Array.isArray(res.forecast || res.points)
        ? (res.forecast || res.points).map((p) => ({
            ...p,
            balance: toNum(p.balance),
            lower:
              p.lower !== null && p.lower !== undefined ? toNum(p.lower, null) : null,
            upper:
              p.upper !== null && p.upper !== undefined ? toNum(p.upper, null) : null,
          }))
        : [];
      const normHistory = Array.isArray(res.history)
        ? res.history.map((p) => ({
            ...p,
            balance: toNum(p.balance),
          }))
        : [];
      setLocalData(normForecast);
      setHistory(normHistory);
      setMarkers(Array.isArray(res.markers) ? res.markers : []);
      setHorizon(res.horizon || h);
    } catch (e) {
      console.warn("Не удалось обновить прогноз", e);
    } finally {
      setLoading(false);
    }
  };

  const forecastData = useMemo(() => (Array.isArray(localData) ? localData : []), [localData]);
  const historyData = useMemo(() => (Array.isArray(history) ? history : []), [history]);
  const hasFilter = useMemo(() => Boolean(fromDate || toDate), [fromDate, toDate]);

  const normalizeInputDate = (val) => {
    if (!val) return "";
    const dotFmt = /^(\d{2})\.(\d{2})\.(\d{4})$/;
    const spaceFmt = /^(\d{2})\s+(\d{2})\s+(\d{4})$/;
    const isoFmt = /^\d{4}-\d{2}-\d{2}$/;
    const mDot = val.match(dotFmt);
    const mSpace = val.match(spaceFmt);
    if (mDot) {
      const [, dd, mm, yyyy] = mDot;
      return `${yyyy}-${mm}-${dd}`;
    }
    if (mSpace) {
      const [, dd, mm, yyyy] = mSpace;
      return `${yyyy}-${mm}-${dd}`;
    }
    if (isoFmt.test(val)) return val;
    return "";
  };

  const parseDate = (val) => {
    const norm = normalizeInputDate(val);
    if (!norm) return null;
    const d = new Date(norm);
    return isNaN(d.getTime()) ? null : d;
  };

  const combined = useMemo(() => {
    const norm = (d) => (d ? d.slice(0, 10) : d);
    const tagged = [
      ...historyData.map((p) => ({
        date: norm(p.date),
        history: p.balance,
        forecast: null,
        lower: null,
        upper: null,
      })),
      ...forecastData.map((p) => ({
        date: norm(p.date),
        history: null,
        forecast: p.balance,
        lower: p.lower,
        upper: p.upper,
      })),
    ];
    return tagged.sort((a, b) => (a.date > b.date ? 1 : a.date < b.date ? -1 : 0));
  }, [forecastData, historyData]);

  const filteredForecast = useMemo(() => {
    const norm = (d) => (d ? d.slice(0, 10) : d);
    const filtered = forecastData.filter((d) => {
      const nd = norm(d.date) || "";
      const afterStart = fromDate ? nd >= fromDate : true;
      const beforeEnd = toDate ? nd <= toDate : true;
      return afterStart && beforeEnd;
    });
    if (!hasFilter) return forecastData;
    const noOverlap = hasFilter && filtered.length === 0 && forecastData.length > 0;
    setForecastOutOfRange(noOverlap);
    return noOverlap ? forecastData : filtered;
  }, [forecastData, fromDate, toDate, hasFilter]);

  const filteredHistory = useMemo(() => {
    const norm = (d) => (d ? d.slice(0, 10) : d);
    const filtered = historyData.filter((d) => {
      const nd = norm(d.date) || "";
      const afterStart = fromDate ? nd >= fromDate : true;
      const beforeEnd = toDate ? nd <= toDate : true;
      return afterStart && beforeEnd;
    });
    if (hasFilter) {
      return filtered.length ? filtered : historyData.slice(-30);
    }
    return historyData;
  }, [historyData, fromDate, toDate, hasFilter]);

  const processedForecast = useMemo(() => {
    const norm = (d) => (d ? d.toLowerCase() : "");
    const filtered = filteredForecast.filter((pt) => {
      if (!tableSearch) return true;
      const q = norm(tableSearch);
      return (
        norm(pt.date).includes(q) ||
        norm(String(pt.balance)).includes(q) ||
        norm(String(pt.lower ?? "")).includes(q) ||
        norm(String(pt.upper ?? "")).includes(q)
      );
    });
    const sorted = [...filtered].sort((a, b) => {
      const dir = sortDir === "asc" ? 1 : -1;
      if (sortKey === "balance") return dir * ((a.balance || 0) - (b.balance || 0));
      if (sortKey === "lower") return dir * ((a.lower || 0) - (b.lower || 0));
      if (sortKey === "upper") return dir * ((a.upper || 0) - (b.upper || 0));
      // date sort
      return dir * (a.date.localeCompare(b.date));
    });
    return sorted;
  }, [filteredForecast, tableSearch, sortKey, sortDir]);

  const viewData = useMemo(() => {
    const merged = [
      ...filteredHistory.map((p) => ({
        date: p.date,
        history: p.balance,
        forecast: null,
        lower: null,
        upper: null,
      })),
      ...filteredForecast.map((p) => ({
        date: p.date,
        history: null,
        forecast: p.balance,
        lower: p.lower,
        upper: p.upper,
      })),
    ].sort((a, b) => (a.date > b.date ? 1 : a.date < b.date ? -1 : 0));
    return merged;
  }, [filteredHistory, filteredForecast, combined, hasFilter]);

  const visibleMarkers = useMemo(() => {
    if (!Array.isArray(markers) || viewData.length === 0) return [];
    const startBound = fromDate || viewData[0]?.date;
    const endBound = toDate || viewData[viewData.length - 1]?.date;
    return markers
      .filter((m) => {
        if (!m?.date) return false;
        const afterStart = startBound ? m.date >= startBound : true;
        const beforeEnd = endBound ? m.date <= endBound : true;
        return afterStart && beforeEnd;
      })
      .slice(-8);
  }, [markers, fromDate, toDate, viewData]);

  const balances = viewData.map((d) => d.forecast ?? d.history ?? 0);
  const maxBalance = balances.length ? Math.max(...balances) : 1;
  const minBalance = balances.length ? Math.min(...balances) : 0;
  const pad = balances.length
    ? Math.max(Math.abs(maxBalance), Math.abs(minBalance)) * 0.1
    : 1;
  const yDomain = [minBalance - pad, maxBalance + pad];
  const valueOf = (pt) => pt?.forecast ?? pt?.history ?? 0;
  const start = balances.length ? valueOf(viewData.find((v) => v.history !== null && v.history !== undefined) || viewData[0]) || 0 : 0;
  const end = balances.length ? valueOf(viewData[viewData.length - 1]) || 0 : 0;
  const delta = end - start;
  const avgDaily = viewData.length > 1 ? delta / (viewData.length - 1) : 0;
  const avgMonthly = Math.abs(avgDaily * 30);
  const bufferEstimate = avgMonthly ? (end / avgMonthly) : null;
  const startDate = viewData[0]?.date || "—";
  const endDate = viewData[viewData.length - 1]?.date || "—";
  const fmt = (v) => (isNaN(v) ? "—" : Math.round(v).toLocaleString());
  const firstForecastDate = forecastData[0]?.date || null;

  const empty = viewData.length === 0;

  const recommendations = useMemo(() => {
    const recs = [];
    if (bufferEstimate !== null && bufferEstimate < 1) {
      recs.push({
        title: "Подушка < 1 месяца",
        detail: `Запаса хватит примерно на ${(bufferEstimate * 30).toFixed(0)} дней — сократите необязательные траты и отложите переводов.`,
        severity: "high",
      });
    } else if (bufferEstimate !== null && bufferEstimate < 3) {
      recs.push({
        title: "Подушка истощается",
        detail: `Финансовой подушки хватит на ${bufferEstimate.toFixed(1)} мес. Подумайте об ограничении категорий с высокими расходами.`,
        severity: "medium",
      });
    }
    if (delta < 0 && end < start) {
      recs.push({
        title: "Прогноз уходит в минус",
        detail: `Баланс может снизиться на ${fmt(Math.abs(delta))} ₽. Рассмотрите перенос обязательных платежей или пополнение счёта.`,
        severity: "high",
      });
    }
    if (visibleMarkers.some((m) => m.kind === "income")) {
      const lastIncome = [...visibleMarkers].reverse().find((m) => m.kind === "income");
      if (lastIncome) {
        recs.push({
          title: "Регулярное поступление",
          detail: `Последнее крупное поступление было ${lastIncome.date}. Используйте его как ориентир для планирования выплат.`,
          severity: "info",
        });
      }
    }
    if (recs.length === 0) {
      recs.push({
        title: "Баланс под контролем",
        detail: "Прогноз и подушка стабильны. Можно продолжать текущий курс расходов.",
        severity: "success",
      });
    }
    return recs;
  }, [bufferEstimate, delta, end, start, visibleMarkers]);

  // Опции для CustomSelect
  const modelOptions = modelOrder
    .filter((value) => modelMeta[value])
    .map((value) => ({ value, label: modelMeta[value].label }));

  const sortKeyOptions = [
    { value: "date", label: "Дата" },
    { value: "balance", label: "Прогноз" },
    { value: "lower", label: "CI нижн." },
    { value: "upper", label: "CI верхн." },
  ];

  const sortDirOptions = [
    { value: "asc", label: "Возр." },
    { value: "desc", label: "Убыв." },
  ];

  const handleExportForecast = async () => {
    try {
      setExporting(true);
      const api = await import("../api/client");
      const blob = await api.exportForecastCsv({
        horizon,
        model,
        startDate: fromDate || undefined,
      });
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.setAttribute("download", `forecast_${model}.csv`);
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
    } catch (e) {
      console.warn("Не удалось скачать прогноз", e);
    } finally {
      setExporting(false);
    }
  };

  return (
    <section>
      <div className="section-header">
        <div>
          <h2>
            <FiActivity className="icon-inline" />
            Прогноз
          </h2>
          <p>
            Движение баланса, доверительный интервал и ключевые цифры горизонта.
          </p>
        </div>
        <div className="pill soft">
          Диапазон: {startDate} → {endDate} · точек прогноза: {forecastData.length || "—"}
        </div>
      </div>

      <div className="card controls">
        <div className="filter-group toggle">
          <label className="label-inline">
            <FiActivity className="icon-inline" />
            Показывать CI
          </label>
          <input
            type="checkbox"
            checked={showCi}
            onChange={(e) => setShowCi(e.target.checked)}
          />
        </div>
        <div className="filter-group">
          <label className="label-inline">
            <FiSettings className="icon-inline" />
            Модель прогноза
          </label>
          <CustomSelect
            value={model}
            onChange={setModel}
            options={modelOptions}
            placeholder="Выбрать модель"
          />
        </div>
        <div className="filter-group">
          <label className="label-inline">
            <FiCalendar className="icon-inline" />
            Дата начала
          </label>
          <input
            type="date"
            value={fromDate}
            onChange={(e) => setFromDate(normalizeInputDate(e.target.value))}
          />
        </div>
        <div className="filter-group">
          <label className="label-inline">
            <FiCalendar className="icon-inline" />
            Дата конца
          </label>
          <input
            type="date"
            value={toDate}
            onChange={(e) => setToDate(normalizeInputDate(e.target.value))}
          />
        </div>
        <div className="actions">
          <button className="primary" onClick={refresh} disabled={loading}>
            <FiRefreshCw className="btn-icon" />
            {loading ? "Обновляем..." : "Обновить прогноз"}
          </button>
          <button
            className="ghost"
            onClick={() => {
              setFromDate("");
              setToDate("");
            }}
          >
            <FiRotateCcw className="btn-icon" />
            Сбросить даты
          </button>
          <button className="ghost" onClick={handleExportForecast} disabled={exporting || !hasFilter}>
            <FiDownload className="btn-icon" />
            {exporting ? "Формируем CSV" : "Скачать прогноз"}
          </button>
        </div>
      </div>

      {!hasFilter ? (
        <div className="card gradient tile">
          <h3>
            <FiAlertTriangle className="icon-inline" />
            Укажите диапазон дат
          </h3>
          <p className="muted">Выберите дату начала и конца, затем нажмите «Обновить прогноз».</p>
        </div>
      ) : empty ? (
        <div className="card gradient tile">
          <h3>
            <FiAlertTriangle className="icon-inline" />
            Данных нет в выбранном окне
          </h3>
          <p className="muted">
            Проверьте формат дат (гггг-мм-дд или дд.мм.гггг) и попробуйте увеличить диапазон.
          </p>
          {firstForecastDate && (
            <p className="muted">
              Прогноз начинается с {firstForecastDate}. Расширьте «Дата конца», чтобы увидеть прогноз.
            </p>
          )}
        </div>
      ) : (
        <div className="forecast-grid">
          <div className="card gradient tile wide">
            <div className="section-header">
          <h3>
            <FiActivity className="icon-inline" />
            График баланса
          </h3>
          <div className="pill soft sm">
            {startDate} → {endDate}
          </div>
        </div>
            <p className="muted">
              {modelMeta[model]?.description ||
                "Генерация прогноза по выбранной модели и доверительным интервалам."}
            </p>
            <div className="line-chart" style={{ height: 420 }} key={refreshKey}>
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart
                  data={viewData}
                  margin={{ top: 10, right: 24, left: 0, bottom: 10 }}
                >
                  <defs>
                    <linearGradient id="ciArea" x1="0" x2="0" y1="0" y2="1">
                      <stop offset="0%" stopColor="rgba(15,179,107,0.32)" />
                      <stop offset="100%" stopColor="rgba(15,179,107,0.05)" />
                    </linearGradient>
                    <linearGradient id="historyArea" x1="0" x2="0" y1="0" y2="1">
                      <stop offset="0%" stopColor="rgba(255,255,255,0.4)" />
                      <stop offset="100%" stopColor="rgba(255,255,255,0.05)" />
                    </linearGradient>
                  </defs>
                  <CartesianGrid stroke="rgba(255,255,255,0.08)" />
                  <XAxis
                    dataKey="date"
                    tick={{ fill: "#cde7d4" }}
                    tickMargin={8}
                    minTickGap={20}
                  />
                  <YAxis tick={{ fill: "#cde7d4" }} tickMargin={8} domain={yDomain} />
                  <Tooltip
                    contentStyle={{
                      background: "rgba(12, 25, 18, 0.92)",
                      border: "1px solid rgba(255,255,255,0.15)",
                    }}
                    labelStyle={{ color: "#e5ffe9", fontWeight: 600 }}
                    formatter={(value, name) => [
                      fmt(value),
                      name === "balance"
                        ? "Баланс"
                        : name === "upper"
                          ? "Upper CI"
                          : name === "lower"
                            ? "Lower CI"
                            : name === "forecast"
                              ? "Прогноз"
                              : name === "history"
                                ? "Факт"
                                : name,
                    ]}
                  />
                  <Legend />
                  {visibleMarkers.map((marker) => (
                    <ReferenceLine
                      key={`${marker.kind}-${marker.date}-${marker.label}`}
                      x={marker.date}
                      stroke={marker.kind === "income" ? "#7dffb5" : "#ff9a8d"}
                      strokeDasharray="3 3"
                      label={{
                        value: marker.label,
                        position: "top",
                        fill: marker.kind === "income" ? "#7dffb5" : "#ff9a8d",
                        fontSize: 10,
                      }}
                    />
                  ))}
                  {showCi && (
                    <Area
                      type="monotone"
                      dataKey="upper"
                      stroke="none"
                      fill="url(#ciArea)"
                      activeDot={false}
                      legendType="none"
                      baseLine={(pt) => pt.lower ?? pt.forecast ?? pt.history}
                      connectNulls
                      name="CI"
                    />
                  )}
                  <Area
                    type="monotone"
                    dataKey="forecast"
                    stroke="none"
                    fill="rgba(125, 255, 193, 0.18)"
                    activeDot={false}
                    legendType="none"
                    connectNulls
                    name="Прогноз"
                  />
                  <Area
                    type="monotone"
                    dataKey="history"
                    stroke="none"
                    fill="url(#historyArea)"
                    activeDot={false}
                    legendType="none"
                    connectNulls
                    name="Факт"
                  />
                  <Line
                    type="monotone"
                    dataKey="history"
                    stroke="#ffffff"
                    strokeWidth={4}
                    strokeOpacity={0.98}
                    dot={{ r: 6, fill: "#ffffff", strokeWidth: 0, filter: "drop-shadow(0 0 8px #ffffff)" }}
                    activeDot={{ r: 9, stroke: "#0f1f17", strokeWidth: 2 }}
                    connectNulls
                    name="Факт"
                  />
                  <Scatter
                    data={viewData.filter((d) => d.history !== null && d.history !== undefined)}
                    fill="#ffffff"
                    name="Факт точки"
                    shape="circle"
                    dataKey="history"
                    legendType="circle"
                    line={false}
                    isAnimationActive={false}
                    r={6}
                  />
                  <Line
                    type="monotone"
                    dataKey="forecast"
                    stroke="#b2ffe0"
                    strokeWidth={4}
                    strokeDasharray="4 4"
                    strokeOpacity={0.95}
                    dot={{ r: 6, fill: "#b2ffe0", strokeWidth: 0, filter: "drop-shadow(0 0 6px #b2ffe0)" }}
                    activeDot={{ r: 8, stroke: "#0f1f17", strokeWidth: 2 }}
                    connectNulls
                    name="Прогноз"
                    animationDuration={600}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
            {forecastOutOfRange && (
              <p className="muted" style={{ marginTop: 8 }}>
                Прогноз вне выбранного диапазона дат: показан полный прогноз модели.
              </p>
            )}
          </div>

          <div className="card gradient tile">
            <h3>Сводка горизонта</h3>
            <div className="kpi-grid">
              <div className="kpi">
                <div className="muted">Стартовый баланс</div>
                <strong>{fmt(start)}</strong>
              </div>
              <div className="kpi">
                <div className="muted">Конечный баланс</div>
                <strong>{fmt(end)}</strong>
              </div>
              <div className="kpi">
                <div className="muted">Δ за горизонт</div>
                <strong className={delta >= 0 ? "pos" : "neg"}>
                  {fmt(delta)}
                </strong>
              </div>
              <div className="kpi">
                <div className="muted">Средн. в день</div>
                <strong className={avgDaily >= 0 ? "pos" : "neg"}>
                  {fmt(avgDaily)}
                </strong>
              </div>
              <div className="kpi">
                <div className="muted">Дата старта</div>
                <strong>{startDate}</strong>
              </div>
              <div className="kpi">
                <div className="muted">Дата конца</div>
                <strong>{endDate}</strong>
              </div>
            </div>
          </div>

          <div className="card gradient tile">
            <h3>Рекомендации</h3>
            <ul className="simple-list">
              {recommendations.map((rec, idx) => (
                <li key={`${rec.title}-${idx}`}>
                  <strong>
                    {rec.title}
                    {" "}
                    <span className={`badge ${rec.severity || "info"}`}>{rec.severity || "info"}</span>
                  </strong>
                  <span>{rec.detail}</span>
                </li>
              ))}
            </ul>
          </div>

          <div className="card gradient tile ultra-wide">
            <h3>Таблица прогнозов</h3>
            <div className="table-controls">
              <input
                type="text"
                placeholder="Поиск по дате или значению"
                value={tableSearch}
                onChange={(e) => setTableSearch(e.target.value)}
              />
              <CustomSelect
                value={sortKey}
                onChange={setSortKey}
                options={sortKeyOptions}
                placeholder="Сортировка по"
                style={{ width: '150px' }}
              />
              <CustomSelect
                value={sortDir}
                onChange={setSortDir}
                options={sortDirOptions}
                placeholder="Направление"
                style={{ width: '120px' }}
              />
            </div>
            <div className="forecast-table-wrap">
              <table className="forecast-table">
                <thead>
                  <tr>
                    <th>#</th>
                    <th>Дата</th>
                    <th className="right">Прогноз, ₽</th>
                    <th className="right">CI нижн., ₽</th>
                    <th className="right">CI верхн., ₽</th>
                  </tr>
                </thead>
                <tbody>
                  {processedForecast.map((pt, idx) => {
                    return (
                      <tr key={pt.date}>
                        <td className="muted">{idx + 1}</td>
                        <td>{pt.date}</td>
                        <td className="right strong">{fmt(pt.balance)}</td>
                        <td className="right muted">{fmt(pt.lower ?? pt.balance)}</td>
                        <td className="right muted">{fmt(pt.upper ?? pt.balance)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

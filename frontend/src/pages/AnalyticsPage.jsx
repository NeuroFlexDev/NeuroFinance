import { useEffect, useMemo, useState } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  Cell,
} from "recharts";
import state1 from "../assets/loza/состояние 1.svg";
import state2 from "../assets/loza/состояние 2.svg";
import state3 from "../assets/loza/состояние 3.svg";
import state4 from "../assets/loza/состояние 4.svg";

export default function AnalyticsPage({ data, forecast }) {
  const [filterCategory, setFilterCategory] = useState("Все");
  const [timeFrame, setTimeFrame] = useState("all");
  const [showForecast, setShowForecast] = useState(true);
  const [chartType, setChartType] = useState("line");
  const alerts = data.alerts || [];
  const forecastPoints = Array.isArray(forecast?.points) ? forecast.points : forecast || [];
  const lozaStates = [state1, state2, state3, state4];
  const [fadeKey, setFadeKey] = useState(0);

  const categoryOptions = useMemo(
    () => ["Все", ...new Set(data.by_category.map((c) => c.category))],
    [data.by_category],
  );

  const filteredCategories = useMemo(() => {
    return data.by_category
      .filter((c) =>
        filterCategory === "Все" ? true : c.category === filterCategory,
      )
      .sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount));
  }, [data.by_category, filterCategory]);

  const maxAmount = Math.max(...filteredCategories.map((c) => Math.abs(c.amount)), 1);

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

  const forecastSeries = useMemo(
    () =>
      forecastPoints.map((p) => ({
        date: p.date,
        forecast: p.balance,
        balance: null,
        lower: p.lower,
        upper: p.upper,
      })),
    [forecastPoints],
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

  const forecastDelta = useMemo(() => {
    if (!forecastSeries.length) return null;
    const first = forecastSeries[0].forecast ?? 0;
    const last = forecastSeries[forecastSeries.length - 1].forecast ?? 0;
    return last - first;
  }, [forecastSeries]);

  const computedLozaIndex = useMemo(() => {
    if (bufferMonths === null || bufferMonths === undefined) return 1;
    if (bufferMonths >= 6) return 0;
    if (bufferMonths >= 3) return 1;
    if (bufferMonths >= 1) return 2;
    return 3;
  }, [bufferMonths]);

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

  const topCategories = useMemo(() => {
    const expenses = filteredCategories.filter((c) => c.amount < 0);
    const source = expenses.length ? expenses : filteredCategories;
    return source.slice(0, 3).map((c) => {
      const base = expenses.reduce((acc, cur) => acc + Math.abs(cur.amount), 0);
      const share = base > 0 ? Math.round((Math.abs(c.amount) / base) * 100) : 0;
      return { ...c, share };
    });
  }, [filteredCategories]);

  return (
    <section>
      <div className="section-header">
        <div>
          <h2>
            <span className="icon-badge">AI</span>
            Аналитика
            <span className="info-icon" title="Подсказки по разделу">
              i
              <span className="tooltip">
                Здесь собраны все ключевые показатели: баланс и прогноз, подушка, расходы и предупреждения. Наводите на элементы или легенду, чтобы увидеть детали, и нажимайте на легенду, чтобы скрыть линии.
              </span>
            </span>
          </h2>
          <p>
            Графики и прогнозы о том, что происходит с балансом и подушкой, куда уходят деньги. Легенда на графике выключает/включает линии.
          </p>
        </div>
        <div className="pill soft">Актуальные данные</div>
      </div>

      <div className="analytics-grid kpi-grid">
        <div className="card gradient tile">
          <h3>
            <span className="icon-badge">K</span>
            Ключевые показатели
            <span className="info-icon">
              i
              <span className="tooltip">
                Подушка в месяцах показывает запас прочности при текущих расходах. Здесь быстрый обзор состояния.
              </span>
            </span>
          </h3>
          <div className="stats">
            <div>
              <div className="muted">Всего транзакций</div>
              <strong>{totalTx}</strong>
            </div>
            <div>
              <div className="muted">Баланс</div>
              <strong>{net.toLocaleString()}</strong>
            </div>
            <div>
              <div className="muted">Подушка (мес)</div>
              <strong>
                {bufferMonths?.toFixed ? bufferMonths.toFixed(1) : bufferMonths}
              </strong>
            </div>
            <div>
              <div className="muted">Ручных правок</div>
              <strong>{manualEdits}</strong>
            </div>
            <div>
              <div className="muted">Требует проверки</div>
              <strong>{needsReview}</strong>
            </div>
            <div>
              <div className="muted">Актуальность</div>
              <strong>{lastDate || "—"}</strong>
            </div>
          </div>
        </div>

        <div className="card gradient tile">
          <h3>
            <span className="icon-badge">P</span>
            Прогноз (коротко)
            <span className="info-icon">
              i
              <span className="tooltip">
                Изменение — разница начала и конца прогноза. Доверительный интервал показывает границы модели.
              </span>
            </span>
          </h3>
          <div className="quick-forecast">
            <div>
              <div className="muted">Изменение прогноза</div>
              <strong className={forecastDelta >= 0 ? "pos" : "neg"}>
                {forecastDelta !== null ? forecastDelta.toLocaleString() : "—"}
              </strong>
            </div>
            <div>
              <div className="muted">Конец периода</div>
              <strong>
                {forecastSeries?.[forecastSeries.length - 1]?.date || "—"}
              </strong>
            </div>
            <div>
              <div className="muted">Диапазон (min / max)</div>
              <strong>
                {forecastSeries?.[0]?.lower !== undefined
                  ? `${Math.round(forecastSeries[0].lower)} / ${Math.round(
                      forecastSeries[forecastSeries.length - 1]?.upper || 0,
                    )}`
                  : "—"}
              </strong>
            </div>
            <div>
              <div className="muted">Завтра</div>
              <strong>
                {horizonSnap.tomorrow?.forecast !== undefined
                  ? `${Math.round(horizonSnap.tomorrow.forecast).toLocaleString()} ₽`
                  : "—"}
              </strong>
            </div>
            <div>
              <div className="muted">Через месяц</div>
              <strong>
                {horizonSnap.month?.forecast !== undefined
                  ? `${Math.round(horizonSnap.month.forecast).toLocaleString()} ₽`
                  : "—"}
              </strong>
            </div>
            <div>
              <div className="muted">Через год</div>
              <strong>
                {horizonSnap.year?.forecast !== undefined
                  ? `${Math.round(horizonSnap.year.forecast).toLocaleString()} ₽`
                  : "—"}
              </strong>
            </div>
          </div>
        </div>

        <div className="card gradient tile loza-card">
          <h3>
            <span className="icon-badge">B</span>
            Подушка и устойчивость
            <span className="info-icon">
              i
              <span className="tooltip">
                Подушка в месяцах и средний расход помогают понять запас прочности: чем больше подушка, тем спокойнее бюджет.
              </span>
            </span>
          </h3>
          <div className="stats">
            <div>
              <div className="muted">Подушка (мес)</div>
              <strong>
                {bufferMonths?.toFixed ? bufferMonths.toFixed(1) : bufferMonths}
              </strong>
            </div>
            <div>
              <div className="muted">Средний расход / мес</div>
              <strong>{avgMonthlySpend?.toLocaleString?.() || "—"}</strong>
            </div>
            <div>
              <div className="muted">Рекомендация</div>
              <strong>{bufferMonths < 3 ? "Увеличить резерв" : "OK"}</strong>
            </div>
          </div>
          <div className="loza-visual">
            <img
              className={`fade-swap ${lozaFade ? "fade-out" : "fade-in"}`}
              src={lozaStates[lozaIndex]}
              alt="Состояние бюджета"
            />
            <div className="muted small">Визуал состояния: чем суше лоза, тем хуже подушка.</div>
            <div className="loza-slider">
              <label className="muted">Посмотреть другие состояния</label>
              <input
                type="range"
                min={0}
                max={lozaStates.length - 1}
                value={lozaIndex}
                onChange={(e) => setLozaIndex(Number(e.target.value))}
              />
              <div className="muted small">Текущее: {lozaIndex + 1}/{lozaStates.length}</div>
            </div>
          </div>
        </div>

      </div>

      {/* Recharts блоки (актуальные графики) */}
      <div className="analytics-grid">
        <div className="card gradient tile wide">
          <h3>
            <span className="icon-badge">P</span>
            История баланса и прогноз
          </h3>
          <div className="chart-block">
            {hasChartData ? (
              <ResponsiveContainer width="100%" height={340}>
                <AreaChart data={mergedSeries} margin={{ top: 10, right: 40, left: 16, bottom: 24 }}>
                  <defs>
                    <linearGradient id="areaFill" x1="0" x2="0" y1="0" y2="1">
                      <stop offset="0%" stopColor="rgba(55,255,155,0.35)" />
                      <stop offset="100%" stopColor="rgba(55,255,155,0.05)" />
                    </linearGradient>
                  </defs>
                  <CartesianGrid stroke="rgba(255,255,255,0.08)" />
                  <XAxis dataKey="date" tick={{ fill: "#cde7d4" }} tickMargin={12} minTickGap={28} angle={-10} dy={10} />
                  <YAxis tick={{ fill: "#cde7d4" }} tickMargin={12} width={70} />
                  <Tooltip
                    contentStyle={{ background: "rgba(12,25,18,0.92)", border: "1px solid rgba(255,255,255,0.12)" }}
                    labelStyle={{ color: "#e5ffe9", fontWeight: 600 }}
                    formatter={(value, name) => [
                      value?.toLocaleString?.() ?? value,
                      name === "balance" ? "Баланс" : "Прогноз",
                    ]}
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
        <div className="card gradient tile">
          <h3>Категории (Bar)</h3>
          <div className="chart-block">
            <ResponsiveContainer width="100%" height={280}>
              <BarChart data={filteredCategories.slice(0, 10)} margin={{ top: 10, right: 32, left: 16, bottom: 24 }}>
                <CartesianGrid stroke="rgba(255,255,255,0.08)" />
                <XAxis dataKey="category" tick={{ fill: "#cde7d4" }} tickMargin={12} minTickGap={16} interval={0} angle={-15} height={60} />
                <YAxis tick={{ fill: "#cde7d4" }} tickMargin={12} width={70} />
                <Tooltip
                  contentStyle={{ background: "rgba(12,25,18,0.92)", border: "1px solid rgba(255,255,255,0.12)" }}
                  labelStyle={{ color: "#e5ffe9", fontWeight: 600 }}
                  formatter={(value) => [Math.round(value).toLocaleString(), "Сумма"]}
                />
                <Legend />
                <Bar dataKey="amount" fill="#37ff9b" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>
    </section>
  );
}

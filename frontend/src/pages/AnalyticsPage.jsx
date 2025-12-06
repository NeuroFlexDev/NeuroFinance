import { useMemo, useState } from "react";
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

export default function AnalyticsPage({ data, forecast }) {
  const [filterCategory, setFilterCategory] = useState("Все");
  const [timeFrame, setTimeFrame] = useState("all");
  const [showForecast, setShowForecast] = useState(true);
  const [chartType, setChartType] = useState("line");
  const alerts = data.alerts || [];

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
      (forecast || []).map((p) => ({
        date: p.date,
        forecast: p.balance,
        balance: null,
      })),
    [forecast],
  );

  const mergedSeries = useMemo(() => {
    const map = new Map();
    chartSeries.forEach((p) => map.set(p.date, { ...p }));
    forecastSeries.forEach((p) => {
      const prev = map.get(p.date) || { date: p.date, balance: null, forecast: null };
      map.set(p.date, { ...prev, forecast: p.forecast });
    });
    return Array.from(map.values()).sort((a, b) => (a.date > b.date ? 1 : -1));
  }, [chartSeries, forecastSeries]);

  // KPI
  const totalTx = data.summary?.total_transactions || 0;
  const totalAmount = data.summary?.total_amount || 0;
  const bufferMonths = data.summary?.buffer_months || 0;
  const needsReview = data.summary?.needs_review || 0;
  const manualEdits = data.summary?.manual_edits || 0;
  const lastDate = data.summary?.last_date || "";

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
          </h2>
          <p>
            Графики, статистика, прогнозы, интерактивная интерпретация и
            геймификация.
          </p>
        </div>
        <div className="pill soft">Актуальные данные</div>
      </div>

      <div className="analytics-grid">
        <div className="card gradient tile">
          <h3>
            <span className="icon-badge">K</span>
            Общие KPI
          </h3>
          <div className="stats">
            <div>
              <div className="muted">Всего транзакций</div>
              <strong>{totalTx}</strong>
            </div>
            <div>
              <div className="muted">Сумма</div>
              <strong>{totalAmount.toLocaleString()}</strong>
            </div>
            <div>
              <div className="muted">Подушка (мес)</div>
              <strong>
                {bufferMonths?.toFixed ? bufferMonths.toFixed(1) : bufferMonths}
              </strong>
            </div>
            <div>
              <div className="muted">Needs review</div>
              <strong>{needsReview}</strong>
            </div>
            <div>
              <div className="muted">Ручных правок</div>
              <strong>{manualEdits}</strong>
            </div>
            <div>
              <div className="muted">Актуальность</div>
              <strong>{lastDate || "—"}</strong>
            </div>
          </div>
        </div>
        <div className="card gradient tile">
          <h3>Alerts</h3>
          <ul className="list alerts">
            {alerts.map((a, idx) => (
              <li key={idx}>
                <span className={`badge ${a.severity}`}>{a.severity}</span>
                <div>
                  <div className="alert-title">{a.title}</div>
                  <div className="alert-detail">{a.detail}</div>
                </div>
              </li>
            ))}
          </ul>
        </div>
      </div>

      <div className="card controls">
        <div className="filter-group">
          <label>Категория</label>
          <select
            value={filterCategory}
            onChange={(e) => setFilterCategory(e.target.value)}
          >
            {categoryOptions.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>
        <div className="filter-group">
          <label>Период</label>
          <select
            value={timeFrame}
            onChange={(e) => setTimeFrame(e.target.value)}
          >
            <option value="all">Весь период</option>
            <option value="90">90 дней</option>
            <option value="30">30 дней</option>
          </select>
        </div>
        <div className="filter-group">
          <label>Тип графика</label>
          <select
            value={chartType}
            onChange={(e) => setChartType(e.target.value)}
          >
            <option value="line">Линия</option>
            <option value="area">Площадь</option>
            <option value="bars">Столбцы</option>
          </select>
        </div>
        <div className="filter-group toggle">
          <label>Прогноз</label>
          <input
            type="checkbox"
            checked={showForecast}
            onChange={(e) => setShowForecast(e.target.checked)}
          />
        </div>
      </div>

      {/* Recharts блоки (актуальные графики) */}
      <div className="analytics-grid">
        <div className="card gradient tile wide">
          <h3>
            <span className="icon-badge">P</span>
            Баланс + прогноз (Recharts)
          </h3>
          <div className="chart-block">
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
                    stroke="#7dffc1"
                    strokeDasharray="4 4"
                    strokeWidth={3}
                    dot={{ r: 4, fill: "#7dffc1", strokeWidth: 0 }}
                    activeDot={{ r: 6, stroke: "#0f1f17", strokeWidth: 2 }}
                    name="Прогноз"
                    connectNulls
                  />
                )}
              </AreaChart>
            </ResponsiveContainer>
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
        <div className="card gradient tile">
          <h3>Топ-5 (Pie)</h3>
          <div className="chart-block">
            <ResponsiveContainer width="100%" height={280}>
              <PieChart>
                <Pie
                  data={topCategories}
                  dataKey="share"
                  nameKey="category"
                  cx="50%"
                  cy="50%"
                  innerRadius={50}
                  outerRadius={80}
                  paddingAngle={2}
                  label={({ name, percent }) => `${name} ${(percent * 100).toFixed(0)}%`}
                >
                  {topCategories.map((_, idx) => (
                    <Cell
                      key={idx}
                      fill={["#37ff9b", "#0fb36b", "#7dffc1", "#2bd087", "#1a7a4f"][idx % 5]}
                    />
                  ))}
                </Pie>
                <Tooltip
                  contentStyle={{ background: "rgba(12,25,18,0.92)", border: "1px solid rgba(255,255,255,0.12)" }}
                  labelStyle={{ color: "#e5ffe9", fontWeight: 600 }}
                  formatter={(value, name, { payload }) => [
                    `${value}%`,
                    `${payload.category} (${Math.round(payload.amount).toLocaleString()} ₽)`,
                  ]}
                />
              </PieChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>
    </section>
  );
}

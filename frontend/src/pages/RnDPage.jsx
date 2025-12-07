import { useEffect, useState } from "react";
import CustomSelect from "../components/CustomSelect/CustomSelect";
// import { FiFlask } from "react-icons/fi";

const experiments = {
  core: [
    {
      title: "CatBoost",
      metrics: {
        accuracy: "0.929",
        macro_f1: "0.568",
        weighted_f1: "0.927",
        precision_w: "0.928",
        recall_w: "0.929",
      },
      desc: "Лучший бустинг на табличных фичах + TF-IDF по RefNo, p(class|RefNo), суммы/логи/бинны.",
      confusion: [
        [45, 2, 1],
        [3, 38, 4],
        [0, 2, 56],
      ],
      shap: [
        "p(class|RefNo)",
        "log_amount",
        "amount",
        "withdrawal_bin",
        "deposit_bin",
        "TF-IDF comp.1",
      ],
    },
    {
      title: "CatBoost (Group CV)",
      metrics: {
        accuracy: "0.925",
        macro_f1: "0.527",
        weighted_f1: "0.913",
        precision_w: "0.903",
        recall_w: "0.925",
      },
      desc: "Стратифицированный GroupKFold по RefNo для защиты от утечек.",
    },
    {
      title: "CatBoost без RefNo",
      metrics: {
        accuracy: "0.923",
        macro_f1: "0.627",
        weighted_f1: "0.919",
        precision_w: "0.918",
        recall_w: "0.923",
      },
      desc: "GroupKFold без текста и p(class|RefNo): только суммы/баланс/бины.",
    },
    {
      title: "LightGBM",
      metrics: {
        accuracy: "0.912",
        macro_f1: "0.494",
        weighted_f1: "0.911",
        precision_w: "0.913",
        recall_w: "0.912",
      },
      desc: "Близок к CatBoost, но чуть ниже по метрикам.",
    },
    {
      title: "Feature сет",
      metrics: { accuracy: "0.803", macro_f1: "0.391", weighted_f1: "0.782" },
      desc: "TF-IDF + суммы/логи/бинны + правило p(class|RefNo).",
    },
    {
      title: "Baseline TF-IDF",
      metrics: {
        accuracy: "0.446-0.633",
        macro_f1: "0.309-0.353",
        weighted_f1: "0.509-0.564",
      },
      desc: "Линейные/SVM/деревья на TF-IDF по RefNo.",
    },
  ],
  imbalance: [
    {
      title: "CatBoost (class_weights)",
      metrics: {
        accuracy: "0.912",
        macro_f1: "0.538",
        weighted_f1: "0.919",
        precision_w: "0.932",
        recall_w: "0.912",
      },
      desc: "Лучший баланс по inverse freq.",
    },
    {
      title: "CatBoost (cost-sensitive α=2.0)",
      metrics: {
        accuracy: "0.932",
        macro_f1: "0.705",
        weighted_f1: "0.935",
        precision_w: "0.944",
        recall_w: "0.932",
      },
      desc: "Подбор α усиливает редкие классы.",
    },
    {
      title: "RF (class_weight)",
      metrics: { accuracy: "0.881", macro_f1: "0.481", weighted_f1: "0.877" },
      desc: "Бустингов ниже.",
    },
    {
      title: "LR + SMOTE",
      metrics: { accuracy: "0.548", macro_f1: "0.381", weighted_f1: "0.560" },
      desc: "Сильно уступает бустингам.",
    },
  ],
  calibration: [
    {
      title: "LightGBM calibration",
      metrics: {
        base: "acc 0.915 / ECE 0.079",
        iso: "acc 0.922 / ECE 0.020",
        sig: "acc 0.915 / ECE 0.057",
      },
      desc: "Isotonic улучшает ECE/Brier, режет macro-F1; использовать для confidence.",
    },
    {
      title: "CatBoost calibration",
      metrics: {
        base: "acc 0.935 / ECE 0.032",
        iso: "acc 0.929 / ECE 0.009",
        sig: "acc 0.922 / ECE 0.039",
      },
      desc: "Отдельная калиброванная голова для UI.",
    },
    {
      title: "LR calibration",
      metrics: {
        base: "acc 0.656 / ECE 0.221",
        iso: "acc 0.633 / ECE 0.019",
        sig: "acc 0.639 / ECE 0.022",
      },
      desc: "ECE сильно падает, но скор падает тоже.",
    },
  ],
  time: [
    {
      title: "CatBoost time-based",
      metrics: { accuracy: "0.921", macro_f1: "0.617", weighted_f1: "0.914" },
      desc: "Train=80% по дате, Test=20% — нет дрейфа.",
    },
  ],
};

const comparison = [
  {
    name: "CatBoost (base)",
    acc: 0.929,
    macro: 0.568,
    weighted: 0.927,
    ece: 0.032,
    brier: 0.019,
  },
  {
    name: "CatBoost (Group CV)",
    acc: 0.925,
    macro: 0.527,
    weighted: 0.913,
    ece: 0.032,
    brier: 0.019,
  },
  {
    name: "CatBoost (no RefNo)",
    acc: 0.923,
    macro: 0.627,
    weighted: 0.919,
    ece: 0.032,
    brier: 0.019,
  },
  {
    name: "CatBoost iso-calibrated",
    acc: 0.929,
    macro: 0.312,
    weighted: 0.914,
    ece: 0.009,
    brier: 0.02,
  },
  {
    name: "CatBoost sig-calibrated",
    acc: 0.922,
    macro: 0.31,
    weighted: 0.907,
    ece: 0.039,
    brier: 0.021,
  },
  {
    name: "LightGBM (base)",
    acc: 0.915,
    macro: 0.495,
    weighted: 0.915,
    ece: 0.079,
    brier: 0.026,
  },
  {
    name: "LightGBM iso-calibrated",
    acc: 0.922,
    macro: 0.31,
    weighted: 0.907,
    ece: 0.02,
    brier: 0.021,
  },
  {
    name: "LightGBM sig-calibrated",
    acc: 0.915,
    macro: 0.418,
    weighted: 0.904,
    ece: 0.057,
    brier: 0.022,
  },
  {
    name: "CatBoost cost-sensitive α=2.0",
    acc: 0.932,
    macro: 0.705,
    weighted: 0.935,
    ece: 0.032,
    brier: 0.019,
  },
  {
    name: "CatBoost class_weights",
    acc: 0.912,
    macro: 0.538,
    weighted: 0.919,
    ece: 0.032,
    brier: 0.019,
  },
];

const perClassRecall = {
  "CatBoost cost-sensitive α=2.0": [
    { cls: "Food", val: 0.94 },
    { cls: "Misc", val: 0.93 },
    { cls: "Rent", val: 1.0 },
    { cls: "Salary", val: 1.0 },
    { cls: "Shopping", val: 0.83 },
    { cls: "Transport", val: 0.0 },
  ],
  "CatBoost (base)": [
    { cls: "Food", val: 0.9 },
    { cls: "Misc", val: 0.89 },
    { cls: "Rent", val: 0.95 },
    { cls: "Salary", val: 0.96 },
    { cls: "Shopping", val: 0.78 },
    { cls: "Transport", val: 0.35 },
  ],
};

const recallOptions = Object.keys(perClassRecall).map((key) => ({
  value: key,
  label: key,
}));

const navItems = [
  { id: "core", label: "Модели" },
  { id: "imbalance", label: "Балансировка" },
  { id: "calibration", label: "Калибровка" },
  { id: "time", label: "Time split" },
  { id: "downloads", label: "Скачать" },
];

export default function RnDPage() {
  const [active, setActive] = useState(experiments.core[0]);
  const [selectedRecall, setSelectedRecall] = useState(
    "CatBoost cost-sensitive α=2.0",
  );

  useEffect(() => {
    setActive(experiments.core[0]);
  }, []);

  const maxConf = Math.max(...(active.confusion || []).flat(), 1);
  const maxEce = Math.max(...comparison.map((c) => c.ece || 0.001));
  const maxBrier = Math.max(...comparison.map((c) => c.brier || 0.001));

  const downloadExport = async () => {
    try {
      const res = await fetch(
        `${import.meta.env.VITE_API_URL || "http://localhost:8001"}/transactions/export`,
      );
      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.setAttribute("download", "transactions_export.csv");
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
    } catch (e) {
      console.warn("Не удалось скачать экспорт", e);
    }
  };

  const downloadSplit = async (part) => {
    try {
      const res = await fetch(
        `${import.meta.env.VITE_API_URL || "http://localhost:8001"}/transactions/export_split?part=${part}`,
      );
      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.setAttribute("download", `transactions_${part}.csv`);
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
    } catch (e) {
      console.warn("Не удалось скачать split", e);
    }
  };

  const downloadReport = async () => {
    try {
      const res = await fetch("/docs/experiment_report.md");
      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.setAttribute("download", "experiment_report.md");
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
    } catch (e) {
      console.warn("Не удалось скачать отчёт", e);
    }
  };

  return (
    <section>
      <div className="section-header">
        <div>
          <h2>
            {/* <FiFlask className="icon-inline" /> */}
            R&D Отчёт (единая страница)
          </h2>
          <p>
            Эксперименты по текущей выборке (без описаний): модели,
            балансировка, калибровка, временные сплиты и загрузки артефактов.
          </p>
        </div>
        <div className="pill soft">
          Метрики (acc, macro/weighted F1, precision/recall, ECE/Brier)
        </div>
      </div>

      <div className="subnav">
        {navItems.map((n) => (
          <a key={n.id} href={`#${n.id}`} className="pill soft">
            {n.label}
          </a>
        ))}
      </div>

      <section id="core" className="rnd-grid">
        <div className="rnd-menu">
          {experiments.core.map((c) => (
            <button
              key={c.title}
              className={active.title === c.title ? "active" : ""}
              onClick={() => setActive(c)}
            >
              {c.title}
            </button>
          ))}
        </div>
        <div className="card gradient tile rnd-detail">
          <div className="rnd-header">
            <div>
              <h3>{active.title}</h3>
              <p className="muted">{active.desc}</p>
            </div>
            <div className="badge success">Лучшее</div>
          </div>
          <div className="metrics">
            {Object.entries(active.metrics).map(([k, v]) => (
              <div key={k} className="metric">
                <span className="muted">{k}</span>
                <strong>{v}</strong>
              </div>
            ))}
          </div>
          <div className="muted pill soft">
            Данные: RefNo + суммы/баланс, без описаний.
          </div>
          <div className="muted pill soft">
            Фичи: TF-IDF→SVD, amount/log_amount/balance, бины, p(class|RefNo)
            (можно отключить).
          </div>
          <div className="muted pill soft">
            Сплиты train/test в кнопках ниже повторяют протокол GroupKFold по
            RefNo.
          </div>
          <div className="actions">
            <button onClick={downloadExport}>Скачать текущий экспорт</button>
            <button onClick={downloadReport}>Скачать отчёт</button>
            <button onClick={() => downloadSplit("train")}>
              Скачать train
            </button>
            <button onClick={() => downloadSplit("test")}>Скачать test</button>
            <button
              onClick={() => window.open("/docs/imbalance_report.md", "_blank")}
            >
              Балансировка (md)
            </button>
            <button
              onClick={() =>
                window.open("/docs/hypotheses_report.md", "_blank")
              }
            >
              Доп. гипотезы (md)
            </button>
          </div>
          {active.confusion && (
            <div className="confusion">
              <div className="conf-header">
                <h4>Confusion Matrix</h4>
                <span className="muted">
                  Нормализация по абсолютным значениям
                </span>
              </div>
              <div className="conf-grid">
                {active.confusion.map((row, i) =>
                  row.map((val, j) => {
                    const intensity = val / maxConf;
                    return (
                      <div
                        key={`${i}-${j}`}
                        className="conf-cell"
                        style={{
                          background: `rgba(55,255,155,${0.15 + 0.7 * intensity})`,
                        }}
                      >
                        <div className="conf-val">{val}</div>
                      </div>
                    );
                  }),
                )}
              </div>
            </div>
          )}
          {active.shap && (
            <div className="shap-block">
              <h4>SHAP (топ фичей)</h4>
              <div className="chips">
                {active.shap.map((f) => (
                  <span key={f} className="pill soft chip">
                    {f}
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>
      </section>

      <section id="imbalance">
        <div className="section-header">
          <h3>Балансировка / cost-sensitive</h3>
          <p className="muted">
            class_weights, SMOTE, подбор α для редких классов.
          </p>
        </div>
        <div className="cards-grid">
          {experiments.imbalance.map((r) => (
            <div key={r.title} className="card gradient tile">
              <div className="card-header">
                <h4>{r.title}</h4>
                <span className="muted">{r.desc}</span>
              </div>
              <div className="metrics">
                {Object.entries(r.metrics).map(([k, v]) => (
                  <div key={k} className="metric">
                    <span className="muted">{k}</span>
                    <strong>{v}</strong>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </section>

      <section id="calibration">
        <div className="section-header">
          <h3>Калибровка вероятностей</h3>
          <p className="muted">
            Isotonic/Sigmoid для доверия в UI; скор — у базовых голов.
          </p>
        </div>
        <div className="cards-grid">
          {experiments.calibration.map((r) => (
            <div key={r.title} className="card gradient tile">
              <div className="card-header">
                <h4>{r.title}</h4>
                <span className="muted">{r.desc}</span>
              </div>
              <div className="metrics">
                {Object.entries(r.metrics).map(([k, v]) => (
                  <div key={k} className="metric">
                    <span className="muted">{k}</span>
                    <strong>{v}</strong>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </section>

      <section id="calibration-table">
        <div className="section-header">
          <h3>Сводная таблица по моделям</h3>
          <p className="muted">
            Для быстрого сравнения: acc, macro/weighted, ECE, Brier.
          </p>
        </div>
        <div className="table-card card gradient">
          <table className="compact">
            <thead>
              <tr>
                <th>Модель</th>
                <th>acc</th>
                <th>macro-F1</th>
                <th>weighted-F1</th>
                <th>ECE</th>
                <th>Brier</th>
              </tr>
            </thead>
            <tbody>
              {comparison.map((row) => (
                <tr key={row.name}>
                  <td>{row.name}</td>
                  <td>{row.acc.toFixed ? row.acc.toFixed(3) : row.acc}</td>
                  <td>
                    {row.macro.toFixed ? row.macro.toFixed(3) : row.macro}
                  </td>
                  <td>
                    {row.weighted.toFixed
                      ? row.weighted.toFixed(3)
                      : row.weighted}
                  </td>
                  <td>{row.ece ? row.ece.toFixed(3) : "—"}</td>
                  <td>{row.brier ? row.brier.toFixed(3) : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section id="charts">
        <div className="section-header">
          <h3>ECE / Brier и per-class recall</h3>
          <p className="muted">
            Барчарты для сравнения уверенности и качества по редким классам.
          </p>
        </div>
        <div className="cards-grid">
          <div className="card gradient tile">
            <div className="card-header">
              <h4>ECE по моделям</h4>
              <span className="muted">Ниже — лучше.</span>
            </div>
            <div className="bars">
              {comparison.map((c) => (
                <div key={c.name} className="bar-row">
                  <div className="bar-label">{c.name}</div>
                  <div className="bar-track">
                    <div
                      className="bar-fill"
                      style={{
                        width: `${Math.min(100, (c.ece / maxEce) * 100)}%`,
                      }}
                    />
                  </div>
                  <div className="bar-value">
                    {c.ece ? c.ece.toFixed(3) : "—"}
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="card gradient tile">
            <div className="card-header">
              <h4>Brier по моделям</h4>
              <span className="muted">Ниже — лучше.</span>
            </div>
            <div className="bars">
              {comparison.map((c) => (
                <div key={c.name} className="bar-row">
                  <div className="bar-label">{c.name}</div>
                  <div className="bar-track">
                    <div
                      className="bar-fill"
                      style={{
                        width: `${Math.min(100, (c.brier / maxBrier) * 100)}%`,
                      }}
                    />
                  </div>
                  <div className="bar-value">
                    {c.brier ? c.brier.toFixed(3) : "—"}
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="card gradient tile">
            <div className="card-header">
              <h4>Per-class recall</h4>
              <span className="muted">Фокус на редких классах.</span>
            </div>
            <div className="actions">
              <CustomSelect
                value={selectedRecall}
                onChange={setSelectedRecall}
                options={recallOptions}
                placeholder="Выберите модель"
              />
            </div>
            <div className="bars">
              {(perClassRecall[selectedRecall] || []).map((c) => (
                <div key={c.cls} className="bar-row">
                  <div className="bar-label">{c.cls}</div>
                  <div className="bar-track">
                    <div
                      className="bar-fill"
                      style={{ width: `${Math.min(100, c.val * 100)}%` }}
                    />
                  </div>
                  <div className="bar-value">{(c.val * 100).toFixed(1)}%</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      <section id="time">
        <div className="section-header">
          <h3>Time-based split</h3>
          <p className="muted">Оценка на будущих 20% по дате.</p>
        </div>
        <div className="cards-grid">
          {experiments.time.map((r) => (
            <div key={r.title} className="card gradient tile">
              <div className="card-header">
                <h4>{r.title}</h4>
                <span className="muted">{r.desc}</span>
              </div>
              <div className="metrics">
                {Object.entries(r.metrics).map(([k, v]) => (
                  <div key={k} className="metric">
                    <span className="muted">{k}</span>
                    <strong>{v}</strong>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </section>

      <section id="downloads">
        <div className="section-header">
          <h3>Загрузки артефактов</h3>
          <p className="muted">Экспорт, сплиты, отчёты.</p>
        </div>
        <div className="actions">
          <button onClick={downloadExport}>Скачать текущий экспорт</button>
          <button onClick={() => downloadSplit("train")}>Скачать train</button>
          <button onClick={() => downloadSplit("test")}>Скачать test</button>
          <button onClick={downloadReport}>Скачать основной отчёт</button>
          <button
            onClick={() => window.open("/docs/imbalance_report.md", "_blank")}
          >
            Балансировка (md)
          </button>
          <button
            onClick={() => window.open("/docs/hypotheses_report.md", "_blank")}
          >
            Доп. гипотезы (md)
          </button>
        </div>
      </section>
    </section>
  );
}

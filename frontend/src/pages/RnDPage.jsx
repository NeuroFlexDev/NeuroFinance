import { useMemo, useState } from "react";
import CustomSelect from "../components/CustomSelect/CustomSelect";

const modelCards = [
  {
    id: "catboost_prod",
    title: "CatBoost — стандарт",
    label: "Продовый preset",
    description:
      "TF-IDF→SVD по RefNo + суммы/логи/баланс + персональные p(class|RefNo).",
    metrics: {
      acc: 0.929,
      macro: 0.568,
      weighted: 0.927,
    },
    notes: [
      "Готовая модель для продакшена: быстрый инференс и высокая explainability.",
      "Конфлюзия ниже подтверждает стабильность на ключевых классах.",
    ],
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
    id: "catboost_cost",
    title: "CatBoost — cost-sensitive α=2.0",
    label: "Баланс редких классов",
    description:
      "Подбор α усиливает хвосты и даёт macro-F1 ≈0.705 без просадки по acc.",
    metrics: {
      acc: 0.932,
      macro: 0.705,
      weighted: 0.935,
    },
    notes: [
      "Используем для сценариев, где важна полнота редких категорий.",
      "В том числе служит основой для UI‑подсказок (виноградная лоза + уведомления).",
    ],
  },
  {
    id: "lightgbm",
    title: "LightGBM tf-idf",
    label: "Лёгкая альтернатива",
    description:
      "Те же фичи, но другой bias/variance. Быстрый холодный старт и доп. ансамбль.",
    metrics: {
      acc: 0.915,
      macro: 0.495,
      weighted: 0.915,
    },
    notes: [
      "Добавляем как страхующий слот на инференс (A/B).",
      "Отдельный блок калибровки снижает ECE до 0.02.",
    ],
  },
];

const evidenceBlocks = {
  imbalance: [
    {
      title: "Class weights",
      desc: "Inverse freq. веса, macro-F1 0.538, acc 0.912.",
    },
    {
      title: "Cost-sensitive",
      desc: "α=2.0 — лучший трейд-офф (macro-F1 0.705, acc 0.932).",
    },
  ],
  calibration: [
    {
      title: "Isotonic head",
      desc: "CatBoost ECE 0.032 → 0.009; LightGBM 0.079 → 0.020.",
    },
    {
      title: "Sigmoid head",
      desc: "Быстрый baseline для realtime confidence.",
    },
  ],
  holdout: [
    {
      title: "80/20 future split",
      desc: "Train до 2023‑11, тест: acc 0.921, macro-F1 0.617.",
    },
    {
      title: "GroupKFold",
      desc: "RefNo split без утечки шаблонов, макро 0.59±0.02.",
    },
  ],
};

const comparison = [
  { name: "CatBoost standard", acc: 0.929, macro: 0.568, weighted: 0.927, ece: 0.032, brier: 0.019 },
  { name: "CatBoost cost-sensitive", acc: 0.932, macro: 0.705, weighted: 0.935, ece: 0.032, brier: 0.019 },
  { name: "LightGBM", acc: 0.915, macro: 0.495, weighted: 0.915, ece: 0.079, brier: 0.026 },
  { name: "LightGBM (iso)", acc: 0.922, macro: 0.31, weighted: 0.907, ece: 0.02, brier: 0.021 },
];

const perClassRecall = {
  "CatBoost cost-sensitive": [
    { cls: "Food", val: 0.94 },
    { cls: "Misc", val: 0.93 },
    { cls: "Rent", val: 1.0 },
    { cls: "Salary", val: 1.0 },
    { cls: "Shopping", val: 0.83 },
    { cls: "Transport", val: 0.0 },
  ],
  "CatBoost standard": [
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

const downloadItems = [
  {
    id: "export",
    label: "Экспорт CSV",
    description: "Текущие транзакции с пользовательскими правками.",
    action: "csv",
  },
  {
    id: "train",
    label: "Train split",
    description: "80% по времени, используется в отчётах.",
    action: "train",
  },
  {
    id: "test",
    label: "Test split",
    description: "Будущие 20% для контроля дрейфа.",
    action: "test",
  },
  {
    id: "experiment",
    label: "Experiment report",
    description: "Основной md с метриками и выводами.",
    action: "experiment",
  },
  {
    id: "imbalance",
    label: "Imbalance report",
    description: "Все шаги балансировки и подбор α.",
    action: "imbalance",
  },
  {
    id: "hypothesis",
    label: "Hypotheses log",
    description: "Дополнительные проверки гипотез.",
    action: "hypothesis",
  },
];

const API_BASE = import.meta.env.VITE_API_URL || "http://localhost:8001";

export default function RnDPage() {
  const [activeModel, setActiveModel] = useState(modelCards[0]);
  const [selectedRecall, setSelectedRecall] = useState(recallOptions[0].value);

  const maxConf = useMemo(() => {
    if (!activeModel.confusion) return 1;
    return Math.max(...activeModel.confusion.flat(), 1);
  }, [activeModel.confusion]);

  const maxEce = Math.max(...comparison.map((c) => c.ece || 0.001));
  const maxBrier = Math.max(...comparison.map((c) => c.brier || 0.001));

  const downloadExport = async () => {
    try {
      const res = await fetch(`${API_BASE}/transactions/export`);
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
      const res = await fetch(`${API_BASE}/transactions/export_split?part=${part}`);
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
      const res = await fetch(`${API_BASE}/docs/experiment_report.md`);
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

  const handleDownload = (item) => {
    switch (item.action) {
      case "csv":
        downloadExport();
        break;
      case "train":
        downloadSplit("train");
        break;
      case "test":
        downloadSplit("test");
        break;
      case "imbalance":
        window.open(`${API_BASE}/docs/imbalance_report.md`, "_blank");
        break;
      case "hypothesis":
        window.open(`${API_BASE}/docs/hypotheses_report.md`, "_blank");
        break;
      default:
        downloadReport();
    }
  };

  return (
    <section className="rnd-page">
      <div className="section-header">
        <div>
          <h2>R&D / модели</h2>
          <p>Три финальных кандидата + доказательства (балансировка, калибровка, сплиты).</p>
        </div>
        <div className="pill soft">Данные: RefNo + суммы/баланс, без описаний</div>
      </div>

      <div className="model-grid">
        {modelCards.map((card) => (
          <button
            key={card.id}
            className={`model-card ${activeModel.id === card.id ? "active" : ""}`}
            type="button"
            onClick={() => setActiveModel(card)}
          >
            <div className="model-card__header">
              <span className="pill ghost">{card.label}</span>
              <h3>{card.title}</h3>
            </div>
            <p className="muted">{card.description}</p>
            <div className="metrics">
              <div className="metric">
                <span className="muted">acc</span>
                <strong>{card.metrics.acc.toFixed(3)}</strong>
              </div>
              <div className="metric">
                <span className="muted">macro-F1</span>
                <strong>{card.metrics.macro.toFixed(3)}</strong>
              </div>
              <div className="metric">
                <span className="muted">weighted-F1</span>
                <strong>{card.metrics.weighted.toFixed(3)}</strong>
              </div>
            </div>
          </button>
        ))}
      </div>

      <div className="rnd-mosaic">
        <div className="card gradient tile rnd-detail mosaic-span-2">
          <div className="rnd-header">
            <div>
              <h3>{activeModel.title}</h3>
              <p className="muted">{activeModel.description}</p>
            </div>
            <div className="badge success">Активная</div>
          </div>
          <div className="chips">
            {activeModel.notes.map((note) => (
              <span key={note} className="pill soft chip">
                {note}
              </span>
            ))}
          </div>
          {activeModel.confusion && (
            <div className="confusion">
              <div className="conf-header">
                <h4>Confusion (snapshot)</h4>
                <span className="muted">Абсолютные значения</span>
              </div>
              <div className="conf-grid">
                {activeModel.confusion.map((row, i) =>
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
          {activeModel.shap && (
            <div className="shap-block">
              <h4>SHAP лидеры</h4>
              <div className="chips">
                {activeModel.shap.map((feat) => (
                  <span key={feat} className="pill soft chip">
                    {feat}
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>
        <div className="card gradient tile evidence-card">
          <h4>Балансировка</h4>
          <p className="muted">class_weights и cost-sensitive дают нужный recall без потери acc.</p>
          <ul className="simple-list">
            {evidenceBlocks.imbalance.map((item) => (
              <li key={item.title}>
                <strong>{item.title}</strong>
                <span>{item.desc}</span>
              </li>
            ))}
          </ul>
        </div>
        <div className="card gradient tile evidence-card">
          <h4>Калибровка</h4>
          <p className="muted">Отдельные головы для правильных confidence.</p>
          <ul className="simple-list">
            {evidenceBlocks.calibration.map((item) => (
              <li key={item.title}>
                <strong>{item.title}</strong>
                <span>{item.desc}</span>
              </li>
            ))}
          </ul>
        </div>
        <div className="card gradient tile evidence-card">
          <h4>Time / holdout</h4>
          <p className="muted">Future‑holdout и GroupKFold подтверждают стабильность.</p>
          <ul className="simple-list">
            {evidenceBlocks.holdout.map((item) => (
              <li key={item.title}>
                <strong>{item.title}</strong>
                <span>{item.desc}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>

      <section className="rnd-section">
        <div className="section-header">
          <h3>Сводная таблица</h3>
          <p className="muted">acc, macro/weighted, ECE, Brier.</p>
        </div>
        <div className="table-card card gradient">
          <div className="table-scroll">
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
                    <td>{row.acc.toFixed(3)}</td>
                    <td>{row.macro.toFixed(3)}</td>
                    <td>{row.weighted.toFixed(3)}</td>
                    <td>{row.ece.toFixed(3)}</td>
                    <td>{row.brier.toFixed(3)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <section className="rnd-section">
        <div className="section-header">
          <h3>ECE / Brier / per-class recall</h3>
          <p className="muted">Контроль уверенности и качества по редким классам.</p>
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

      <section id="downloads">
        <div className="section-header">
          <h3>Загрузки артефактов</h3>
          <p className="muted">Экспорт, сплиты, отчёты.</p>
        </div>
        <div className="downloads-grid">
          {downloadItems.map((item) => (
            <button key={item.id} type="button" onClick={() => handleDownload(item)}>
              <span className="download-label">{item.label}</span>
              <span className="download-desc muted">{item.description}</span>
            </button>
          ))}
        </div>
      </section>
    </section>
  );
}

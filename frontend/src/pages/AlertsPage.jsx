export default function AlertsPage({ data }) {
  return (
    <section>
      <div className="section-header">
        <div>
          <h2>Оповещения</h2>
          <p>Лимиты, подушка и аномалии — всё в одном фиде.</p>
        </div>
        <div className="pill soft">Новые: {data.length}</div>
      </div>
      <div className="card">
        <ul className="list alerts">
          {data.map((item, idx) => (
            <li
              key={idx}
              className="fade-in"
              style={{ animationDelay: `${idx * 70}ms` }}
            >
              <span className={`badge ${item.severity}`}>{item.severity}</span>
              <div>
                <div className="alert-title">{item.title}</div>
                <div className="alert-detail">{item.detail}</div>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

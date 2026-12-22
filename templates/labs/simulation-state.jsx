// Generic Labs report for an ACE time-based simulation (skills/simulation-build).
//
// One workflow per program; each simulation step saves a run whose state holds `sim`, the step's
// numbers as data (lib/simulation-state.ts SimState). The saved run is the step's frozen report.
// Layout comes from Labs' shared report library, window.LabsReport (ReportHeader, Card,
// SectionTitle, StatTiles; playbook/integrations/connect-labs.md), so a simulation report looks
// like every other Labs report. Where the library is older than VERSION 4 it falls back to
// inline styles (never page-level Tailwind: Labs purges utilities its own templates do not use,
// ace#1662). Charts use Chart.js, which Labs' render sandbox provides as window.Chart.
function WorkflowUI({ definition, instance, view }) {
  var st = (view && view.state && view.state.sim) || (instance && instance.state && instance.state.sim) || null;
  var TONE = { a: '#4f46e5', b: '#0891b2', c: '#d97706', d: '#db2777', muted: '#9ca3af', good: '#16a34a', bad: '#dc2626', ink: '#111827' };
  var card = { background: '#fff', border: '1px solid #e5e7eb', borderRadius: 12, padding: 20, marginBottom: 16 };
  var h2 = { fontSize: 18, fontWeight: 700, color: '#111827', margin: '0 0 4px' };
  var sub = { fontSize: 13, color: '#6b7280', margin: '0 0 12px' };
  var th = { textAlign: 'left', fontSize: 12, color: '#6b7280', fontWeight: 600, padding: '6px 8px', borderBottom: '1px solid #e5e7eb' };
  var td = { fontSize: 13, color: '#111827', padding: '6px 8px', borderBottom: '1px solid #f3f4f6', verticalAlign: 'top' };
  // The empty state ACE's capture refuses (lib/simulation-shots.ts EMPTY_STATE_TEXT): a run with
  // no state must never be saved as a step.
  if (!st) return <div style={{ padding: 24 }}>This run has no simulation state yet.</div>;

  function color(t, i) { return TONE[t] || [TONE.a, TONE.b, TONE.c, TONE.d, TONE.muted][i % 5]; }
  function dash(s) { return s === 'dashed' ? [6, 4] : s === 'dotted' ? [2, 3] : []; }

  var R = window.LabsReport;
  var LIB = !!(R && R.VERSION >= 4 && R.Card && R.SectionTitle && R.ReportHeader && R.StatTiles);
  var LIB_TONE = { good: 'good', bad: 'bad', muted: 'neutral' };

  function Tiles(p) {
    if (LIB) {
      return <R.StatTiles tiles={p.tiles.map(function (t, i) {
        return { id: String(i), label: t.label, value: String(t.value), sub: t.note, tone: LIB_TONE[t.tone] || null };
      })} />;
    }
    return <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>{p.tiles.map(function (t, i) { return <Tile key={i} t={t} />; })}</div>;
  }

  function Box(p) {
    if (LIB) {
      return <div style={{ marginBottom: 16 }}><R.Card padded={true}>
        {p.title ? <R.SectionTitle sub={p.note}>{p.title}</R.SectionTitle> : null}
        {p.children}
      </R.Card></div>;
    }
    return <div style={card}>
      {p.title ? <h2 style={h2}>{p.title}</h2> : null}
      {p.note ? <p style={sub}>{p.note}</p> : null}
      {p.children}
    </div>;
  }

  function Tile(p) {
    return <div style={{ flex: '1 1 150px', background: '#f9fafb', borderRadius: 10, padding: '12px 14px' }}>
      <div style={{ fontSize: 12, color: '#6b7280' }}>{p.t.label}</div>
      <div style={{ fontSize: 22, fontWeight: 700, color: TONE[p.t.tone] || TONE.ink, fontVariantNumeric: 'tabular-nums' }}>{String(p.t.value)}</div>
      {p.t.note ? <div style={{ fontSize: 11, color: '#9ca3af' }}>{p.t.note}</div> : null}
    </div>;
  }

  function Chart(p) {
    var ref = React.useRef(null), ch = React.useRef(null);
    var c = p.c, x = p.x, y = c.y || {};
    React.useEffect(function () {
      if (!ref.current || !window.Chart) return;
      if (ch.current) ch.current.destroy();
      var ds = c.series.map(function (s, i) {
        return { label: s.name, data: s.values, borderColor: color(s.tone, i), backgroundColor: color(s.tone, i),
          borderDash: dash(s.style), borderWidth: s.style === 'dotted' ? 1 : 2, tension: 0.25,
          pointRadius: s.style ? 0 : 2, spanGaps: true };
      });
      var unit = y.unit || '';
      ch.current = new window.Chart(ref.current, { type: 'line', data: { labels: x, datasets: ds },
        options: { responsive: true, maintainAspectRatio: false, animation: false,
          plugins: { legend: { display: p.legend, position: 'bottom', labels: { boxWidth: 10, font: { size: 11 } } } },
          scales: { y: { min: y.min, max: y.max, ticks: { callback: function (v) { return v + unit; } } } } } });
      return function () { if (ch.current) ch.current.destroy(); };
    }, [c, x]);
    return <div style={{ flex: p.wide ? '1 1 100%' : '1 1 300px', minWidth: 280 }}>
      <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 4 }}>{c.title}</div>
      {/* Chart.js sizes the canvas from this box: it must be positioned, or the chart keeps its first
          width when the page narrows and runs over the chart beside it (somalia-chc, 22 Dec 2026). */}
      <div style={{ position: 'relative', width: '100%', minWidth: 0, height: p.legend ? 230 : 190 }}><canvas ref={ref} style={{ position: 'absolute', left: 0, top: 0 }}></canvas></div>
    </div>;
  }

  function Table(p) {
    var t = p.t, al = t.align || [];
    return <div style={{ flex: '1 1 320px', minWidth: 0 }}>
      {t.title ? <div style={{ fontSize: 14, fontWeight: 700, marginBottom: 6 }}>{t.title}</div> : null}
      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          {t.columns && t.columns.length ? <thead><tr>{t.columns.map(function (h, i) { return <th key={i} style={Object.assign({}, th, { textAlign: al[i] || 'left' })}>{h}</th>; })}</tr></thead> : null}
          <tbody>{t.rows.map(function (r, i) {
            return <tr key={i}>{r.map(function (v, j) {
              return <td key={j} style={Object.assign({}, td, { textAlign: al[j] || 'left', fontVariantNumeric: 'tabular-nums' })}>{v === null || v === undefined ? '–' : String(v)}</td>;
            })}</tr>;
          })}</tbody>
        </table>
      </div>
      {t.footnote ? <div style={{ fontSize: 12, color: '#6b7280', marginTop: 6 }}>{t.footnote}</div> : null}
    </div>;
  }

  function Section(p) {
    var s = p.s;
    var body = null;
    if (s.kind === 'text') {
      var paras = Array.isArray(s.body) ? s.body : [s.body];
      body = paras.map(function (b, i) { return <p key={i} style={{ fontSize: 14, color: '#374151', margin: '0 0 8px', lineHeight: 1.5 }}>{b}</p>; });
    } else if (s.kind === 'tiles') {
      body = <Tiles tiles={s.tiles} />;
    } else if (s.kind === 'charts') {
      var n = s.charts.length;
      body = <div style={{ display: 'flex', gap: 20, flexWrap: 'wrap' }}>{s.charts.map(function (c, i) {
        return <Chart key={i} c={c} x={s.x} legend={i === 0} wide={s.wide_last && i === n - 1 && n % 2 === 1} />;
      })}</div>;
    } else if (s.kind === 'table') {
      // The card already shows the section's title; the table must not repeat it.
      body = <Table t={Object.assign({}, s, { title: null })} />;
    } else if (s.kind === 'tables') {
      body = <div style={{ display: 'flex', gap: 20, flexWrap: 'wrap' }}>{s.tables.map(function (t, i) { return <Table key={i} t={t} />; })}</div>;
    }
    return <Box title={s.title} note={s.note}>{body}</Box>;
  }

  var head = LIB
    ? <div style={{ marginBottom: 16 }}>
        <R.ReportHeader crumbs={st.kicker} title={st.heading} subtitle={st.subtitle} />
        {st.tiles && st.tiles.length ? <div style={{ marginTop: 12 }}><Tiles tiles={st.tiles} /></div> : null}
      </div>
    : null;
  return <div style={{ maxWidth: 1240, margin: '0 auto', padding: '8px 4px', fontFamily: 'inherit' }}>
    {head || <div style={Object.assign({}, card, { borderLeft: '4px solid ' + TONE.a })}>
      {st.kicker ? <div style={{ fontSize: 12, fontWeight: 700, color: TONE.a, textTransform: 'uppercase', letterSpacing: 0.4 }}>{st.kicker}</div> : null}
      <h1 style={{ fontSize: 24, fontWeight: 800, color: '#111827', margin: '4px 0 6px' }}>{st.heading}</h1>
      {st.subtitle ? <p style={{ fontSize: 14, color: '#4b5563', margin: '0 0 14px' }}>{st.subtitle}</p> : null}
      {st.tiles && st.tiles.length ? <Tiles tiles={st.tiles} /> : null}
    </div>}
    {(st.sections || []).map(function (s, i) { return <Section key={i} s={s} />; })}
    {st.footer ? <div style={{ fontSize: 12, color: '#9ca3af', padding: '0 4px 16px' }}>{st.footer}</div> : null}
  </div>;
}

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
  // Marked cells: a pale fill of the tone with dark text of the same hue (all over 4.5:1).
  var MARK = { good: ['#dcfce7', '#166534'], bad: ['#fee2e2', '#991b1b'], c: ['#fef3c7', '#92400e'], a: ['#e0e7ff', '#3730a3'],
    b: ['#cffafe', '#155e75'], d: ['#fce7f3', '#9d174d'], muted: ['#f3f4f6', '#374151'], ink: ['#e5e7eb', '#111827'] };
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
    var t = p.t, al = t.align || [], marks = {};
    (t.marks || []).forEach(function (m) { marks[m[0] + ':' + m[1]] = m[2]; });
    return <div style={{ flex: '1 1 320px', minWidth: 0 }}>
      {t.title ? <div style={{ fontSize: 14, fontWeight: 700, marginBottom: 6 }}>{t.title}</div> : null}
      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          {t.columns && t.columns.length ? <thead><tr>{t.columns.map(function (h, i) { return <th key={i} style={Object.assign({}, th, { textAlign: al[i] || 'left' })}>{h}</th>; })}</tr></thead> : null}
          <tbody>{t.rows.map(function (r, i) {
            return <tr key={i}>{r.map(function (v, j) {
              var mk = MARK[marks[i + ':' + j]];
              return <td key={j} style={Object.assign({}, td, { textAlign: al[j] || 'left', fontVariantNumeric: 'tabular-nums' }, mk ? { background: mk[0], color: mk[1], fontWeight: 600 } : null)}>{v === null || v === undefined ? '–' : String(v)}</td>;
            })}</tr>;
          })}</tbody>
        </table>
      </div>
      {t.footnote ? <div style={{ fontSize: 12, color: '#6b7280', marginTop: 6 }}>{t.footnote}</div> : null}
    </div>;
  }

  // One small map, drawn to its own extent: longitude is shrunk by cos(latitude), so distances
  // read the same both ways. Points stay the same size whatever the scale, and the bar says how far
  // apart things are.
  function MiniMap(p) {
    var m = p.m, W = 300, H = 220, PAD = 14, all = (m.outline || []).slice();
    (m.shapes || []).forEach(function (s) { all = all.concat(s.ring); });
    (m.points || []).forEach(function (q) { all.push(q.at); });
    var lons = all.map(function (q) { return q[0]; }), lats = all.map(function (q) { return q[1]; });
    var x0 = Math.min.apply(null, lons), x1 = Math.max.apply(null, lons), y0 = Math.min.apply(null, lats), y1 = Math.max.apply(null, lats);
    var kx = Math.cos((y0 + y1) / 2 * Math.PI / 180);
    var k = Math.min((W - 2 * PAD) / Math.max((x1 - x0) * kx, 1e-9), (H - 2 * PAD - 12) / Math.max(y1 - y0, 1e-9));
    var ox = (W - (x1 - x0) * kx * k) / 2, oy = (H - 12 - (y1 - y0) * k) / 2;
    function xy(q) { return [ox + (q[0] - x0) * kx * k, oy + (y1 - q[1]) * k]; }
    function d(ring) { return 'M' + ring.map(function (q) { var a = xy(q); return a[0].toFixed(1) + ' ' + a[1].toFixed(1); }).join('L') + 'Z'; }
    function look(key) { var l = p.legend[key]; var c = TONE[l.tone]; return { fill: l.hollow ? '#fff' : c, stroke: l.hollow ? c : '#fff' }; }
    var mPerPx = 110574 / k, bar = [5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000, 50000, 100000].filter(function (b) { return b / mPerPx <= 80; }).pop() || 5;
    return <div style={{ flex: '1 1 ' + (p.big ? 460 : 210) + 'px', maxWidth: p.big ? 720 : 300, minWidth: 0 }}>
      <div style={{ fontSize: 14, fontWeight: 700 }}>{m.title}</div>
      {m.note ? <div style={{ fontSize: 12, color: '#4b5563' }}>{m.note}</div> : null}
      <svg viewBox={'0 0 ' + W + ' ' + H} role="img" aria-label={m.title + (m.note ? ': ' + m.note : '')} style={{ width: '100%', height: 'auto', background: '#f9fafb', borderRadius: 8, marginTop: 4, display: 'block' }}>
        {m.outline ? <path d={d(m.outline)} fill="#fff" stroke="#9ca3af" strokeWidth="1" /> : null}
        {(m.shapes || []).map(function (s, i) { var c = look(s.key); var h = p.legend[s.key].hollow; return <path key={'s' + i} d={d(s.ring)} fill={h ? 'none' : c.fill} stroke={h ? c.stroke : '#fff'} strokeWidth={h ? 1.4 : 0.4} />; })}
        {(m.points || []).map(function (q, i) {
          var a = xy(q.at), c = look(q.key);
          return <g key={'p' + i}><circle cx={a[0]} cy={a[1]} r={q.label ? 6 : 4.2} fill={c.fill} stroke={c.stroke} strokeWidth={p.legend[q.key].hollow ? 1.6 : 0.8} />
            {q.label ? <text x={a[0]} y={a[1] + 2.6} textAnchor="middle" fontSize="7.5" fontWeight="700" fill={p.legend[q.key].hollow ? '#111827' : '#fff'}>{q.label}</text> : null}</g>;
        })}
        <line x1={W - PAD - bar / mPerPx} x2={W - PAD} y1={H - 7} y2={H - 7} stroke="#4b5563" strokeWidth="1.5" />
        <text x={W - PAD - bar / mPerPx - 4} y={H - 4} textAnchor="end" fontSize="9" fill="#4b5563">{bar >= 1000 ? bar / 1000 + ' km' : bar + ' m'}</text>
      </svg>
    </div>;
  }

  function Maps(p) {
    var by = {};
    p.s.legend.forEach(function (l) { by[l.key] = l; });
    return <div>
      <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', marginBottom: 12 }}>{p.s.legend.map(function (l) {
        return <div key={l.key} style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, color: '#374151' }}>
          <span style={{ width: 12, height: 12, borderRadius: 6, boxSizing: 'border-box', background: l.hollow ? '#fff' : TONE[l.tone], border: '2px solid ' + TONE[l.tone] }}></span>{l.label}</div>;
      })}</div>
      <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>{p.s.maps.map(function (m, i) { return <MiniMap key={i} m={m} legend={by} big={p.s.maps.length < 3} />; })}</div>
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
      // One legend for charts that share their series; a chart with other series shows its own.
      function names(c) { return c.series.map(function (x) { return x.name; }).join('|'); }
      body = <div style={{ display: 'flex', gap: 20, flexWrap: 'wrap' }}>{s.charts.map(function (c, i) {
        return <Chart key={i} c={c} x={s.x} legend={i === 0 || names(c) !== names(s.charts[0])} wide={s.wide_last && i === n - 1 && n % 2 === 1} />;
      })}</div>;
    } else if (s.kind === 'table') {
      // The card already shows the section's title; the table must not repeat it.
      body = <Table t={Object.assign({}, s, { title: null })} />;
    } else if (s.kind === 'maps') {
      body = <Maps s={s} />;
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

function WorkflowUI({ pipelines, workers, definition }) {
  // RUTF programme dashboard (synthetic demo, Edesia 14 Dec 2026). One render, drilled by
  // the address: no params = programme; opp=<id> = that partner's workers; w=<username> =
  // that worker's children; case=<entity id> = one child with visit review (each photo
  // beside the number it records). layout=phone|desk picks the shape (default: by width).
  // Inline styles on purpose: a stored render may only use Tailwind classes the deployed
  // bundle carries, and inline styles cannot be purged.
  var OPP = 10243;
  var SHOWCASE = (definition && definition.config && definition.config.showcase) || {};
  var rows = (pipelines && pipelines.visits && pipelines.visits.rows) || [];
  var loading = !(pipelines && pipelines.visits && pipelines.visits.rows);
  var qs = new URLSearchParams(window.location.search);
  var sel = { opp: qs.get('opp'), w: qs.get('w'), kase: qs.get('case') };
  var layout = qs.get('layout') || (window.innerWidth < 760 ? 'phone' : 'desk');
  var phone = layout === 'phone';
  // On a desktop screen, layout=phone draws the page inside a phone-sized frame, so the
  // phone and desktop views look different side by side (a full-width single column did not).
  var font = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';
  var framed = phone && window.innerWidth >= 520;
  var shell = framed
    ? { fontFamily: font, width: 390, maxWidth: '100%', boxSizing: 'border-box', margin: '8px auto 24px', padding: '16px 10px 22px', background: '#f9fafb',
        border: '10px solid #111827', borderRadius: 40, boxShadow: '0 18px 40px rgba(15,23,42,0.22)', minHeight: 760 }
    : { fontFamily: font, maxWidth: phone ? 480 : 1100, margin: '0 auto', padding: '0 4px 24px' };
  var photoState = React.useState(null);
  var big = photoState[0], setBig = photoState[1];

  function href(p) {
    var q = new URLSearchParams(window.location.search);
    ['opp', 'w', 'case'].forEach(function (k) { q.delete(k); });
    Object.keys(p).forEach(function (k) { if (p[k] != null) q.set(k, p[k]); });
    return window.location.pathname + '?' + q.toString();
  }
  function num(v) { return v == null || v === '' || isNaN(Number(v)) ? null : Number(v); }
  function fmt(v, d) { return v == null ? '–' : Number(v).toLocaleString(undefined, { minimumFractionDigits: d || 0, maximumFractionDigits: d || 0 }); }
  function pct(a, b) { return b ? Math.round((100 * a) / b) + '%' : '–'; }
  function day(s) { return String(s || '').slice(0, 10); }
  function nice(s) { var d = new Date(day(s) + 'T00:00:00'); return isNaN(d) ? day(s) : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }); }
  function blob(v) { return v ? String(v).replace(/\.jpg$/, '') : null; }
  function img(v) { var b = blob(v); return b ? '/audit/image/' + OPP + '/' + b + '/' : null; }
  function photoValue(v) { var m = /-(\d+)$/.exec(blob(v) || ''); return m ? Number(m[1]) : null; }

  var workerName = {};
  (workers || []).forEach(function (w) { workerName[w.username] = w.name || w.username; });
  function wname(u) { return workerName[u] || ('Worker ' + String(u || '').replace(/^flw_0*/, '')); }

  // ── per child ──────────────────────────────────────────────────────────────
  var children = React.useMemo(function () {
    var by = {};
    rows.forEach(function (r) { (by[r.entity_id] = by[r.entity_id] || []).push(r); });
    return Object.keys(by).map(function (id) {
      var vs = by[id].slice().sort(function (a, b) { return day(a.visit_date) < day(b.visit_date) ? -1 : 1; });
      var treat = vs.filter(function (r) { return /visit form/i.test(r.form_name || ''); });
      var ws = treat.filter(function (r) { return num(r.weight_kg) != null; });
      var ms = vs.filter(function (r) { return num(r.muac_cm) != null; });
      var given = 0, expected = 0, missing = 0, shortVisits = 0, jumps = 0, photoMismatch = 0;
      treat.forEach(function (r) {
        given += num(r.sachets_given) || 0;
        expected += num(r.empties_expected) || 0;
        var miss = num(r.sachets_missing) || 0;
        missing += miss;
        if (miss >= 3) shortVisits += 1;
        var pv = photoValue(r.photo_scale);
        if (pv != null && num(r.weight_kg) != null && Math.abs(pv / 100 - num(r.weight_kg)) >= 0.2) photoMismatch += 1;
      });
      for (var i = 1; i < ws.length; i++) {
        var dd = (new Date(day(ws[i].visit_date)) - new Date(day(ws[i - 1].visit_date))) / 864e5;
        if (num(ws[i].weight_kg) - num(ws[i - 1].weight_kg) > 1.5 && dd <= 10) jumps += 1;
      }
      var w0 = ws.length ? num(ws[0].weight_kg) : null, wN = ws.length ? num(ws[ws.length - 1].weight_kg) : null;
      var m0 = ms.length ? num(ms[0].muac_cm) : null, mN = ms.length ? num(ms[ms.length - 1].muac_cm) : null;
      var days = ws.length > 1 ? (new Date(day(ws[ws.length - 1].visit_date)) - new Date(day(ws[0].visit_date))) / 864e5 : 0;
      var last = vs[vs.length - 1];
      var outcome = (treat.length ? treat[treat.length - 1].outcome : last.outcome) || '';
      var referred = treat.some(function (r) { return r.muac_refer === 'yes'; }) || outcome === 'referred';
      var flag = photoMismatch || jumps ? 'credible' : shortVisits >= 2 ? 'sachets' : referred || (m0 != null && mN != null && mN < m0 - 0.2) ? 'muac'
        : outcome === 'recovered' ? 'recovered' : 'ok';
      return {
        id: id, name: last.entity_name, username: last.username, visits: vs, treat: treat,
        first: day(vs[0].visit_date), last: day(last.visit_date), w0: w0, wN: wN, m0: m0, mN: mN,
        gain: w0 && days > 0 ? ((wN - w0) * 1000) / w0 / days : null,
        given: given, expected: expected, missing: missing, flag: flag, outcome: outcome, referred: referred,
        photos: vs.filter(function (r) { return r.photo_full || r.photo_empty || r.photo_scale || r.photo_muac; }).length,
      };
    }).filter(function (c) { return c.treat.length > 0; });
  }, [rows]);

  var FLAG = {
    credible: { label: 'Weight to check', color: '#b45309', bg: '#fef3c7' },
    sachets: { label: 'Sachets not coming back', color: '#b91c1c', bg: '#fee2e2' },
    muac: { label: 'MUAC falling: refer', color: '#7c2d12', bg: '#ffedd5' },
    recovered: { label: 'Recovered', color: '#047857', bg: '#d1fae5' },
    ok: { label: 'In treatment', color: '#374151', bg: '#f3f4f6' },
  };

  function sum(list) {
    var s = { children: list.length, recovered: 0, referred: 0, given: 0, expected: 0, missing: 0, sachets: 0, credible: 0, muac: 0, visits: 0, photos: 0 };
    list.forEach(function (c) {
      if (c.flag === 'recovered') s.recovered += 1;
      if (c.referred) s.referred += 1;
      if (c.flag === 'sachets') s.sachets += 1;
      if (c.flag === 'credible') s.credible += 1;
      if (c.flag === 'muac') s.muac += 1;
      s.given += c.given; s.expected += c.expected; s.missing += c.missing; s.visits += c.treat.length; s.photos += c.photos;
    });
    s.returned = s.expected - s.missing;
    return s;
  }

  // ── pieces ─────────────────────────────────────────────────────────────────
  var card = { background: '#fff', border: '1px solid #e5e7eb', borderRadius: 14, padding: phone ? 12 : 16, boxShadow: '0 1px 2px rgba(0,0,0,0.04)' };
  function Tile(p) {
    return (
      <div style={Object.assign({}, card, { padding: '12px 14px' })}>
        <div style={{ fontSize: 12, color: '#6b7280', textTransform: 'uppercase', letterSpacing: 0.6 }}>{p.label}</div>
        <div style={{ fontSize: phone ? 22 : 26, fontWeight: 700, color: p.color || '#111827', marginTop: 4, fontVariantNumeric: 'tabular-nums' }}>{p.value}</div>
        {p.sub ? <div style={{ fontSize: 12, color: '#6b7280', marginTop: 2 }}>{p.sub}</div> : null}
      </div>
    );
  }
  function Tiles(p) {
    return <div style={{ display: 'grid', gridTemplateColumns: phone ? 'repeat(2, 1fr)' : 'repeat(' + p.items.length + ', 1fr)', gap: 10, marginBottom: 14 }}>{p.items.map(function (t) { return <Tile key={t.label} {...t} />; })}</div>;
  }
  function Chip(p) { var f = FLAG[p.flag]; return <span style={{ fontSize: 12, fontWeight: 600, color: f.color, background: f.bg, borderRadius: 999, padding: '2px 8px', whiteSpace: 'nowrap' }}>{f.label}</span>; }
  function Crumbs() {
    var items = [{ t: 'Programme', h: href({}) }];
    if (sel.opp || sel.w || sel.kase) items.push({ t: 'Partner', h: href({ opp: OPP }) });
    if (sel.w || sel.kase) items.push({ t: wname(sel.w || (childById[sel.kase] || {}).username), h: href({ opp: OPP, w: sel.w || (childById[sel.kase] || {}).username }) });
    if (sel.kase) items.push({ t: (childById[sel.kase] || {}).name || 'Child' });
    return (
      <div style={{ fontSize: 13, color: '#6b7280', margin: '0 2px 10px' }}>
        {items.map(function (it, i) {
          return <span key={i}>{i ? ' › ' : ''}{it.h && i < items.length - 1 ? <a href={it.h} style={{ color: '#4338ca', textDecoration: 'none' }}>{it.t}</a> : <b style={{ color: '#111827' }}>{it.t}</b>}</span>;
        })}
      </div>
    );
  }
  function Header(p) {
    return (
      <div style={{ background: '#7c2d12', color: '#fff', borderRadius: 16, padding: phone ? '14px 14px 16px' : '18px 20px 20px', marginBottom: 12 }}>
        <div style={{ fontSize: 11, letterSpacing: 1.1, textTransform: 'uppercase', opacity: 0.8 }}>RUTF · community treatment of acute malnutrition · synthetic data</div>
        <div style={{ fontSize: phone ? 21 : 25, fontWeight: 700, marginTop: 4 }}>{p.title}</div>
        {p.sub ? <div style={{ fontSize: 14, opacity: 0.88, marginTop: 4 }}>{p.sub}</div> : null}
      </div>
    );
  }
  function Spark(p) {
    var pts = p.points.filter(function (x) { return x.y != null; });
    if (pts.length < 2) return <div style={{ fontSize: 12, color: '#9ca3af' }}>not enough readings</div>;
    var W = p.w || 280, H = p.h || 80, pad = 18;
    var ys = pts.map(function (x) { return x.y; }).concat(p.refY != null ? [p.refY] : []);
    var lo = Math.min.apply(null, ys), hi = Math.max.apply(null, ys);
    if (hi - lo < 0.5) { hi += 0.25; lo -= 0.25; }
    function X(i) { return pad + (i * (W - 2 * pad)) / (pts.length - 1); }
    function Y(v) { return H - pad - ((v - lo) * (H - 2 * pad)) / (hi - lo); }
    return (
      <svg width="100%" viewBox={'0 0 ' + W + ' ' + H} style={{ display: 'block' }}>
        {p.refY != null ? <g><line x1={pad} x2={W - pad} y1={Y(p.refY)} y2={Y(p.refY)} stroke="#10b981" strokeDasharray="4 3" /><text x={W - pad} y={Y(p.refY) - 3} fontSize="9" fill="#047857" textAnchor="end">{p.refLabel}</text></g> : null}
        <polyline fill="none" stroke={p.color} strokeWidth="2.2" points={pts.map(function (x, i) { return X(i) + ',' + Y(x.y); }).join(' ')} />
        {pts.map(function (x, i) { return <circle key={i} cx={X(i)} cy={Y(x.y)} r={x.bad ? 5 : 3} fill={x.bad ? '#dc2626' : p.color} />; })}
        <text x={pad} y={H - 3} fontSize="9" fill="#6b7280">{nice(pts[0].d)}</text>
        <text x={W - pad} y={H - 3} fontSize="9" fill="#6b7280" textAnchor="end">{nice(pts[pts.length - 1].d)}</text>
        <text x={pad} y={10} fontSize="9" fill="#6b7280">{fmt(pts[0].y, 1) + ' → ' + fmt(pts[pts.length - 1].y, 1) + ' ' + p.unit}</text>
      </svg>
    );
  }
  function Table(p) {
    return (
      <div style={Object.assign({}, card, { padding: 0, overflowX: 'auto' })}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 14 }}>
          <thead><tr>{p.cols.map(function (c) { return <th key={c.k} style={{ textAlign: c.n ? 'right' : 'left', padding: '10px 12px', fontSize: 12, color: '#6b7280', fontWeight: 600, borderBottom: '1px solid #e5e7eb', whiteSpace: 'nowrap' }}>{c.t}</th>; })}</tr></thead>
          <tbody>{p.rows.map(function (r, i) {
            return <tr key={i} style={{ borderBottom: '1px solid #f3f4f6', background: r._hi ? '#fffbeb' : undefined }}>{p.cols.map(function (c) {
              var v = c.f ? c.f(r) : r[c.k];
              return <td key={c.k} style={{ padding: '9px 12px', textAlign: c.n ? 'right' : 'left', fontVariantNumeric: 'tabular-nums', whiteSpace: c.wrap ? 'normal' : 'nowrap' }}>{r._href && c.link ? <a href={r._href} style={{ color: '#4338ca', fontWeight: 600, textDecoration: 'none' }}>{v}</a> : v}</td>;
            })}</tr>;
          })}</tbody>
        </table>
      </div>
    );
  }
  function ChildCard(c) {
    var sc = SHOWCASE[c.id];
    return (
      <a key={c.id} href={href({ opp: OPP, w: c.username, case: c.id })} style={Object.assign({}, card, { display: 'block', textDecoration: 'none', color: '#111827', borderColor: sc ? '#f59e0b' : '#e5e7eb' })}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
          <div style={{ fontWeight: 650, fontSize: 16 }}>{c.name}</div><Chip flag={c.flag} />
        </div>
        {sc ? <div style={{ fontSize: 13, color: '#92400e', marginTop: 4 }}>{'★ ' + sc}</div> : null}
        <div style={{ fontSize: 13, color: '#6b7280', marginTop: 4 }}>{c.treat.length + ' visits · ' + nice(c.first) + ' – ' + nice(c.last) + ' · MUAC ' + fmt(c.m0, 1) + ' → ' + fmt(c.mN, 1) + ' cm · ' + fmt(c.w0, 1) + ' → ' + fmt(c.wN, 1) + ' kg'}</div>
        <div style={{ fontSize: 13, color: c.missing > 4 ? '#b91c1c' : '#6b7280', marginTop: 2 }}>{fmt(c.given) + ' sachets given · ' + fmt(c.expected - c.missing) + ' of ' + fmt(c.expected) + ' empties back' + (c.photos ? ' · 📷 ' + c.photos : '')}</div>
      </a>
    );
  }

  var childById = {};
  children.forEach(function (c) { childById[c.id] = c; });

  if (loading) return <div style={{ fontFamily: font, padding: 24, color: '#6b7280' }}>Loading the programme’s visits…</div>;

  // ── child: visit review ────────────────────────────────────────────────────
  if (sel.kase) {
    var c = childById[sel.kase];
    if (!c) return <div style={{ fontFamily: font, padding: 24 }}>That child is not in this programme’s data.</div>;
    var wpts = c.treat.map(function (r) {
      var pv = photoValue(r.photo_scale);
      return { d: r.visit_date, y: num(r.weight_kg), bad: pv != null && num(r.weight_kg) != null && Math.abs(pv / 100 - num(r.weight_kg)) >= 0.2 };
    });
    var mpts = c.visits.map(function (r) { return { d: r.visit_date, y: num(r.muac_cm), bad: r.muac_refer === 'yes' }; });
    function Photo(p) {
      var u = img(p.v);
      return (
        <div style={{ flex: phone ? '1 1 45%' : '1 1 22%', minWidth: phone ? 140 : 150 }}>
          <div style={{ fontSize: 12, color: '#6b7280' }}>{p.label}</div>
          <div style={{ fontSize: 18, fontWeight: 700, color: p.warn ? '#b91c1c' : '#111827', fontVariantNumeric: 'tabular-nums' }}>{p.value}</div>
          {p.note ? <div style={{ fontSize: 12, color: '#b91c1c', fontWeight: 600 }}>{p.note}</div> : null}
          {u ? <img src={u} alt={p.label} onClick={function () { setBig({ u: u, t: p.label + ': ' + p.value }); }}
            style={{ width: '100%', aspectRatio: '4 / 3', objectFit: 'cover', borderRadius: 10, marginTop: 6, border: p.warn ? '3px solid #dc2626' : '1px solid #e5e7eb', cursor: 'zoom-in' }} />
            : <div style={{ fontSize: 12, color: '#9ca3af', marginTop: 6 }}>no photo</div>}
        </div>
      );
    }
    return (
      <div style={shell}>
        <Crumbs />
        <Header title={c.name} sub={wname(c.username) + ' · ' + c.treat.length + ' treatment visits, ' + nice(c.first) + ' – ' + nice(c.last) + (SHOWCASE[c.id] ? ' · ' + SHOWCASE[c.id] : '')} />
        <div style={{ marginBottom: 10 }}><Chip flag={c.flag} /></div>
        <Tiles items={[
          { label: 'MUAC', value: fmt(c.m0, 1) + ' → ' + fmt(c.mN, 1), sub: 'cm · green from 12.5', color: c.mN >= 12.5 ? '#047857' : c.mN < c.m0 ? '#b91c1c' : undefined },
          { label: 'Weight', value: fmt(c.w0, 1) + ' → ' + fmt(c.wN, 1), sub: c.gain != null ? fmt(c.gain, 1) + ' g/kg/day' : 'kg' },
          { label: 'Sachets given', value: fmt(c.given), sub: 'RUTF, 92 g each' },
          { label: 'Empties back', value: fmt(c.expected - c.missing) + ' / ' + fmt(c.expected), sub: c.missing ? fmt(c.missing) + ' not accounted for' : 'all accounted for', color: c.missing > 4 ? '#b91c1c' : undefined },
        ]} />
        <div style={{ display: 'grid', gridTemplateColumns: phone ? '1fr' : '1fr 1fr', gap: 10, marginBottom: 14 }}>
          <div style={card}><div style={{ fontWeight: 650, marginBottom: 6 }}>Weight (kg)</div><Spark points={wpts} unit="kg" color="#2563eb" /></div>
          <div style={card}><div style={{ fontWeight: 650, marginBottom: 6 }}>MUAC (cm)</div><Spark points={mpts} unit="cm" color="#9333ea" refY={12.5} refLabel="12.5 recovered" /></div>
        </div>
        <div style={{ fontSize: 13, fontWeight: 650, color: '#4b5563', textTransform: 'uppercase', letterSpacing: 0.8, margin: '0 2px 8px' }}>Visit review: each photo beside the number it records</div>
        {c.treat.slice().reverse().map(function (r) {
          var pv = photoValue(r.photo_scale), wk = num(r.weight_kg);
          var scaleOff = pv != null && wk != null && Math.abs(pv / 100 - wk) >= 0.2;
          var miss = num(r.sachets_missing) || 0;
          return (
            <div key={r.id} style={Object.assign({}, card, { marginBottom: 10, borderColor: scaleOff || miss >= 3 ? '#fca5a5' : '#e5e7eb' })}>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8, gap: 8, flexWrap: 'wrap' }}>
                <b>{nice(r.visit_date)}</b>
                <span style={{ fontSize: 12, color: '#6b7280' }}>{'visit ' + r.id + (r.outcome ? ' · ' + r.outcome : '') + (r.muac_refer === 'yes' ? ' · referred' : '')}</span>
              </div>
              <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
                <Photo label="Sachets handed over" value={fmt(num(r.sachets_given))} v={r.photo_full} />
                <Photo label="Empties brought back" value={num(r.empties_expected) ? fmt(num(r.empties_returned)) + ' of ' + fmt(num(r.empties_expected)) : '–'} v={r.photo_empty}
                  warn={miss >= 3} note={miss >= 3 ? miss + ' sachets not accounted for' : null} />
                <Photo label="Weight recorded" value={fmt(wk, 2) + ' kg'} v={r.photo_scale} warn={scaleOff}
                  note={scaleOff ? 'Scale photo shows ' + fmt(pv / 100, 2) + ' kg' : null} />
                <Photo label="MUAC recorded" value={fmt(num(r.muac_cm), 1) + ' cm'} v={r.photo_muac} warn={r.muac_refer === 'yes'} note={r.muac_refer === 'yes' ? 'MUAC falling: referred' : null} />
              </div>
            </div>
          );
        })}
        {big ? (
          <div onClick={function () { setBig(null); }} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.8)', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', zIndex: 50, padding: 16 }}>
            <img src={big.u} style={{ maxWidth: '100%', maxHeight: '85vh', borderRadius: 12 }} />
            <div style={{ color: '#fff', marginTop: 10, fontSize: 15 }}>{big.t + ' · tap to close'}</div>
          </div>
        ) : null}
        <div style={{ fontSize: 12, color: '#9ca3af', textAlign: 'center', marginTop: 18 }}>Synthetic demo data · drawn photos · no real children</div>
      </div>
    );
  }

  // ── worker: their children ─────────────────────────────────────────────────
  if (sel.w) {
    var mine = children.filter(function (c) { return c.username === sel.w; });
    mine.sort(function (a, b) { return (SHOWCASE[b.id] ? 1 : 0) - (SHOWCASE[a.id] ? 1 : 0) || (a.flag === 'ok') - (b.flag === 'ok') || (a.last < b.last ? 1 : -1); });
    var s = sum(mine);
    return (
      <div style={shell}>
        <Crumbs />
        <Header title={wname(sel.w)} sub={s.children + ' children in RUTF treatment · ' + s.visits + ' treatment visits'} />
        <Tiles items={[
          { label: 'Children', value: fmt(s.children), sub: fmt(s.recovered) + ' recovered' },
          { label: 'Sachets given', value: fmt(s.given) },
          { label: 'Empties back', value: pct(s.returned, s.expected), sub: fmt(s.missing) + ' not accounted for', color: s.missing / (s.expected || 1) > 0.1 ? '#b91c1c' : undefined },
          { label: 'To follow up', value: fmt(s.sachets + s.credible + s.muac), sub: s.sachets + ' sachets · ' + s.muac + ' MUAC · ' + s.credible + ' weight', color: '#b45309' },
        ]} />
        <div style={{ display: 'grid', gridTemplateColumns: phone ? '1fr' : 'repeat(2, 1fr)', gap: 10 }}>{mine.map(ChildCard)}</div>
        <div style={{ fontSize: 12, color: '#9ca3af', textAlign: 'center', marginTop: 18 }}>Synthetic demo data · no real children</div>
      </div>
    );
  }

  // ── partner: its workers ───────────────────────────────────────────────────
  var byW = {};
  children.forEach(function (c) { (byW[c.username] = byW[c.username] || []).push(c); });
  var wrows = Object.keys(byW).map(function (u) {
    var s2 = sum(byW[u]);
    return Object.assign(s2, { u: u, name: wname(u), _href: href({ opp: OPP, w: u }), follow: s2.sachets + s2.credible + s2.muac, retRate: s2.expected ? s2.returned / s2.expected : null,
      _hi: byW[u].some(function (c) { return SHOWCASE[c.id]; }) });
  });
  var all = sum(children);
  if (sel.opp) {
    wrows.sort(function (a, b) { return (a.retRate == null ? 1 : a.retRate) - (b.retRate == null ? 1 : b.retRate); });
    return (
      <div style={shell}>
        <Crumbs />
        <Header title="Partner: RUTF Nigeria (synthetic)" sub={wrows.length + ' community workers · ' + all.children + ' children · lowest sachet return first'} />
        <Tiles items={[
          { label: 'Children', value: fmt(all.children), sub: fmt(all.recovered) + ' recovered · ' + fmt(all.referred) + ' referred' },
          { label: 'Sachets given', value: fmt(all.given) },
          { label: 'Empties back', value: pct(all.returned, all.expected), sub: fmt(all.missing) + ' sachets not accounted for' },
          { label: 'Children to follow up', value: fmt(all.sachets + all.credible + all.muac), color: '#b45309' },
        ]} />
        {phone ? (
          <div style={{ display: 'grid', gap: 10 }}>{wrows.map(function (r) {
            return (
              <a key={r.u} href={r._href} style={Object.assign({}, card, { display: 'block', textDecoration: 'none', color: '#111827', borderColor: r._hi ? '#f59e0b' : '#e5e7eb' })}>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}><b>{r.name}</b><span style={{ color: r.retRate < 0.9 ? '#b91c1c' : '#047857', fontWeight: 650 }}>{pct(r.returned, r.expected) + ' back'}</span></div>
                <div style={{ fontSize: 13, color: '#6b7280', marginTop: 3 }}>{r.children + ' children · ' + fmt(r.given) + ' sachets · ' + r.recovered + ' recovered · ' + r.follow + ' to follow up' + (r._hi ? ' · ★ showcase' : '')}</div>
              </a>
            );
          })}</div>
        ) : (
          <Table rows={wrows} cols={[
            { k: 'name', t: 'Worker', link: true, f: function (r) { return r.name + (r._hi ? ' ★' : ''); } },
            { k: 'children', t: 'Children', n: true },
            { k: 'visits', t: 'Visits', n: true },
            { k: 'given', t: 'Sachets given', n: true, f: function (r) { return fmt(r.given); } },
            { k: 'ret', t: 'Empties back', n: true, f: function (r) { return pct(r.returned, r.expected); } },
            { k: 'missing', t: 'Not accounted for', n: true, f: function (r) { return fmt(r.missing); } },
            { k: 'recovered', t: 'Recovered', n: true },
            { k: 'referred', t: 'Referred', n: true },
            { k: 'follow', t: 'To follow up', n: true },
          ]} />
        )}
        <div style={{ fontSize: 12, color: '#9ca3af', textAlign: 'center', marginTop: 18 }}>Synthetic demo data · no real children</div>
      </div>
    );
  }

  // ── programme ──────────────────────────────────────────────────────────────
  var weeks = {};
  rows.forEach(function (r) {
    var g = num(r.sachets_given); if (!g) return;
    var d = new Date(day(r.visit_date) + 'T00:00:00'); d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
    var k = d.toISOString().slice(0, 10); weeks[k] = (weeks[k] || 0) + g;
  });
  var wk = Object.keys(weeks).sort();
  var maxW = Math.max.apply(null, wk.map(function (k) { return weeks[k]; }).concat([1]));
  var featured = children.filter(function (c) { return SHOWCASE[c.id]; });
  return (
    <div style={shell}>
      <Crumbs />
      <Header title="RUTF programme" sub={'Nigeria · ' + fmt(all.children) + ' children treated with RUTF since ' + nice(children.reduce(function (m, c) { return c.first < m ? c.first : m; }, '9999')) } />
      <Tiles items={[
        { label: 'Children treated', value: fmt(all.children), sub: fmt(all.recovered) + ' recovered' },
        { label: 'RUTF sachets given', value: fmt(all.given), sub: fmt(Math.round((all.given * 92) / 1000)) + ' kg of RUTF' },
        { label: 'Empties back', value: pct(all.returned, all.expected), sub: fmt(all.missing) + ' sachets not accounted for' },
        { label: 'Referred', value: fmt(all.referred), sub: 'MUAC falling or danger signs' },
      ]} />
      <div style={Object.assign({}, card, { marginBottom: 14 })}>
        <div style={{ fontWeight: 650, marginBottom: 8 }}>Sachets handed to caregivers, by week</div>
        <div style={{ display: 'flex', alignItems: 'flex-end', gap: 3, height: 120 }}>
          {wk.map(function (k) { return <div key={k} title={nice(k) + ': ' + fmt(weeks[k])} style={{ flex: 1, background: '#c2410c', borderRadius: '3px 3px 0 0', height: Math.max(2, (110 * weeks[k]) / maxW) }} />; })}
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: '#6b7280', marginTop: 4 }}><span>{wk.length ? 'w/c ' + nice(wk[0]) : ''}</span><span>{wk.length ? 'w/c ' + nice(wk[wk.length - 1]) : ''}</span></div>
      </div>
      <div style={{ fontSize: 13, fontWeight: 650, color: '#4b5563', textTransform: 'uppercase', letterSpacing: 0.8, margin: '0 2px 8px' }}>Partners</div>
      <a href={href({ opp: OPP })} style={Object.assign({}, card, { display: 'block', textDecoration: 'none', color: '#111827', marginBottom: 14 })}>
        <div style={{ display: 'flex', justifyContent: 'space-between' }}><b>RUTF Nigeria (synthetic partner)</b><span style={{ color: '#4338ca' }}>Open ›</span></div>
        <div style={{ fontSize: 13, color: '#6b7280', marginTop: 4 }}>{wrows.length + ' workers · ' + fmt(all.children) + ' children · ' + pct(all.returned, all.expected) + ' of empties back · ' + fmt(all.sachets + all.credible + all.muac) + ' children to follow up'}</div>
      </a>
      {featured.length ? <div style={{ fontSize: 13, fontWeight: 650, color: '#4b5563', textTransform: 'uppercase', letterSpacing: 0.8, margin: '0 2px 8px' }}>Children to look at</div> : null}
      <div style={{ display: 'grid', gridTemplateColumns: phone ? '1fr' : 'repeat(2, 1fr)', gap: 10 }}>{featured.map(ChildCard)}</div>
      <div style={{ fontSize: 12, color: '#9ca3af', textAlign: 'center', marginTop: 18 }}>Synthetic demo data · no real children</div>
    </div>
  );
}

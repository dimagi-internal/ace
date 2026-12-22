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
  // Colours: the Kangaroo Care demo's (Connect indigo; green / amber / red only for status).
  var INK = '#0f172a', MUTED = '#64748b', FAINT = '#94a3b8', LINE = '#e2e8f0', DEEP = '#16006d', INDIGO = '#4f39f6';
  var GOOD = '#1a6b4f', WATCH = '#8a5300', BAD = '#b42318';
  // Desktop inherits the labs page font, as the Kangaroo Care desktop pages do.
  var font = phone ? '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif' : 'inherit';
  var framed = phone && window.innerWidth >= 520;
  var shell = framed
    ? { fontFamily: font, color: INK, width: 390, maxWidth: '100%', boxSizing: 'content-box', margin: '8px auto 24px', paddingBottom: 22, background: '#f8fafc',
        border: '10px solid #111827', borderRadius: 40, overflow: 'hidden', boxShadow: '0 18px 40px rgba(15,23,42,0.22)', minHeight: 760 }
    : phone ? { fontFamily: font, color: INK, background: '#f8fafc', minHeight: '100vh', paddingBottom: 20 }
    : { fontFamily: font, maxWidth: 1200, margin: '0 auto', padding: '0 4px 24px' };
  var tabState = React.useState('all');
  var tab = tabState[0], setTab = tabState[1];
  var findState = React.useState('');
  var find = findState[0], setFind = findState[1];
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
  // Scale blob ids are variant * 10000 + kg * 100 (rutf-showcase.ts).
  function photoValue(v) { var m = /-(\d+)$/.exec(blob(v) || ''); return m ? Number(m[1]) % 10000 : null; }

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
    credible: { label: 'Weight to check', color: WATCH, bg: '#fdf0d0' },
    sachets: { label: 'Sachets not coming back', color: BAD, bg: '#fde3e1' },
    muac: { label: 'MUAC falling: refer', color: BAD, bg: '#fde3e1' },
    recovered: { label: 'Recovered', color: GOOD, bg: '#e3f4e8' },
    ok: { label: 'In treatment', color: '#3730a3', bg: '#e8eafd' },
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
  // The look is the Kangaroo Care demo's: phone = KMC Programme (phone) (workflow 13242), an
  // indigo header with one floating figures card; desktop = Kangaroo Care Program Overview and
  // Worker Review (12000, 12008), plain title, bordered cards, indigo links, shaded table cells.
  var card = phone
    ? { background: '#fff', border: '1px solid ' + LINE, borderRadius: 14, padding: '12px 14px' }
    : { background: '#fff', border: '1px solid #e5e7eb', borderRadius: 14, padding: 16 };
  var eyebrow = { fontSize: phone ? 10.5 : 12, fontWeight: 700, letterSpacing: 0.8, textTransform: 'uppercase', color: MUTED };
  var link = { color: INDIGO, fontWeight: 600, textDecoration: 'none' };
  // Empties back: red under 90%, amber under 95% (tiles, badges and table cells alike).
  function retTone(r) { return r.retRate == null ? null : r.retRate < 0.9 ? 'red' : r.retRate < 0.95 ? 'amber' : null; }
  function retColor(x) { return { red: BAD, amber: WATCH }[retTone({ retRate: x.expected ? x.returned / x.expected : null })] || GOOD; }
  function Eyebrow(p) { return <div style={Object.assign({}, eyebrow, { margin: phone ? '14px 4px 7px' : '18px 2px 8px' })}>{p.children}</div>; }
  function Body(p) { return <div style={{ padding: phone ? '12px 12px 0' : 0 }}>{p.children}</div>; }
  function Foot(p) { return <div style={{ fontSize: phone ? 11 : 12, color: FAINT, textAlign: phone ? 'center' : 'left', marginTop: 16 }}>{p.children}</div>; }
  function Tiles(p) {
    if (phone) {
      return (
        <div style={{ background: '#fff', border: '1px solid ' + LINE, borderRadius: 14, margin: '-34px 12px 0', padding: '12px 14px', boxShadow: '0 6px 18px rgba(22,0,109,0.10)', position: 'relative' }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px 12px' }}>{p.items.map(function (t) {
            return (
              <div key={t.label} style={{ minWidth: 0 }}>
                <div style={{ fontSize: 10.5, color: MUTED }}>{t.label}</div>
                <div style={{ fontSize: 19, fontWeight: 700, color: t.color || INK, lineHeight: 1.2, marginTop: 2, fontVariantNumeric: 'tabular-nums' }}>{t.value}</div>
                {t.sub ? <div style={{ fontSize: 10.5, color: FAINT, marginTop: 1 }}>{t.sub}</div> : null}
              </div>
            );
          })}</div>
        </div>
      );
    }
    return (
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(' + p.items.length + ', 1fr)', gap: 12, marginBottom: 16 }}>{p.items.map(function (t) {
        return (
          <div key={t.label} style={card}>
            <div style={{ fontSize: 12, fontWeight: 600, color: '#6b7280', textTransform: 'uppercase', letterSpacing: 0.8 }}>{t.label}</div>
            <div style={{ fontSize: 24, fontWeight: 700, color: t.color || '#111827', marginTop: 12, fontVariantNumeric: 'tabular-nums' }}>{t.value}</div>
            {t.sub ? <div style={{ fontSize: 12, color: '#6b7280', marginTop: 4 }}>{t.sub}</div> : null}
          </div>
        );
      })}</div>
    );
  }
  function Chip(p) { var f = FLAG[p.flag]; return <span style={{ fontSize: phone ? 11.5 : 12, fontWeight: 700, color: f.color, background: f.bg, borderRadius: 7, padding: '2px 7px', whiteSpace: 'nowrap' }}>{f.label}</span>; }
  function crumbItems() {
    var u = sel.w || (childById[sel.kase] || {}).username;
    var items = [{ t: 'Programme', h: href({}) }];
    if (sel.opp || sel.w || sel.kase) items.push({ t: 'RUTF Nigeria', h: href({ opp: OPP }) });
    if (sel.w || sel.kase) items.push({ t: wname(u), h: href({ opp: OPP, w: u }) });
    if (sel.kase) items.push({ t: (childById[sel.kase] || {}).name || 'Child' });
    return items;
  }
  function Header(p) {
    var up = crumbItems().slice(0, -1);
    if (phone) {
      return (
        <div style={{ background: '#2b2a8a', color: '#fff', padding: '10px 14px 46px' }}>
          {up.length ? (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, fontSize: 12, marginBottom: 4, opacity: 0.9 }}>{up.map(function (it) {
              return <span key={it.t}><a href={it.h} style={{ color: '#fff', textDecoration: 'underline', textUnderlineOffset: 2 }}>{it.t}</a><span style={{ opacity: 0.6 }}>{' ›'}</span></span>;
            })}</div>
          ) : null}
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            {up.length ? <a href={up[up.length - 1].h} aria-label="Back" style={{ width: 36, height: 36, marginLeft: -8, color: '#fff', fontSize: 26, lineHeight: '34px', textAlign: 'center', textDecoration: 'none' }}>‹</a> : null}
            <div style={{ minWidth: 0, flex: 1 }}>
              <div style={{ fontSize: 11, letterSpacing: 1, textTransform: 'uppercase', opacity: 0.7 }}>{p.eyebrow}</div>
              <div style={{ fontSize: 21, fontWeight: 700, lineHeight: 1.2 }}>{p.title}</div>
              {p.sub ? <div style={{ fontSize: 12.5, opacity: 0.8, marginTop: 2 }}>{p.sub}</div> : null}
            </div>
          </div>
        </div>
      );
    }
    if (!up.length) {
      return (
        <div style={{ margin: '8px 0 16px' }}>
          <div style={{ fontSize: 24, fontWeight: 700, color: '#111827' }}>{p.title}</div>
          <div style={{ fontSize: 14, color: '#4b5563', marginTop: 4 }}>{p.sub}</div>
        </div>
      );
    }
    return (
      <div style={Object.assign({}, card, { marginBottom: 16 })}>
        <div style={{ fontSize: 12 }}>{up.map(function (it, i) { return <span key={it.t} style={{ color: FAINT }}>{i ? ' / ' : '← '}<a href={it.h} style={{ color: INDIGO, textDecoration: 'none' }}>{it.t}</a></span>; })}</div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 6 }}><span style={{ fontSize: 20, fontWeight: 700, color: '#111827' }}>{p.title}</span>{p.chip || null}</div>
        {p.sub ? <div style={{ fontSize: 14, color: '#6b7280', marginTop: 2 }}>{p.sub}</div> : null}
      </div>
    );
  }
  function Spark(p) {
    var pts = p.points.filter(function (x) { return x.y != null; });
    if (pts.length < 2) return <div style={{ fontSize: 12, color: FAINT }}>not enough readings</div>;
    var W = 340, H = 120, L = 30, R = 10, T = 10, B = 20;
    var ys = pts.map(function (x) { return x.y; }).concat(p.refY != null ? [p.refY] : []);
    var lo = Math.floor(Math.min.apply(null, ys) * 2) / 2, hi = Math.ceil(Math.max.apply(null, ys) * 2) / 2;
    if (hi - lo < 1) hi = lo + 1;
    var t0 = +new Date(day(pts[0].d)), t1 = +new Date(day(pts[pts.length - 1].d)) || t0 + 1;
    function X(d) { return L + ((+new Date(day(d)) - t0) / ((t1 - t0) || 1)) * (W - L - R); }
    function Y(v) { return H - B - ((v - lo) * (H - T - B)) / (hi - lo); }
    return (
      <svg width="100%" viewBox={'0 0 ' + W + ' ' + H} style={{ display: 'block' }} role="img" aria-label={p.label}>
        {[lo, (lo + hi) / 2, hi].map(function (v) { return <g key={v}><line x1={L} x2={W - R} y1={Y(v)} y2={Y(v)} stroke={LINE} /><text x={L - 5} y={Y(v) + 3} fontSize="9" fill={FAINT} textAnchor="end">{fmt(v, 1)}</text></g>; })}
        {p.refY != null ? <g><line x1={L} x2={W - R} y1={Y(p.refY)} y2={Y(p.refY)} stroke="#2f9e77" strokeDasharray="4 3" /><text x={L + 3} y={Y(p.refY) - 3} fontSize="9" fill={GOOD}>{p.refLabel}</text></g> : null}
        <polyline fill="none" stroke={DEEP} strokeWidth="2" points={pts.map(function (x) { return X(x.d) + ',' + Y(x.y); }).join(' ')} />
        {pts.map(function (x, i) { var end = i === pts.length - 1; return <circle key={i} cx={X(x.d)} cy={Y(x.y)} r={x.bad ? 5 : end ? 4 : 3} fill={x.bad ? BAD : end ? DEEP : '#fff'} stroke={x.bad ? BAD : DEEP} strokeWidth="1.5" />; })}
        <text x={L} y={H - 5} fontSize="9" fill={MUTED}>{nice(pts[0].d)}</text>
        <text x={W - R} y={H - 5} fontSize="9" fill={MUTED} textAnchor="end">{nice(pts[pts.length - 1].d)}</text>
      </svg>
    );
  }
  function MiniLine(p) {
    var ys = p.points.filter(function (y) { return y != null; });
    if (ys.length < 2) return <span style={{ width: 52, flex: '0 0 52px' }} />;
    var lo = Math.min.apply(null, ys), hi = Math.max.apply(null, ys), r = hi - lo || 1;
    var at = ys.map(function (y, i) { return [2 + (i * 46) / (ys.length - 1), 23 - ((y - lo) * 20) / r]; });
    var end = at[at.length - 1];
    return <svg width="52" height="26" viewBox="0 0 52 26" aria-hidden="true" style={{ flex: '0 0 52px' }}><polyline fill="none" stroke={p.color} strokeWidth="1.8" points={at.map(function (a) { return a.join(','); }).join(' ')} /><circle cx={end[0]} cy={end[1]} r="2.4" fill={p.color} /></svg>;
  }
  // tone(row) → 'amber' | 'red' shades the cell, as the Kangaroo Care organisations table does.
  function Table(p) {
    var SHADE = { amber: { background: '#fffbeb', color: '#92400e', fontWeight: 600 }, red: { background: '#fef2f2', color: '#b91c1c', fontWeight: 600 } };
    return (
      <div style={Object.assign({}, card, { padding: 0, overflow: 'hidden', marginBottom: 16 })}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 12, padding: '14px 16px 10px' }}>
          <span style={{ fontSize: 16, fontWeight: 600, color: '#111827' }}>{p.title}</span><span style={{ fontSize: 12, color: '#9ca3af' }}>{p.note}</span>
        </div>
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
            <thead><tr>{p.cols.map(function (c) { return <th key={c.t} style={{ textAlign: c.n ? 'right' : 'left', padding: '9px 12px', fontSize: 12, color: '#374151', fontWeight: 600, borderTop: '1px solid #e5e7eb', borderBottom: '1px solid #e5e7eb', whiteSpace: 'nowrap' }}>{c.t}</th>; })}</tr></thead>
            <tbody>{p.rows.map(function (r, i) {
              return <tr key={i} style={{ borderBottom: '1px solid #f3f4f6' }}>{p.cols.map(function (c) {
                var v = c.f ? c.f(r) : r[c.k], t = c.tone && c.tone(r);
                return <td key={c.t} style={Object.assign({ padding: '9px 12px', color: '#111827', textAlign: c.n ? 'right' : 'left', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }, t ? SHADE[t] : null)}>{r._href && c.link ? <a href={r._href} style={link}>{v}</a> : v}{c.sub && c.sub(r) ? <div style={{ fontSize: 12, color: '#9ca3af', fontWeight: 400 }}>{c.sub(r)}</div> : null}</td>;
              })}</tr>;
            })}</tbody>
          </table>
        </div>
      </div>
    );
  }
  var TONE = { credible: '#c98a10', sachets: '#d6453a', muac: '#d6453a', recovered: '#2f9e77', ok: '#3843d0' };
  function ChildRow(c) { // phone
    return (
      <a key={c.id} href={href({ opp: OPP, w: c.username, case: c.id })} style={Object.assign({}, card, { display: 'flex', alignItems: 'center', gap: 10, padding: '10px 12px', textDecoration: 'none', color: INK })}>
        <MiniLine points={c.treat.map(function (r) { return num(r.weight_kg); })} color={TONE[c.flag]} />
        <span style={{ minWidth: 0, flex: 1 }}>
          <span style={{ display: 'block', fontSize: 14.5, fontWeight: 650 }}>{c.name + (SHOWCASE[c.id] ? ' ★' : '')}</span>
          <span style={{ display: 'block', fontSize: 12, color: MUTED, marginTop: 1 }}>{fmt(c.wN, 1) + ' kg · MUAC ' + fmt(c.mN, 1) + ' · ' + c.treat.length + ' visits'}</span>
          <span style={{ display: 'block', marginTop: 5 }}><Chip flag={c.flag} /></span>
        </span>
        <span style={{ textAlign: 'right', flex: '0 0 auto' }}>
          <span style={{ display: 'block', fontSize: 13, fontWeight: 700, color: c.missing > 4 ? BAD : GOOD, fontVariantNumeric: 'tabular-nums' }}>{pct(c.expected - c.missing, c.expected)}</span>
          <span style={{ display: 'block', fontSize: 9.5, color: FAINT, marginTop: 2 }}>empties back</span>
        </span>
        <span style={{ color: '#cbd5e1', fontSize: 20 }}>›</span>
      </a>
    );
  }
  function ChildTable(p) { // desktop
    return <Table title={p.title} note={p.note} rows={p.list.map(function (c) { return Object.assign({ _href: href({ opp: OPP, w: c.username, case: c.id }) }, c); })} cols={[
      { t: 'Child', link: true, f: function (c) { return c.name; }, sub: function (c) { return SHOWCASE[c.id] ? '★ ' + SHOWCASE[c.id] : ''; } },
      { t: 'First visit', f: function (c) { return nice(c.first); } },
      { t: 'Last visit', f: function (c) { return nice(c.last); } },
      { t: 'Visits', n: true, f: function (c) { return c.treat.length; } },
      { t: 'MUAC (cm)', n: true, f: function (c) { return fmt(c.m0, 1) + ' → ' + fmt(c.mN, 1); }, tone: function (c) { return c.m0 != null && c.mN < c.m0 - 0.2 ? 'red' : null; } },
      { t: 'Weight (kg)', n: true, f: function (c) { return fmt(c.w0, 1) + ' → ' + fmt(c.wN, 1); }, tone: function (c) { return c.flag === 'credible' ? 'amber' : null; } },
      { t: 'Sachets given', n: true, f: function (c) { return fmt(c.given); } },
      { t: 'Empties back', n: true, f: function (c) { return fmt(c.expected - c.missing) + ' of ' + fmt(c.expected); }, tone: function (c) { return c.missing > 4 ? 'red' : null; } },
      { t: 'Photos', n: true, f: function (c) { return c.photos || '–'; } },
      { t: 'Status', f: function (c) { return <Chip flag={c.flag} />; } },
    ]} />;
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
    var back = fmt(c.expected - c.missing) + ' of ' + fmt(c.expected) + ' empty sachets came back';
    var facts = {
      recovered: 'MUAC rose from ' + fmt(c.m0, 1) + ' to ' + fmt(c.mN, 1) + ' cm and weight from ' + fmt(c.w0, 1) + ' to ' + fmt(c.wN, 1) + ' kg; ' + back + '.',
      sachets: 'Only ' + back + ', and weight went from ' + fmt(c.w0, 1) + ' to ' + fmt(c.wN, 1) + ' kg.',
      muac: 'MUAC went from ' + fmt(c.m0, 1) + ' to ' + fmt(c.mN, 1) + ' cm while ' + back + '.',
      credible: 'A recorded weight does not fit its scale photo or the visits around it. Look for the red point.',
      ok: 'MUAC ' + fmt(c.m0, 1) + ' to ' + fmt(c.mN, 1) + ' cm, weight ' + fmt(c.w0, 1) + ' to ' + fmt(c.wN, 1) + ' kg; ' + back + '.',
    }[c.flag];
    function Photo(p) {
      var u = img(p.v), open = function () { setBig({ u: u, t: p.label + ': ' + p.value }); };
      return (
        <div style={{ minWidth: 0 }}>
          {u ? <button type="button" aria-label={'Enlarge photo: ' + p.label} onClick={open} style={{ display: 'block', width: '100%', aspectRatio: phone ? '1 / 1' : '4 / 3', padding: 0, borderRadius: 10, overflow: 'hidden', background: '#f1f5f9', border: p.warn ? '2px solid ' + BAD : '1px solid ' + LINE, cursor: 'zoom-in' }}><img src={u} alt="" style={{ width: '100%', height: '100%', objectFit: p.whole ? 'contain' : 'cover', display: 'block' }} /></button>
            : <div style={{ aspectRatio: phone ? '1 / 1' : '4 / 3', borderRadius: 10, background: '#f1f5f9', color: FAINT, fontSize: phone ? 9.5 : 12, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>no photo</div>}
          <div style={{ fontSize: phone ? 13 : 16, fontWeight: 700, color: p.warn ? BAD : INK, marginTop: 5, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>{p.value}</div>
          <div style={{ fontSize: phone ? 10.5 : 12, color: MUTED }}>{p.label}</div>
          {p.note && !phone ? <div style={{ fontSize: 12, color: BAD, fontWeight: 600 }}>{p.note}</div> : null}
        </div>
      );
    }
    var charts = [
      <div key="w" style={card}><div style={Object.assign({}, eyebrow, { marginBottom: 6 })}>Weight, kg</div><Spark points={wpts} label="Weight by visit" /></div>,
      <div key="m" style={card}><div style={Object.assign({}, eyebrow, { marginBottom: 6 })}>MUAC, cm</div><Spark points={mpts} label="MUAC by visit" refY={12.5} refLabel="12.5 recovered" /></div>,
    ];
    return (
      <div style={shell}>
        <Header eyebrow={'RUTF Nigeria · child'} title={c.name} chip={<Chip flag={c.flag} />} sub={wname(c.username) + ' · ' + c.treat.length + ' treatment visits · ' + nice(c.first) + ' – ' + nice(c.last)} />
        <Tiles items={[
          { label: 'MUAC', value: fmt(c.m0, 1) + ' → ' + fmt(c.mN, 1), sub: 'cm · green from 12.5', color: c.mN >= 12.5 ? GOOD : c.mN < c.m0 ? BAD : undefined },
          { label: 'Weight', value: fmt(c.w0, 1) + ' → ' + fmt(c.wN, 1), sub: c.gain != null ? 'kg · ' + fmt(c.gain, 1) + ' g/kg/day' : 'kg' },
          { label: 'Sachets given', value: fmt(c.given), sub: 'RUTF, 92 g each' },
          { label: 'Empties back', value: fmt(c.expected - c.missing) + ' / ' + fmt(c.expected), sub: c.missing ? fmt(c.missing) + ' not accounted for' : 'all accounted for', color: c.missing > 4 ? BAD : undefined },
        ]} />
        <Body>
          <div style={Object.assign({}, card, { borderLeft: '4px solid ' + FLAG[c.flag].color, marginBottom: phone ? 10 : 16 })}>
            <div style={{ fontSize: 11, fontWeight: 800, letterSpacing: 0.6, textTransform: 'uppercase', color: FLAG[c.flag].color }}>{SHOWCASE[c.id] || FLAG[c.flag].label}</div>
            <div style={{ fontSize: 14, lineHeight: 1.4, marginTop: 4, color: INK }}>{facts}</div>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: phone ? 'minmax(0,1fr)' : '1fr 1fr', gap: phone ? 10 : 16 }}>{charts}</div>
          <Eyebrow>{phone ? 'Visits · tap a photo to enlarge' : 'Visit review: each photo beside the number it records'}</Eyebrow>
          <div style={{ display: 'grid', gap: phone ? 8 : 12 }}>{c.treat.slice().reverse().map(function (r) {
            var pv = photoValue(r.photo_scale), wk = num(r.weight_kg);
            var scaleOff = pv != null && wk != null && Math.abs(pv / 100 - wk) >= 0.2;
            var miss = num(r.sachets_missing) || 0, refer = r.muac_refer === 'yes';
            var alerts = [scaleOff ? 'Scale photo shows ' + fmt(pv / 100, 2) + ' kg' : null, miss >= 3 ? miss + ' sachets not accounted for' : null, refer ? 'MUAC falling: referred' : null].filter(Boolean);
            return (
              <div key={r.id} style={card}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 8, gap: 8 }}>
                  <span style={{ fontSize: 14, fontWeight: 650, color: INK, whiteSpace: 'nowrap' }}>{nice(r.visit_date)}</span>
                  {phone && alerts.length ? <span style={{ fontSize: 11.5, fontWeight: 600, color: BAD, textAlign: 'right' }}>{alerts.join(' · ')}</span> : null}
                  {!phone ? <span style={{ fontSize: 12, color: FAINT }}>{'visit ' + r.id}</span> : null}
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: phone ? 8 : 14 }}>
                  <Photo label={phone ? 'given' : 'Sachets handed over'} value={fmt(num(r.sachets_given))} v={r.photo_full} whole />
                  <Photo label={phone ? 'empties' : 'Empties brought back'} value={num(r.empties_expected) ? fmt(num(r.empties_returned)) + ' of ' + fmt(num(r.empties_expected)) : '–'} v={r.photo_empty} whole warn={miss >= 3} note={miss >= 3 ? miss + ' sachets not accounted for' : null} />
                  <Photo label={phone ? 'weight' : 'Weight recorded'} value={fmt(wk, 2) + ' kg'} v={r.photo_scale} warn={scaleOff} note={scaleOff ? 'Scale photo shows ' + fmt(pv / 100, 2) + ' kg' : null} />
                  <Photo label={phone ? 'MUAC' : 'MUAC recorded'} value={fmt(num(r.muac_cm), 1) + ' cm'} v={r.photo_muac} warn={refer} note={refer ? 'MUAC falling: referred' : null} />
                </div>
              </div>
            );
          })}</div>
          <Foot>Synthetic demo data · real program photos of sachets and scales, MUAC tapes drawn · no real children</Foot>
        </Body>
        {big ? (
          <div onClick={function () { setBig(null); }} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.9)', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', zIndex: 50, padding: 16 }}>
            <img src={big.u} alt={big.t} style={{ maxWidth: '100%', maxHeight: '85vh', borderRadius: 12 }} />
            <div style={{ color: '#fff', marginTop: 10, fontSize: 15 }}>{big.t + ' · tap to close'}</div>
          </div>
        ) : null}
      </div>
    );
  }

  // ── worker: their children ─────────────────────────────────────────────────
  if (sel.w) {
    var mine = children.filter(function (c) { return c.username === sel.w; });
    mine.sort(function (a, b) { return (SHOWCASE[b.id] ? 1 : 0) - (SHOWCASE[a.id] ? 1 : 0) || (a.flag === 'ok') - (b.flag === 'ok') || (a.last < b.last ? 1 : -1); });
    var s = sum(mine);
    var GROUPS = [['all', 'All'], ['follow', 'Follow up'], ['recovered', 'Recovered']];
    var inGroup = function (c, k) { return k === 'all' || (k === 'recovered' ? c.flag === 'recovered' : c.flag === 'sachets' || c.flag === 'credible' || c.flag === 'muac'); };
    var shown = mine.filter(function (c) { return inGroup(c, tab); });
    return (
      <div style={shell}>
        <Header eyebrow="RUTF Nigeria · worker" title={wname(sel.w)} sub={s.children + ' children in RUTF treatment · ' + s.visits + ' treatment visits'} />
        <Tiles items={[
          { label: 'Children', value: fmt(s.children), sub: fmt(s.recovered) + ' recovered' },
          { label: 'Sachets given', value: fmt(s.given), sub: 'RUTF, 92 g each' },
          { label: 'Empties back', value: pct(s.returned, s.expected), sub: fmt(s.missing) + ' not accounted for', color: retColor(s) },
          { label: 'To follow up', value: fmt(s.sachets + s.credible + s.muac), sub: s.sachets + ' sachets · ' + s.muac + ' MUAC · ' + s.credible + ' weight', color: WATCH },
        ]} />
        <Body>
          <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>{GROUPS.map(function (g) {
            var on = tab === g[0], n = mine.filter(function (c) { return inGroup(c, g[0]); }).length;
            return <button key={g[0]} type="button" aria-pressed={on} onClick={function () { setTab(g[0]); }} style={{ flex: phone ? 1 : '0 0 auto', minHeight: 36, padding: '0 14px', borderRadius: 999, border: '1px solid ' + (on ? DEEP : LINE), background: on ? DEEP : '#fff', color: on ? '#fff' : INK, fontSize: 13, fontWeight: 600, cursor: 'pointer', whiteSpace: 'nowrap' }}>{g[1] + ' (' + n + ')'}</button>;
          })}</div>
          {phone ? <div style={{ display: 'grid', gap: 6 }}>{shown.map(ChildRow)}</div> : <ChildTable title="Children" note="★ = the four demo stories · click a child to open the visit review" list={shown} />}
          <Foot>Synthetic demo data · no real children</Foot>
        </Body>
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
    var found = wrows.filter(function (r) { return r.name.toLowerCase().indexOf(find.trim().toLowerCase()) >= 0; });
    return (
      <div style={shell}>
        <Header eyebrow="RUTF programme · partner" title="RUTF Nigeria" sub={'Synthetic partner · ' + fmt(all.children) + ' children · ' + wrows.length + ' workers'} />
        <Tiles items={[
          { label: 'Children', value: fmt(all.children), sub: fmt(all.recovered) + ' recovered · ' + fmt(all.referred) + ' referred' },
          { label: 'Sachets given', value: fmt(all.given), sub: 'RUTF, 92 g each' },
          { label: 'Empties back', value: pct(all.returned, all.expected), sub: fmt(all.missing) + ' not accounted for', color: retColor(all) },
          { label: 'To follow up', value: fmt(all.sachets + all.credible + all.muac), sub: 'children', color: WATCH },
        ]} />
        <Body>
          {phone ? (
            <div>
              <input value={find} onChange={function (e) { setFind(e.target.value); }} placeholder="Search workers" aria-label="Search workers" style={{ width: '100%', minHeight: 40, borderRadius: 10, border: '1px solid ' + LINE, padding: '0 12px', fontSize: 16, background: '#fff', boxSizing: 'border-box' }} />
              <div style={Object.assign({}, eyebrow, { margin: '12px 4px 7px', display: 'flex', justifyContent: 'space-between' })}><span>Workers</span><span style={{ textTransform: 'none', letterSpacing: 0, fontWeight: 500 }}>empties back, lowest first</span></div>
              <div style={{ display: 'grid', gap: 8 }}>{found.map(function (r) {
                var t = { red: ['#fde3e1', BAD], amber: ['#fdf0d0', WATCH] }[retTone(r)] || ['#e3f4e8', GOOD];
                return (
                  <a key={r.u} href={r._href} style={Object.assign({}, card, { display: 'flex', alignItems: 'center', gap: 10, padding: '11px 14px', textDecoration: 'none', color: INK })}>
                    <span style={{ minWidth: 0, flex: 1 }}>
                      <span style={{ display: 'block', fontSize: 15, fontWeight: 650 }}>{r.name + (r._hi ? ' ★' : '')}</span>
                      <span style={{ display: 'block', fontSize: 12, color: MUTED, marginTop: 1 }}>{r.children + ' children · ' + fmt(r.given) + ' sachets · ' + r.recovered + ' recovered'}</span>
                      {r.follow ? <span style={{ display: 'block', fontSize: 11.5, fontWeight: 600, color: BAD, marginTop: 5 }}>{r.follow + ' to follow up'}</span> : null}
                    </span>
                    <span style={{ minWidth: 52, textAlign: 'center', fontSize: 12, fontWeight: 700, borderRadius: 7, padding: '2px 6px', background: t[0], color: t[1], fontVariantNumeric: 'tabular-nums' }}>{pct(r.returned, r.expected)}</span>
                    <span style={{ color: '#cbd5e1', fontSize: 20 }}>›</span>
                  </a>
                );
              })}</div>
            </div>
          ) : (
            <Table title="Workers" note="lowest sachet return first · click a worker to see their children" rows={wrows} cols={[
              { t: 'Worker', link: true, f: function (r) { return r.name + (r._hi ? ' ★' : ''); } },
              { k: 'children', t: 'Children', n: true },
              { k: 'visits', t: 'Visits', n: true },
              { t: 'Sachets given', n: true, f: function (r) { return fmt(r.given); } },
              { t: 'Empties back', n: true, f: function (r) { return pct(r.returned, r.expected); }, tone: retTone },
              { t: 'Not accounted for', n: true, f: function (r) { return fmt(r.missing); } },
              { k: 'recovered', t: 'Recovered', n: true },
              { k: 'referred', t: 'Referred', n: true },
              { k: 'follow', t: 'To follow up', n: true },
            ]} />
          )}
          <Foot>{'Empties back: ' + (phone ? '' : 'shaded ') + 'amber under 95%, red under 90% · synthetic demo data · no real children'}</Foot>
        </Body>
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
  var since = nice(children.reduce(function (m, c) { return c.first < m ? c.first : m; }, '9999'));
  var follow = all.sachets + all.credible + all.muac;
  var chart = (
    <div style={Object.assign({}, card, { marginBottom: phone ? 0 : 16, maxWidth: phone ? 'none' : 560 })}>
      <div style={{ fontSize: 14, fontWeight: 600, color: INK, marginBottom: 10 }}>Sachets handed out by week</div>
      <div style={{ display: 'flex', alignItems: 'flex-end', gap: 4, height: 110, borderBottom: '1px solid ' + LINE }}>
        {wk.map(function (k) { return <div key={k} title={nice(k) + ': ' + fmt(weeks[k])} style={{ flex: 1, background: '#a5b4fc', borderRadius: '3px 3px 0 0', height: Math.max(2, (104 * weeks[k]) / maxW) }} />; })}
      </div>
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: MUTED, marginTop: 4 }}><span>{wk.length ? 'w/c ' + nice(wk[0]) : ''}</span><span>{'peak ' + fmt(maxW)}</span><span>{wk.length ? 'w/c ' + nice(wk[wk.length - 1]) : ''}</span></div>
    </div>
  );
  return (
    <div style={shell}>
      <Header eyebrow="RUTF · synthetic" title={phone ? 'RUTF programme' : 'RUTF Program Overview'} sub={phone ? 'Nigeria · ' + fmt(all.children) + ' children since ' + since : fmt(all.children) + ' children · ' + fmt(all.visits) + ' treatment visits · 1 organization · ' + wrows.length + ' workers · since ' + since} />
      <Tiles items={[
        { label: 'Children treated', value: fmt(all.children), sub: fmt(all.recovered) + ' recovered' },
        { label: 'Sachets given', value: fmt(all.given), sub: fmt(Math.round((all.given * 92) / 1000)) + ' kg of RUTF' },
        { label: 'Empties back', value: pct(all.returned, all.expected), sub: fmt(all.missing) + ' not accounted for', color: retColor(all) },
        { label: 'Referred', value: fmt(all.referred), sub: 'MUAC falling or danger signs' },
      ]} />
      <Body>
        {phone ? (
          <div>
            <Eyebrow>Partners</Eyebrow>
            <a href={href({ opp: OPP })} style={Object.assign({}, card, { display: 'flex', alignItems: 'center', gap: 10, textDecoration: 'none', color: INK, marginBottom: 10 })}>
              <span style={{ flex: 1, minWidth: 0 }}>
                <span style={{ display: 'block', fontSize: 15, fontWeight: 650 }}>RUTF Nigeria</span>
                <span style={{ display: 'block', fontSize: 12, color: MUTED, marginTop: 1 }}>{wrows.length + ' workers · ' + fmt(all.children) + ' children'}</span>
                <span style={{ display: 'block', fontSize: 11.5, fontWeight: 600, color: BAD, marginTop: 5 }}>{fmt(follow) + ' children to follow up'}</span>
              </span>
              <span style={{ minWidth: 52, textAlign: 'center', fontSize: 12, fontWeight: 700, borderRadius: 7, padding: '2px 6px', background: '#e3f4e8', color: GOOD }}>{pct(all.returned, all.expected)}</span>
              <span style={{ color: '#cbd5e1', fontSize: 20 }}>›</span>
            </a>
            {chart}
            <Eyebrow>Children to look at</Eyebrow>
            <div style={{ display: 'grid', gap: 6 }}>{featured.map(ChildRow)}</div>
          </div>
        ) : (
          <div>
            <Table title="Organizations" note="click an organization to see its workers" rows={[Object.assign({ _href: href({ opp: OPP }), follow: follow, retRate: all.returned / (all.expected || 1) }, all)]} cols={[
              { t: 'Organization', link: true, f: function () { return 'RUTF Nigeria'; }, sub: function () { return 'synthetic partner · ' + wrows.length + ' workers'; } },
              { k: 'children', t: 'Children', n: true },
              { t: 'Visits', n: true, f: function (r) { return fmt(r.visits); } },
              { t: 'Sachets given', n: true, f: function (r) { return fmt(r.given); } },
              { t: 'Empties back', n: true, f: function (r) { return pct(r.returned, r.expected); }, tone: retTone },
              { t: 'Not accounted for', n: true, f: function (r) { return fmt(r.missing); } },
              { k: 'recovered', t: 'Recovered', n: true },
              { k: 'referred', t: 'Referred', n: true },
              { t: 'To follow up', n: true, f: function (r) { return fmt(r.follow); } },
            ]} />
            <ChildTable title="Children to look at" note="four demo stories · click a child to open the visit review" list={featured} />
            {chart}
          </div>
        )}
        <Foot>Synthetic demo data · no real children</Foot>
      </Body>
    </div>
  );
}

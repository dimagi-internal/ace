function WorkflowUI() {
  // RUTF demo launcher (Edesia, Mon 14 Dec 2026): one tap to each stop. Phone first.
  // Styled like /labs/p/user/ace/demo/. Inline styles on purpose (a stored render may only use
  // Tailwind classes the deployed bundle carries). Built by ACE: scripts/edesia-demo/rutf-*.{ts,jsx}.
  //
  // ── THE DEMO, IN ONE PLACE ──
  // Data review: synthetic opportunity 10243 (program 10242, clone of real opp 2230, visits
  // 15 Sep – 4 Dec 2026), dashboard workflow 14086, run 14088. The four showcase children are
  // all Worker 13 (flw_013); their names, numbers and drawn photos come from
  // scripts/edesia-demo/rutf-showcase.ts (re-apply after any regeneration of program 10242).
  // Supply chain: synthetic program 10172 (opp 10173), Stock Review run 14089, Forecast run 14090.
  var D = { opp: 10243, wf: 14086, run: 14088, worker: 'flw_013', supplyProg: 10172, supplyOpp: 10173, reviewRun: 14089, forecastRun: 14090 };
  var KIDS = [
    { id: 'ab1974d8-e12e-83e7-4501-3c299f5482df', title: 'Recovering well', sub: 'Aisha · MUAC 11.0 → 12.7 cm, every empty sachet back, discharged',
      ask: 'What went well for Aisha, and what does recovery look like in the numbers?' },
    { id: '92720fb0-39b3-cb82-53f0-3cb8c63d8bd4', title: 'Sachets not coming back', sub: 'Usman · 14 a week given, 4–9 empties back, weight flat',
      ask: 'Usman gets 14 sachets a week. Where could they be going, and what should the worker do?' },
    { id: '2558c3f2-9cff-91d0-a284-e9cc299aa578', title: 'MUAC falling: refer', sub: 'Hauwa · eats every sachet, MUAC slides to 10.9 cm',
      ask: 'Hauwa takes all her RUTF but is not getting better. What should happen next?' },
    { id: '530e5a93-1a5c-8bae-d591-4269e246230a', title: 'Weight not credible', sub: 'Yusuf · 9.2 kg recorded on 6 Nov; the scale photo shows 6.9',
      ask: 'Is the weight recorded for Yusuf on 6 November believable?' },
  ];
  function dash(layout, extra) { return '/labs/workflow/' + D.wf + '/run/?run_id=' + D.run + '&opportunity_id=' + D.opp + '&layout=' + layout + (extra || ''); }
  var I = {
    prog: 'M4 20V10M10 20V4M16 20v-7M22 20H2',
    opp: 'M3 21h18M5 21V8l7-5 7 5v13M9 21v-6h6v6',
    flw: 'M16 11a4 4 0 10-8 0M4 20c0-3.3 3.6-6 8-6s8 2.7 8 6',
    child: 'M12 20s-7-4.4-7-10a4 4 0 017-2.6A4 4 0 0119 10c0 5.6-7 10-7 10z',
    box: 'M3 7l9-4 9 4-9 4-9-4zM3 7v10l9 4 9-4V7M12 11v10',
    truck: 'M3 6h11v10H3zM14 9h4l3 3v4h-7M7 19a2 2 0 100-4 2 2 0 000 4zM17 19a2 2 0 100-4 2 2 0 000 4z',
    flow: 'M4 6h16M4 12h10M4 18h5',
    clock: 'M12 7v5l3 2M12 21a9 9 0 100-18 9 9 0 000 18z',
    phone: 'M8 2h8a2 2 0 012 2v16a2 2 0 01-2 2H8a2 2 0 01-2-2V4a2 2 0 012-2zM11 18h2',
  };
  var ASK = {
    prog: 'How many RUTF sachets did we hand out, and how many came back empty?',
    opp: 'Which worker has the most sachets not accounted for, and why might that be?',
    flw: 'Which of this worker’s children should she visit first, and why?',
  };
  function levels(layout, tint, bg) {
    return [
      { href: dash(layout), title: '1 · Programme', sub: 'Children treated, sachets given, empties back', icon: I.prog, ask: ASK.prog,
        todo: 'Read the four tiles, then the weekly sachets chart; tap the partner.' },
      { href: dash(layout, '&opp=' + D.opp), title: '2 · Partner', sub: 'Its 20 workers, lowest sachet return first', icon: I.opp, ask: ASK.opp,
        todo: 'Point at “Empties back”, then open Worker 13 (★).' },
      { href: dash(layout, '&opp=' + D.opp + '&w=' + D.worker), title: '3 · Worker 13', sub: 'Her 23 children; the four ★ tell the stories below', icon: I.flw, ask: ASK.flw,
        todo: 'Show the follow-up chips, then open a child below.' },
    ].concat(KIDS.map(function (k, i) {
      return { href: dash(layout, '&opp=' + D.opp + '&w=' + D.worker + '&case=' + k.id), title: '4' + 'abcd'[i] + ' · ' + k.title, sub: k.sub, icon: I.child, ask: k.ask,
        todo: 'Scroll the visit review: each photo sits beside the number it records. Tap a photo to enlarge.' };
    })).map(function (s) { return Object.assign(s, { tint: tint, bg: bg }); });
  }
  var S = { tint: '#b45309', bg: '#fffbeb' };
  // Live walkthrough: connect-web's worker picker showing one pool worker (opens on Aiki).
  var L = { photos: 'https://drive.google.com/drive/folders/1qsfaLH9lLDk5FI4ELrq9gkvTbMwISouN', channel: 'Community RUTF Treatment' };
  function cw(worker, step, messages) {
    return '/connect-web/workers/?from=rutf-demo&step=' + step + '&worker=' + encodeURIComponent(worker) +
      (messages ? '&then=messages&channel=' + encodeURIComponent(L.channel) : '');
  }
  var GROUPS = [
    { title: 'RUTF on a phone', stops: levels('phone', '#c2410c', '#fff7ed') },
    { title: 'RUTF on a desktop', stops: levels('desk', '#7c3aed', '#f5f3ff') },
    {
      title: 'Supply chain',
      note: 'A second synthetic programme, with its own demo partners, carries the supply chain: tender, award, order, shipment, stores, workers, sachets dispensed.',
      stops: [
        { href: '/supply/purchases/369/?program_id=' + D.supplyProg, title: '1 · Tender → award', sub: '2,000 cartons of RUTF, quotes compared like for like, awarded', icon: I.box,
          todo: 'Show the comparison (USD per sachet, per course, per child treated) and the award rationale.', ask: 'Which supplier was cheapest per child treated, landed in Kano?' },
        { href: '/supply/orders/?program_id=' + D.supplyProg, title: '2 · Orders, shipments, receipts, invoices', sub: 'Each award becomes an order; follow it to delivery and payment', icon: I.truck,
          todo: 'Open an order: shipment, goods received, invoice.', ask: 'Which shipment is still in transit, and when is it due?' },
        { href: '/supply/stock-by-llo/?program_id=' + D.supplyProg, title: '3 · Stores and partners', sub: 'Stock by local partner, warehouse to health post', icon: I.opp,
          todo: 'Open one partner for its stores and its workers.', ask: 'Which partner holds the most stock relative to what it hands out?' },
        { href: '/labs/workflow/11978/run/?run_id=' + D.reviewRun + '&opportunity_id=' + D.supplyOpp, title: '4 · Worker stock', sub: 'Supply Stock Review: who runs out soonest', icon: I.flw,
          todo: 'Show “How long it lasts” per worker.', ask: 'Which worker runs out of RUTF first?' },
        { href: '/supply/flow/?program_id=' + D.supplyProg, title: '5 · Where it went', sub: 'Can we account for every sachet? Warehouse → worker → child → empty sachet', icon: I.flow,
          todo: 'Walk the bar left to right, then “In the household”: empties returned vs missing.', ask: 'Of the sachets that arrived, how many reached children, and how many are missing?' },
        { href: '/labs/workflow/11980/run/?run_id=' + D.forecastRun + '&opportunity_id=' + D.supplyOpp, title: '6 · Forecast', sub: 'Supply Stock Forecast: what children in treatment are still owed', icon: I.clock,
          todo: 'Show when the network runs dry at protocol.', ask: 'When do we need the next order, and how many cartons?' },
      ].map(function (s) { return Object.assign(s, S); }),
    },
    {
      title: 'Live phone walkthrough',
      note: 'In connect-web, as a worker for the made-up partner Bauchi Community Nutrition (Nigeria, NGN). ACE resets it before each demo. Before the visit, save the four photos to your computer: the form asks for each one.',
      stops: [
        { href: cw('ACE Test 9', 1), title: '1 · Hadiza’s opportunity', sub: 'ACE Test 9 · trained, certified, two children in treatment', icon: I.flw,
          todo: 'Use › Community RUTF Treatment – Bauchi. Confirm the NGN 8,000 payment.' },
        { href: L.photos, title: '2 · The four visit photos', sub: 'MUAC 12.3 cm · scale 8.1 kg · 14 empty sachets · 14 in the home', icon: I.box,
          todo: 'Download all four before the visit.' },
        { href: cw('ACE Test 9', 3), title: '3 · Live visit: Zainab, week 5', sub: 'Start a visit › Visits Due › Zainab › Start visit › Visit Form', icon: I.child,
          todo: 'Record the location (anywhere works). MUAC 12.3, weight 8.1 kg, 14 empty sachets back; give 14. Attach each photo. Then Start a visit again: stock is under 14, so only the low-stock alert shows.' },
        { href: cw('ACE Test 9', 4, true), title: '4 · Messages', sub: 'Visit verified · NGN 8,000 sent · RUTF stock low', icon: I.phone,
          ask: 'Musa’s mother says his older brother has been eating some of the sachets. What should I do?' },
        { href: cw('ACE Test', 5, true), title: '5 · A job offer', sub: 'ACE Test · a new recruit, invited only', icon: I.opp,
          todo: 'Use › the job offer message › accept: Learn starts.' },
      ].map(function (s) { return Object.assign(s, { tint: '#0f766e', bg: '#f0fdfa' }); }),
    },
  ];

  var font = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';
  function Icon(p) {
    return (
      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke={p.color} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={p.d} /></svg>
    );
  }
  function Chevron() {
    return (
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#9ca3af" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg>
    );
  }
  return (
    <div style={{ fontFamily: font, maxWidth: 820, margin: '0 auto', padding: '0 4px 24px' }}>
      <div style={{ background: '#7c2d12', borderRadius: 20, padding: '22px 20px 24px', color: '#fff', marginBottom: 16, boxShadow: '0 8px 24px rgba(124,45,18,0.25)' }}>
        <div style={{ fontSize: 12, letterSpacing: 1.2, textTransform: 'uppercase', opacity: 0.8 }}>Connect Labs · RUTF</div>
        <div style={{ fontSize: 26, fontWeight: 700, lineHeight: 1.2, marginTop: 6 }}>From the factory to the child</div>
        <div style={{ fontSize: 15, opacity: 0.85, marginTop: 8, lineHeight: 1.4 }}>Every sachet handed over, every empty one back, every weighing, with a photo. One tap each; 💬 is what to ask the agent there.</div>
      </div>
      {GROUPS.map(function (g) {
        return (
          <div key={g.title} style={{ marginBottom: 18 }}>
            <div style={{ fontSize: 13, fontWeight: 650, color: '#4b5563', textTransform: 'uppercase', letterSpacing: 0.8, margin: '0 4px 8px' }}>{g.title}</div>
            {g.note ? <div style={{ fontSize: 13, color: '#6b7280', margin: '-4px 4px 8px', lineHeight: 1.35 }}>{g.note}</div> : null}
            {g.stops.length ? (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(330px, 100%), 1fr))', gap: 12 }}>
                {g.stops.map(function (s) {
                  return (
                    <a key={s.href} href={s.href} target={/^https?:/.test(s.href) ? '_blank' : undefined} rel="noreferrer" style={{ display: 'flex', alignItems: 'center', gap: 14, background: '#fff', border: '1px solid #e5e7eb', borderRadius: 16, padding: '16px 14px', minHeight: 76, textDecoration: 'none', color: '#111827', boxShadow: '0 1px 3px rgba(0,0,0,0.05)' }}>
                      <div style={{ flex: '0 0 48px', width: 48, height: 48, borderRadius: 14, background: s.bg, display: 'flex', alignItems: 'center', justifyContent: 'center' }}><Icon d={s.icon} color={s.tint} /></div>
                      <div style={{ flex: '1 1 auto', minWidth: 0 }}>
                        <div style={{ fontSize: 17, fontWeight: 650, lineHeight: 1.25 }}>{s.title}</div>
                        <div style={{ fontSize: 14, color: '#6b7280', lineHeight: 1.35, marginTop: 2 }}>{s.sub}</div>
                        {s.todo ? <div style={{ fontSize: 13, color: s.tint, lineHeight: 1.35, marginTop: 6, fontWeight: 550 }}>{'▶ ' + s.todo}</div> : null}
                        {s.ask ? <div style={{ fontSize: 13, color: '#374151', lineHeight: 1.35, marginTop: 6, background: '#f3f4f6', borderRadius: 8, padding: '6px 8px' }}>{'💬 “' + s.ask + '”'}</div> : null}
                      </div>
                      <Chevron />
                    </a>
                  );
                })}
              </div>
            ) : (
              null
            )}
          </div>
        );
      })}
      <div style={{ fontSize: 12, color: '#9ca3af', textAlign: 'center', marginTop: 18 }}>Synthetic demo data · drawn photos · no real children</div>
    </div>
  );
}

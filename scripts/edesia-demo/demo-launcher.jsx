function WorkflowUI(props) {
  // Connect demo launcher: one tap to each stop of the demo, phone or desktop.
  // ONE accent colour (labs indigo), neutral cards that lift on hover. A section is a run of
  // numbered steps; its "Open all" opens exactly the cards it shows. Kangaroo care has a
  // Desktop | Phone switch that decides which view every card (and "Open all") opens.
  // Marketplace links carry ?menu=closed so the section menu starts closed for that visit.
  // Styles: one <style> block with class names prefixed lx- (hover needs CSS), so nothing
  // depends on the Tailwind classes the deployed bundle happens to carry.
  //
  // ── THE DEMO, IN ONE PLACE. To switch partner, worker or baby, edit only this. ──
  // DATE THE RUNS ON THE DATA'S LAST DAY. The showcase babies' last visit is pinned to the
  // data's last day (synthetic image_config.showcase_last_visit_on: end); a report dated even
  // one day earlier cannot see it. After any regeneration: workflow_create_run with
  // period_start = period_end = the last visit date, then update the run ids and asOf.
  var D = {
    programme: 10121,             // KMC (Synthetic) Oct 2026
    opp: 10131,                   // NAMA, the synthetic clone of real opportunity 1488
    partner: 'NAMA, Uganda',
    partnerRow: 'NAMA 1',         // its row in the programme's partner table (there are NAMA 1-3)
    oppReportWf: 9053,
    oppReportRun: 13299,
    worker: 'flw_001',            // three of the four showcase babies are this worker's
    phoneRun: 13296,
    deskRun: 13297,
    deskWorkerRun: 13298,
    asOf: '21 Nov 2026',          // the data's last day
    ntdProgram: 538,              // NTD Campaign Coach – Senegal (Demo)
  };
  // The four showcase babies, one per coaching situation. Names are invented by the
  // generator and change on regeneration: re-read them then.
  var BABIES = [
    { id: '8052b79e-3f0f-4ed1-b848-1913e615a0ed', w: 'flw_007', title: 'A weighing to check',
      sub: 'Baby Ivan · +1,422 g in 7 days', ask: 'Is this weight gain believable?' },
    { id: '039537f1-be49-3f86-25da-ffa3a3fa2d81', w: 'flw_001', title: 'Weight has stalled',
      sub: 'Baby Okello · skin-to-skin down to 9 h', ask: 'Why has this baby stopped gaining, and what should the worker do?' },
    { id: 'd4885bb0-4929-5ede-b7e8-cf2217eb5689', w: 'flw_001', title: 'Danger sign, not referred',
      sub: 'Baby Mugisha · severe chest indrawing', ask: 'What should the worker do for this baby today?' },
    { id: 'a00f18d2-1e4b-2528-3446-333fc7f41fd4', w: 'flw_001', title: 'Growing well',
      sub: 'Baby Ivan · +935 g in 22 days', ask: 'What went well with this baby, and how do we keep it going?' },
  ];
  // Clickable mocks of the two worker apps: pages of programme 380 (workflows 28229 and 28231).
  var KC_APP = '/labs/p/programme/380/';
  var PHONE = '/labs/workflow/13242/run/?run_id=' + D.phoneRun + '&program_id=' + D.programme;
  var DESK_WORKER = '/labs/workflow/12008/run/?run_id=' + D.deskWorkerRun + '&owning_program_id=' + D.programme +
    '&flw=' + D.opp + '%3A%3A' + D.worker + '&source_run=' + D.deskRun + '&source_wf=12000';
  function deskBaby(b) { return DESK_WORKER.replace('%3A%3A' + D.worker, '%3A%3A' + b.w) + '&case=' + b.id; }
  function phoneBaby(b) { return PHONE + '&opp=' + D.opp + '&w=' + b.w + '&case=' + b.id; }

  // ── SENEGAL NTD COACH (messaging only): distributors whose only Connect surface is Messaging
  // with an AI coach that remembers earlier conversations (from their summaries, not from what is
  // on screen) and answers with cards. Each stop opens the Connect Web picker showing only that
  // worker; one tap goes straight into the coach chat. Ask straight away: no scrolling back.
  // PersonalID deletes messages and cards after 7 days and the coach reads only the last 3
  // summaries, so ACE schedule `ntd-demo-prep` (Mon + Thu) re-seeds the memory story:
  // scripts/senegal-smc-demo/setup.ts --steps prep in the ACE repo. Program 538 / opportunity 2582.
  function ntd(worker, step) {
    return '/connect-web/workers/?from=demo&step=' + step + '&worker=' + encodeURIComponent(worker) +
      '&then=messages&channel=' + encodeURIComponent('NTD Campaign Coach');
  }

  // ── RUTF (Edesia): programme to child on synthetic data, the supply chain, and a live phone walkthrough.
  // Data review: synthetic opportunity 10243 (program 10242, clone of real opp 2230, visits
  // 15 Sep – 4 Dec 2026), dashboard workflow 14086, run 14088. The four showcase children are all
  // Worker 13 (flw_013); names, numbers and photos come from ACE's
  // scripts/edesia-demo/rutf-showcase.ts (re-apply `rutf-publish.ts patch` after any regeneration of 10242).
  // Supply chain: synthetic program 10172 (opp 10173), Stock Review run 14089, Forecast run 14090.
  var R = { opp: 10243, wf: 14086, run: 14088, worker: 'flw_013', supplyProg: 10172, supplyOpp: 10173, reviewRun: 14089, forecastRun: 14090,
    photos: 'https://drive.google.com/drive/folders/1qsfaLH9lLDk5FI4ELrq9gkvTbMwISouN', channel: 'Community RUTF Treatment' };
  var KIDS = [
    { id: 'ab1974d8-e12e-83e7-4501-3c299f5482df', title: 'Recovering well', sub: 'Aisha · MUAC 10.8 → 12.7 cm, every empty sachet back, discharged',
      ask: 'What went well for Aisha, and what does recovery look like in the numbers?' },
    { id: '92720fb0-39b3-cb82-53f0-3cb8c63d8bd4', title: 'Sachets not coming back', sub: 'Usman · 14 a week given, 8–13 empties back, weight flat',
      ask: 'Usman gets 14 sachets a week. Where could they be going, and what should the worker do?' },
    { id: '2558c3f2-9cff-91d0-a284-e9cc299aa578', title: 'MUAC falling: refer', sub: 'Hauwa · eats every sachet, MUAC slides to 10.2 cm',
      ask: 'Hauwa takes all her RUTF but is not getting better. What should happen next?' },
    { id: '530e5a93-1a5c-8bae-d591-4269e246230a', title: 'Weight not credible', sub: 'Yusuf · 9.2 kg recorded on 6 Nov; the scale photo shows 6.8',
      ask: 'Is the weight recorded for Yusuf on 6 November believable?' },
  ];
  function rdash(m, extra) {
    return '/labs/workflow/' + R.wf + '/run/?run_id=' + R.run + '&opportunity_id=' + R.opp + '&layout=' + (m === 'desktop' ? 'desk' : 'phone') + (extra || '');
  }
  function rutfRows(m) {
    var w = '&opp=' + R.opp + '&w=' + R.worker;
    return [[
      { n: '1', title: 'Programme', sub: 'Children treated, sachets given, empties back', href: rdash(m),
        todo: 'Read the four tiles, then the weekly sachets chart; tap the partner.', ask: 'How many RUTF sachets did we hand out, and how many came back empty?' },
      { n: '2', title: 'Partner', sub: 'Its 20 workers, lowest sachet return first', href: rdash(m, '&opp=' + R.opp),
        todo: 'Point at “Empties back”, then open Worker 13 (★).', ask: 'Which worker has the most sachets not accounted for, and why might that be?' },
      { n: '3', title: 'Worker 13', sub: 'Her 23 children; the four ★ tell the stories below', href: rdash(m, w),
        todo: 'Show the follow-up chips, then open a child below.', ask: 'Which of this worker’s children should she visit first, and why?' },
    ], KIDS.map(function (k, i) {
      return { n: '4' + 'abcd'[i], title: k.title, sub: k.sub, href: rdash(m, w + '&case=' + k.id),
        todo: 'Scroll the visit review: each photo sits beside the number it records.', ask: k.ask };
    })];
  }
  function cw(worker, step, messages) {
    return '/connect-web/workers/?from=rutf-demo&step=' + step + '&worker=' + encodeURIComponent(worker) +
      (messages ? '&then=messages&channel=' + encodeURIComponent(R.channel) : '');
  }

  var view = React.useState('desktop');
  var mode = view[0], setMode = view[1];
  var rview = React.useState('desktop');
  var rmode = rview[0], setRmode = rview[1];
  var MODES = { kmc: [mode, setMode], rutf: [rmode, setRmode] };
  var openedState = React.useState('');
  var opened = openedState[0], setOpened = openedState[1];

  function kmcRows(m) {
    var desk = m === 'desktop';
    return [[
      { n: '1', title: 'Programme', sub: desk ? 'Kangaroo Care Program Overview' : 'Partners side by side',
        href: desk ? '/labs/workflow/12000/run/?run_id=' + D.deskRun + '&program_id=' + D.programme : PHONE,
        todo: desk ? 'Walk the headline indicators across partners.' : 'Tap a column to re-rank, then tap ' + D.partnerRow + '.',
        ask: desk ? 'Which partner is furthest behind on healthy growth, and why?' : 'Which partner has the most sick babies who weren’t referred?' },
      { n: '2', title: 'Partner: ' + D.partner, sub: desk ? 'KMC Opportunity Report' : 'Its workers and how each is doing',
        href: desk ? '/labs/workflow/' + D.oppReportWf + '/run/?run_id=' + D.oppReportRun + '&opportunity_id=' + D.opp : PHONE + '&opp=' + D.opp,
        todo: desk ? 'Show the partner against target.' : 'Compare its workers, then tap Worker 1.',
        ask: 'Which NAMA worker needs support first, and why?' },
      { n: '3', title: 'Worker', sub: desk ? 'Kangaroo Care Worker Review' : 'Their babies, in KMC and finished',
        href: desk ? DESK_WORKER : PHONE + '&opp=' + D.opp + '&w=' + D.worker,
        todo: 'Show which babies need follow-up.',
        ask: 'Which baby should this worker visit first, and why?' },
    ], BABIES.map(function (b, i) {
      return { n: '4' + 'abcd'[i], title: b.title, sub: b.sub, href: desk ? deskBaby(b) : phoneBaby(b),
        todo: 'Coach about this baby › Send to me, then reply on your phone.', ask: b.ask };
    })];
  }

  var SECTIONS = [
    {
      key: 'connect', title: 'Connect', note: 'Funding and finding partners, and every service as it happens',
      rows: [[
        { title: 'Marketplace', sub: 'Find and fund local organisations', href: '/labs/marketplace/?menu=closed' },
        { title: 'Community Health EOI', sub: 'Who applied, scored on our criteria', href: '/labs/marketplace/rounds/chp-rfi-2026/?menu=closed' },
        { title: 'Pulse night map', sub: 'Every service as it happens', href: '/labs/pulse/v/nightmap/' },
      ]],
    },
    {
      key: 'kmc', title: 'Kangaroo care', note: 'The worker’s apps, then programme to baby',
      groups: [
        { title: 'The worker’s apps',
          note: 'Clickable phone mocks of the two apps a worker uses. Nothing is submitted.',
          rows: [[
            { title: 'Learn', sub: 'Learn Kangaroo Care: the training a worker takes first', href: KC_APP + 'kc-learn-mock/?present=1' },
            { title: 'Deliver', sub: 'Deliver Kangaroo Care: home visits, with demo families and babies', href: KC_APP + 'kc-deliver-mock/?present=1' },
          ]] },
        { title: 'Programme to baby', toggle: 'kmc', note: 'Synthetic data as of ' + D.asOf,
          rows: kmcRows(mode) },
      ],
    },
    {
      key: 'rutf', title: 'RUTF', note: 'From the factory to the child · synthetic data; sachet, scale and MUAC photos are real',
      groups: [
        { title: 'The manager dashboard CBI uses',
          note: 'A synthetic copy of the real RUTF Manager Dashboard (workflow 27846), on the same synthetic data as below.',
          rows: [[
            { title: 'RUTF Manager Dashboard', sub: 'Enrolment against target, treatment results, each FLW’s caseload, commodities',
              href: '/labs/workflow/14628/run/?run_id=14631&opportunity_id=' + R.opp,
              todo: 'Overview first (are we on track?), then the FLWs and Clinical tabs.',
              ask: 'Are we on track to enrol 500 children, and which FLWs are falling behind?' },
          ]],
        },
        { title: 'Programme to child', toggle: 'rutf',
          note: 'Every sachet handed over, every empty one back, every weighing, with its photo.',
          rows: rutfRows(rmode) },
        { title: 'Supply chain',
          note: 'A second synthetic programme, with its own demo partners: tender, award, order, shipment, stores, workers, sachets dispensed.',
          rows: [[
            { n: '1', title: 'Tender → award', sub: '2,000 cartons of RUTF, quotes compared like for like', href: '/supply/purchases/369/?program_id=' + R.supplyProg,
              todo: 'Show the comparison (USD per sachet, per course, per child treated) and the award rationale.', ask: 'Which supplier was cheapest per child treated, landed in Kano?' },
            { n: '2', title: 'Orders to invoices', sub: 'Each award becomes an order; follow it to delivery and payment', href: '/supply/orders/?program_id=' + R.supplyProg,
              todo: 'Open an order: shipment, goods received, invoice.', ask: 'Which shipment is still in transit, and when is it due?' },
            { n: '3', title: 'Stores and partners', sub: 'Stock by local partner, warehouse to health post', href: '/supply/stock-by-llo/?program_id=' + R.supplyProg,
              todo: 'Open one partner for its stores and its workers.', ask: 'Which partner holds the most stock relative to what it hands out?' },
          ], [
            { n: '4', title: 'Worker stock', sub: 'Supply Stock Review: who runs out soonest', href: '/labs/workflow/11978/run/?run_id=' + R.reviewRun + '&opportunity_id=' + R.supplyOpp,
              todo: 'Show “How long it lasts” per worker.', ask: 'Which worker runs out of RUTF first?' },
            { n: '5', title: 'Where it went', sub: 'Warehouse → worker → child → empty sachet', href: '/supply/flow/?program_id=' + R.supplyProg,
              todo: 'Walk the bar left to right, then “In the household”: empties returned vs missing.', ask: 'Of the sachets that arrived, how many reached children, and how many are missing?' },
            { n: '6', title: 'Forecast', sub: 'Supply Stock Forecast: what children in treatment are still owed', href: '/labs/workflow/11980/run/?run_id=' + R.forecastRun + '&opportunity_id=' + R.supplyOpp,
              todo: 'Show when the network runs dry at protocol.', ask: 'When do we need the next order, and how many cartons?' },
          ]],
        },
        { title: 'Live phone walkthrough',
          note: 'In connect-web, as a worker for the made-up partner Bauchi Community Nutrition. ACE resets it before each demo. Save the four photos first: the form asks for each one.',
          openOnly: [cw('ACE Test 9', 1)], openLabel: 'Open the phone',
          rows: [[
            { n: '1', title: 'Hadiza’s opportunity', sub: 'ACE Test 9 · trained, certified, two children in treatment', href: cw('ACE Test 9', 1),
              todo: 'Use › Community RUTF Treatment – Bauchi. Confirm the NGN 8,000 payment.' },
            { n: '2', title: 'The four visit photos', sub: 'MUAC 12.3 cm · scale 8.1 kg · 14 empties · 14 in the home', href: R.photos,
              todo: 'Download all four before the visit.' },
            { n: '3', title: 'Live visit: Zainab, week 5', sub: 'Start a visit › Visits Due › Zainab › Visit Form', href: cw('ACE Test 9', 3),
              todo: 'MUAC 12.3, weight 8.1 kg, 14 empties back; give 14; attach each photo. Start a visit again: only the low-stock alert shows.' },
            { n: '4', title: 'Messages', sub: 'Visit verified · NGN 8,000 sent · RUTF stock low', href: cw('ACE Test 9', 4, true),
              ask: 'Musa’s mother says his older brother has been eating some of the sachets. What should I do?' },
            { n: '5', title: 'A job offer', sub: 'ACE Test · a new recruit, invited only', href: cw('ACE Test', 5, true),
              todo: 'Use › the job offer message › accept: Learn starts.' },
          ]],
        },
      ],
    },
    {
      key: 'msg', title: 'Connect Messaging demos', note: 'An AI coach in the worker’s Connect app',
      groups: [
        {
          title: 'NTD campaign, Senegal',
          note: 'Tap “Use for senegal-smc-demo”, then type each line in a new conversation. Kept ready Mon and Thu; before a demo, ask ACE to “prep the NTD demo”.',
          openLabel: 'Open the chat', openOnly: [ntd('ACE Test 10', 1)],
          rows: [[
            { n: '1', star: 'Start here', title: 'The coach remembers', sub: 'Awa · ACE Test 10', href: ntd('ACE Test 10', 1), askLabel: 'Type',
              ask: "It's Thursday, I'm going back to the family that refused. What was the father worried about, and what should I say this time?" },
            { n: '2', title: 'In French, a dose card', sub: 'Awa · same chat', href: ntd('ACE Test 10', 2), askLabel: 'Type',
              ask: 'Un garçon de 11 ans mesure 1 m 25. Je lui donne combien de comprimés ?' },
            { n: '3', title: 'Her figures, as a chart', sub: 'Awa · same chat', href: ntd('ACE Test 10', 3), askLabel: 'Type',
              ask: 'How am I doing this round compared with before?' },
            { n: '4', title: 'Safety hand-off to a person', sub: 'Moussa · ACE Test 2', href: ntd('ACE Test 2', 4), askLabel: 'Type',
              ask: 'A man I treated yesterday has a swollen face and is breathing badly. I need the supervisor.' },
          ]],
        },
        {
          title: 'Program team side',
          rows: [[
            { title: 'Program team inbox', sub: 'Where step 4’s hand-off lands',
              href: '/labs/messaging/?program=' + D.ntdProgram + '&state=all' },
            { title: 'Message someone directly', sub: 'Anyone on PersonalID, no opportunity',
              href: '/labs/messaging/direct/?program=' + D.ntdProgram },
            { title: 'Coach about a baby', sub: 'Kangaroo care · sent to your phone',
              href: deskBaby(BABIES[2]) },
          ]],
        },
      ],
    },
  ];

  // "Open all": exactly the cards a section (or group) shows, each in its own tab, on one click
  // (labs' actions.openTabs). Browsers open only the first until pop-ups are allowed for labs.
  var actions = (props && props.actions) || {};
  function urlsOf(s) {
    if (s.openOnly) return s.openOnly;
    var out = [];
    (s.rows || []).forEach(function (r) { r.forEach(function (c) { out.push(c.href); }); });
    return out;
  }
  function openAll(key, s) {
    var urls = urlsOf(s);
    try {
      if (urls.length === 1 || !actions.openTabs) urls.forEach(function (u) { window.open(u, '_blank'); });
      else { var r = actions.openTabs(urls); if (r && r.catch) r.catch(function () {}); }
    } catch (e) {}
    setOpened(key);
  }

  var CSS = [
    '.lx{--a:#2b2a8a;--a2:#4f46e5;--soft:#eef0fb;--ink:#0f172a;--body:#475569;--faint:#64748b;--line:#e2e8f0;',
    'font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif;color:var(--ink);max-width:1240px;margin:0 auto;padding:0 8px 32px}',
    '.lx-hero{position:relative;overflow:hidden;border-radius:18px;padding:22px 26px;color:#fff;margin-bottom:26px;',
    'background:radial-gradient(120% 140% at 100% 0%,#4f46e5 0%,rgba(79,70,229,0) 55%),linear-gradient(135deg,#1e1b6b 0%,#2b2a8a 60%,#3730a3 100%);',
    'box-shadow:0 10px 30px rgba(30,27,107,.25)}',
    '.lx-hero small{font-size:12px;letter-spacing:1.4px;text-transform:uppercase;opacity:.75}',
    '.lx-hero h1{font-size:26px;font-weight:750;line-height:1.2;margin:6px 0 0;letter-spacing:-.2px}',
    '.lx-hero p{font-size:14.5px;opacity:.85;margin:6px 0 0}',
    '.lx-sec{margin-bottom:30px}',
    '.lx-head{display:flex;flex-wrap:wrap;align-items:center;gap:6px 12px;margin:0 2px 10px}',
    '.lx-head h2{font-size:18px;font-weight:750;margin:0;letter-spacing:-.1px}',
    '.lx-head h3{font-size:14px;font-weight:700;margin:0;color:var(--body);text-transform:uppercase;letter-spacing:.6px}',
    '.lx-note{font-size:13px;color:var(--faint)}',
    '.lx-tools{margin-left:auto;display:flex;flex-wrap:wrap;justify-content:flex-end;align-items:center;gap:8px}',
    '.lx-hint{font-size:12px;color:var(--faint)}',
    '.lx-btn{font:inherit;font-size:13px;font-weight:600;color:var(--a);background:#fff;border:1px solid var(--line);border-radius:999px;',
    'padding:6px 13px;cursor:pointer;white-space:nowrap;transition:all .15s ease}',
    '.lx-btn:hover{background:var(--a);color:#fff;border-color:var(--a);box-shadow:0 4px 12px rgba(43,42,138,.25)}',
    '.lx-seg{display:inline-flex;border:1px solid var(--line);border-radius:999px;padding:2px;background:#fff}',
    '.lx-seg button{font:inherit;font-size:13px;font-weight:600;border:0;border-radius:999px;padding:5px 13px;cursor:pointer;background:transparent;color:var(--body);transition:all .15s ease}',
    '.lx-seg button[aria-pressed=true]{background:var(--a);color:#fff}',
    '.lx-seg button[aria-pressed=false]:hover{color:var(--a)}',
    '.lx-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(250px,100%),1fr));gap:12px;margin-bottom:12px}',
    '.lx-card{position:relative;display:flex;flex-direction:column;gap:7px;height:100%;box-sizing:border-box;background:#fff;',
    'border:1px solid var(--line);border-radius:14px;padding:15px 15px 13px;text-decoration:none;color:var(--ink);',
    'box-shadow:0 1px 2px rgba(15,23,42,.04);transition:transform .18s ease,box-shadow .18s ease,border-color .18s ease}',
    '.lx-card:hover{transform:translateY(-3px);border-color:#c7d2fe;box-shadow:0 12px 28px rgba(43,42,138,.13),0 2px 6px rgba(15,23,42,.06)}',
    '.lx-card:focus-visible{outline:2px solid var(--a2);outline-offset:2px}',
    '.lx-top{display:flex;align-items:flex-start;gap:10px}',
    '.lx-n{flex:0 0 auto;min-width:26px;height:26px;padding:0 7px;box-sizing:border-box;border-radius:999px;background:var(--soft);color:var(--a);',
    'font-size:13px;font-weight:700;display:flex;align-items:center;justify-content:center;transition:all .18s ease}',
    '.lx-card:hover .lx-n{background:var(--a);color:#fff}',
    '.lx-t{flex:1 1 auto;min-width:0}',
    '.lx-t b{display:block;font-size:15.5px;font-weight:650;line-height:1.3}',
    '.lx-t span{display:block;font-size:13px;color:var(--faint);line-height:1.35;margin-top:1px}',
    '.lx-go{color:#94a3b8;font-size:18px;line-height:22px;transition:transform .18s ease,color .18s ease}',
    '.lx-card:hover .lx-go{transform:translateX(3px);color:var(--a)}',
    '.lx-star{position:absolute;top:-9px;right:14px;font-size:11px;font-weight:700;letter-spacing:.3px;color:#fff;background:var(--a2);border-radius:999px;padding:2px 9px;box-shadow:0 3px 8px rgba(79,70,229,.3)}',
    '.lx-todo{font-size:13px;color:var(--body);line-height:1.45}',
    '.lx-ask{margin-top:auto;font-size:13px;line-height:1.45;background:#f8fafc;border:1px solid #eef2f7;border-radius:9px;padding:7px 10px;transition:background .18s ease}',
    '.lx-card:hover .lx-ask{background:var(--soft);border-color:#e0e7ff}',
    '.lx-ask em{font-style:normal;color:var(--a);font-weight:650}',
    '.lx-group{margin:0 0 6px}',
    '.lx-foot{font-size:12px;color:#94a3b8;text-align:center;margin-top:8px}',
  ].join('');

  function Card(p) {
    var s = p.s;
    return (
      <a className="lx-card" href={s.href} target={/^https?:/.test(s.href) ? '_blank' : undefined} rel="noreferrer">
        {s.star ? <span className="lx-star">{'★ ' + s.star}</span> : null}
        <div className="lx-top">
          {s.n ? <div className="lx-n">{s.n}</div> : null}
          <div className="lx-t"><b>{s.title}</b><span>{s.sub}</span></div>
          <div className="lx-go">›</div>
        </div>
        {s.todo ? <div className="lx-todo">{s.todo}</div> : null}
        {s.ask ? <div className="lx-ask"><em>{(s.askLabel || 'Ask') + ': '}</em>{'“' + s.ask + '”'}</div> : null}
      </a>
    );
  }

  function Tools(p) {
    var s = p.s, n = urlsOf(s).length;
    if (!n || (n === 1 && !s.toggle && !s.openLabel)) return null;
    return (
      <div className="lx-tools">
        {opened === p.k && n > 1 ? <span className="lx-hint">Only one tab? Allow pop-ups for labs in the address bar, then click again.</span> : null}
        {s.toggle ? (
          <div className="lx-seg">
            {[['desktop', 'Desktop'], ['phone', 'Phone']].map(function (o) {
              var mm = MODES[s.toggle];
              return <button key={o[0]} type="button" aria-pressed={mm[0] === o[0] ? 'true' : 'false'}
                onClick={function () { mm[1](o[0]); setOpened(''); }}>{o[1]}</button>;
            })}
          </div>
        ) : null}
        <button type="button" className="lx-btn" onClick={function () { openAll(p.k, s); }}>
          {(s.openLabel || 'Open all ' + n + ' tabs') + ' ↗'}
        </button>
      </div>
    );
  }

  function Rows(p) {
    return p.rows.map(function (row, ri) {
      return <div key={ri} className="lx-grid">{row.map(function (c) { return <Card key={(c.n || '') + c.title} s={c} />; })}</div>;
    });
  }

  return (
    <div className="lx">
      <style>{CSS}</style>
      <div className="lx-hero">
        <small>Connect Labs · demo</small>
        <h1>From funding to the frontline</h1>
        <p>One tap per stop. “Ask” is what to type into the agent there.</p>
      </div>

      {SECTIONS.map(function (s) {
        return (
          <section key={s.key} className="lx-sec">
            <div className="lx-head">
              <h2>{s.title}</h2>
              {s.note ? <span className="lx-note">{s.note}</span> : null}
              {s.rows ? <Tools s={s} k={s.key} /> : null}
            </div>
            {s.rows ? <Rows rows={s.rows} /> : null}
            {(s.groups || []).map(function (g) {
              var k = s.key + ':' + g.title;
              return (
                <div key={k} className="lx-group">
                  <div className="lx-head">
                    <h3>{g.title}</h3>
                    {g.note ? <span className="lx-note">{g.note}</span> : null}
                    <Tools s={g} k={k} />
                  </div>
                  {g.rows ? <Rows rows={g.rows} /> : null}
                </div>
              );
            })}
          </section>
        );
      })}

      <div className="lx-foot">Synthetic demo data · no real patients</div>
    </div>
  );
}

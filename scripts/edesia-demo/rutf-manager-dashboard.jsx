// SYNTHETIC COPY of "[Shared] RUTF Manager Dashboard" (workflow 27846 on real opportunity 2230), made by ACE on
// 21 Dec 2026 for the Edesia demo, running on synthetic opportunity 10243. Real data embedded in the original
// (FLW names, CBI's HQ referral export, exported supervisor observations) is removed; the FLW -> community roster is
// generated from the synthetic workers. Supervisor observations come from opportunity 2348, which has no synthetic twin.
function synRoster(list) {
    var C = ['Bulabulin', 'Dala', 'Gwange_1', 'Maimusari'];
    return (list || []).map(function (w) {
        var n = parseInt(String(w.username || '').replace(/\D/g, ''), 10) || 0;
        return { name: w.name || w.username, community: C[n % 4] };
    });
}
function WorkflowUI({ definition, instance, workers, pipelines, links, actions, onUpdateState, view, workflows }) {
    // The workflow also reads the Supervisor opportunity, only for the observation checklist: its
    // supervisors are not FLWs, and its rows belong in no pipeline but observations.
    var SUPERVISOR_OPP = 2348;
    function notSupervisorOpp(r) { return Number(r.opportunity_id) !== SUPERVISOR_OPP; }
    var oppWorkers = React.useMemo(function () {
        return (view.workers || []).filter(notSupervisorOpp);
    }, [view.workers]);
    var livePipelines = React.useMemo(function () {
        var p = view.pipelines;
        if (!p) return p;
        var out = {};
        Object.keys(p).forEach(function (k) {
            var src = p[k];
            if (!src || !src.rows) { out[k] = src; return; }
            var keep = k === 'observations'
                ? function (r) { return r.form_name === 'Supervisor Observation Checklist'; }
                : notSupervisorOpp;
            out[k] = Object.assign({}, src, { rows: src.rows.filter(keep) });
        });
        return out;
    }, [view.pipelines]);

    // Referral visits and referral follow-ups recorded in CommCare HQ that Connect never received (before Version 23 a visit
    // that ended in a referral had no Connect unit, and most follow-up forms had not synced). From CBI's HQ export of 29 Nov 2026.
    // Each row: [form id, one-way hash of the child id, FLW username, time, v = referral visit / f = follow-up, outcome].
    // No child names. A row is skipped when Connect already has that form. Remove once Connect has these forms.
    var HQ_REFERRALS = []; // Synthetic copy: CBI's HQ export rows are not carried over.
    function hqHash(s) {
        var a = 5381, b = 52711;
        s = String(s);
        for (var i = 0; i < s.length; i++) { var c = s.charCodeAt(i); a = (((a << 5) + a) ^ c) | 0; b = (((b << 7) + b) ^ c) | 0; }
        return (a >>> 0).toString(36) + '-' + (b >>> 0).toString(36);
    }
    function hqByTime(x, y) {
        var kx = String(x.visit_date || '').slice(0, 10) + '|' + String(x.date_created || '').slice(11, 19);
        var ky = String(y.visit_date || '').slice(0, 10) + '|' + String(y.date_created || '').slice(11, 19);
        return kx < ky ? -1 : (kx > ky ? 1 : 0);
    }
    var hqRefRows = React.useMemo(function () {
        var p = livePipelines || {};
        var mp = (p.map_points && p.map_points.rows) || [];
        var byHash = {};
        mp.forEach(function (r) { if (r.entity_id) { var h = hqHash(r.entity_id); if (!byHash[h]) byHash[h] = r.entity_id; } });
        var have = {};
        ((p.referrals && p.referrals.rows) || []).forEach(function (r) { if (r.instance_id) have[r.instance_id] = true; });
        mp.forEach(function (r) { if (r.form_instance_id) have[r.form_instance_id] = true; });
        var out = [];
        HQ_REFERRALS.forEach(function (h) {
            var e = byHash[h[1]];
            if (!e || have[h[0]]) return;
            out.push({ form_name: h[4] === 'v' ? 'Referral Visit (HQ)' : 'Followup Referred Children', entity_id: e, username: h[2],
                visit_date: h[3], date_created: h[3], outcome_value: h[5], instance_id: h[0], hq: true });
        });
        return out;
    }, [livePipelines]);

    var allRows = (livePipelines && livePipelines.performance_data && livePipelines.performance_data.rows) || [];
    var allMapRows = (livePipelines && livePipelines.map_points && livePipelines.map_points.rows) || [];
    var config = definition.config || {};

    // Targets. Phases 1 and 2 aim for 500 children; phase 3 raises this to 2,500.
    var ENROL_TARGET = 500;
    var PHASE3_TARGET = 2500;
    // Green and red lines from the Connect-RUTF M&E framework (V2). Between them is amber.
    var BANDS = {
        recovery: { green: 75, red: 50 },     // IND-01, higher is better
        death: { green: 10, red: 15 },        // IND-03, lower is better
        default: { green: 15, red: 25 },      // IND-04, lower is better
        caseload: { gLo: 13, gHi: 17, rLo: 12, rHi: 20 }, // IND-43, set for CBI's current aim of ~15 per FLW (Dec 2026; was 9-11 / 8-15)
        window: { green: 85, red: 70 },       // IND-07
        chc: { gLo: 4, gHi: 14, rLo: 3, rHi: 16 },      // IND-15
        photo: { green: 95, red: 80 },        // IND-75
    };
    // The framework leaves minimum sample sizes to the M&E lead; rates on fewer than this are not coloured.
    var MIN_SAMPLE = 20;
    // IND-06: the framework's modelled month-end enrolment ramp to the CIFF phase targets.
    var RAMP = [
        ['2026-08-31', 200], ['2026-09-30', 200], ['2026-10-31', 210], ['2026-11-30', 265], ['2026-12-31', 340],
        ['2027-01-31', 415], ['2027-02-28', 500], ['2027-03-31', 750], ['2027-04-30', 1150], ['2027-05-31', 1600],
        ['2027-06-30', 2050], ['2027-07-31', 2400], ['2027-08-31', 2500],
    ];
    var MUAC_FIX_DAY = '2026-10-13'; // MUAC entry bug fixed in the app on this day
    // Measurement checks. Provisional: "unlikely" lines and the MUAC change line are the framework's rough
    // references (MUAC 9 to 20 cm, weight at least the 4 kg enrolment floor, MUAC change over 1 cm a week),
    // for Njiru to confirm; "impossible" lines are outside any child aged 6 to 59 months.
    var MEASURE = {
        muacImpossible: [6, 26], muacUnlikely: [9, 20], muacChangePerWeek: 1,
        weightImpossible: [2, 30], weightUnlikely: [4, 20], weightGainGkgDay: 20, weightLossShare: 0.10,
    };
    // A child is overdue once their scheduled visit is 2 or more days past.
    var OVERDUE_DAYS = 2;

    // FLW -> community roster, shared with the supervisor dashboard. Names must match
    // Connect's own worker names exactly (usernames are hashed), so casing is not tidied.
    var COMMUNITY_FILTERS = [
        { id: 'Bulabulin', label: 'Bulabulin', communities: ['Bulabulin'] },
        { id: 'Dala', label: 'Dala', communities: ['Dala'] },
        { id: 'Gwange_1', label: 'Gwange 1', communities: ['Gwange_1'] },
        { id: 'Maimusari', label: 'Maimusari', communities: ['Maimusari'] },
    ];
    // Synthetic copy: each synthetic worker is placed in one of the four communities by its number.
    var FLW_COMMUNITY_ROSTER = synRoster(oppWorkers);
    var COMMUNITY_BY_NAME = {};
    FLW_COMMUNITY_ROSTER.forEach(function (r) { COMMUNITY_BY_NAME[r.name] = r.community; });
    // Only the programme's FLWs: on the community roster, or with at least one visit at any review status.
    // Someone still on the opportunity in Connect who left before working is not shown.
    var allWorkers = React.useMemo(function () {
        var worked = {};
        ((livePipelines && livePipelines.ledger && livePipelines.ledger.rows) || []).forEach(function (r) { worked[r.username] = true; });
        allRows.forEach(function (r) { if (r.total_visits) worked[r.username] = true; });
        return oppWorkers.filter(function (w) { return COMMUNITY_BY_NAME[w.name] || worked[w.username]; });
    }, [oppWorkers, livePipelines, allRows]);

    // Each nurse supervisor and the FLWs they supervise, from CBI. Names must match Connect's
    // worker names exactly. Until this is filled in, the page filters by community only.
    var SUPERVISOR_ROSTER = [
        // { supervisor: 'Supervisor name', flws: ['FLW name', 'FLW name'] },
    ];
    var SUPERVISOR_FILTERS = SUPERVISOR_ROSTER.map(function (r) {
        return { id: 'sup:' + r.supervisor, label: r.supervisor, names: r.flws };
    });
    var ALL_FILTERS = SUPERVISOR_FILTERS.concat(COMMUNITY_FILTERS);
    function inFilter(f, name) {
        return f.names ? f.names.indexOf(name) >= 0 : f.communities.indexOf(COMMUNITY_BY_NAME[name]) >= 0;
    }
    // A child whose scheduled visit is this many days past with no visit recorded. Not the same as at risk of
    // default (3 failed visit attempts): failed attempts are not sent to Connect, so they cannot be shown yet.
    var AT_RISK_DAYS = 7;

    var [community, setCommunity] = React.useState('all');
    var filterDef = ALL_FILTERS.filter(function (x) { return x.id === community; })[0] || null;
    // Gender filter: girls or boys. It only touches the visit rows tied to a child (the gender is read from the ending
    // of the child's Connect ID), so the figures about enrolled children follow it. Rows with no child on them
    // (most Screenings) cannot be split by gender and are dropped while a gender is picked.
    var [sexFilter, setSexFilter] = React.useState('all');
    var sexOn = sexFilter !== 'all';
    var sexLabel = sexFilter === 'girls' ? 'girls' : 'boys';
    var scopedData = React.useMemo(function () {
        var base;
        if (community === 'all') {
            base = { workers: allWorkers, rows: allRows, mapRows: allMapRows };
        } else {
            var f = filterDef;
            var users = {};
            allWorkers.forEach(function (w) { if (f && inFilter(f, w.name)) users[w.username] = true; });
            base = {
                workers: allWorkers.filter(function (w) { return users[w.username]; }),
                rows: allRows.filter(function (r) { return users[r.username]; }),
                mapRows: allMapRows.filter(function (r) { return users[r.username]; }),
            };
        }
        if (sexFilter === 'all') return base;
        var want = sexFilter === 'girls' ? 'Girls' : 'Boys';
        return {
            workers: base.workers,
            rows: base.rows,
            mapRows: base.mapRows.filter(function (r) { return !!r.entity_id && sexOfEntity(r.entity_id) === want; }),
        };
    }, [community, sexFilter, allWorkers, allRows, allMapRows]);
    var liveWorkers = scopedData.workers;
    var rows = scopedData.rows;
    var mapRows = scopedData.mapRows;

    // Phone-width layout switch.
    var [isMobile, setIsMobile] = React.useState(typeof window !== 'undefined' && window.innerWidth < 640);
    React.useEffect(function () {
        function onResize() { setIsMobile(window.innerWidth < 640); }
        window.addEventListener('resize', onResize);
        return function () { window.removeEventListener('resize', onResize); };
    }, []);


    var todayStr = new Date().toISOString().slice(0, 10);

    // One record per real submission: an enrolling Screening appears twice in the
    // visit data (once for the child, once for the treatment record) with the same
    // form instance id, so raw rows would count every enrolled child twice.
    function dayOf(v) { return v ? String(v).slice(0, 10) : null; }
    function dayNum(s) { return Math.round(new Date(s + 'T00:00:00Z').getTime() / 86400000); }
    function addDays(s, n) {
        var d = new Date(s + 'T00:00:00Z');
        d.setUTCDate(d.getUTCDate() + n);
        return d.toISOString().slice(0, 10);
    }
    function weekStartOf(s) {
        var d = new Date(s + 'T00:00:00Z');
        d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
        return d.toISOString().slice(0, 10);
    }
    function meanOf(a) {
        if (!a.length) return null;
        var t = 0;
        a.forEach(function (x) { t += x; });
        return t / a.length;
    }
    function medianOf(a) {
        if (!a.length) return null;
        var s = a.slice().sort(function (x, y) { return x - y; });
        var m = Math.floor(s.length / 2);
        return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
    }
    function fmtNum(v, d) { return v == null ? '—' : v.toFixed(d); }

    // SAM at Screening: the app's own SAM flag, OR MUAC under 11.5 cm, OR bilateral
    // oedema grade 1 or 2. The app sets its flag (rutf_enrollment) essentially only when
    // it enrols, so on its own it misses SAM children referred instead of enrolled.
    // A child referred before any MUAC was taken cannot be counted here.
    function isSamScreening(row) {
        if (!row) return false;
        if (row.sam_confirmed === 'yes') return true;
        if (row.muac_cm != null && row.muac_cm < 11.5) return true;
        return row.enrollment_oedema_grade === 'grade_1' || row.enrollment_oedema_grade === 'grade_2';
    }

    var submissions = React.useMemo(function () {
        var seen = {};
        var out = [];
        mapRows.forEach(function (r) {
            var fn = r.form_name ? r.form_name.trim() : '';
            if (fn !== 'Screening' && fn !== 'Visit Form') return;
            var day = dayOf(r.visit_date);
            if (!day) return;
            var key = r.form_instance_id || ((r.entity_id || '') + '|' + fn + '|' + day + '|' + (r.username || ''));
            if (seen[key]) {
                if (!seen[key].entity && r.entity_id) seen[key].entity = r.entity_id;
                return;
            }
            var rec = { form: fn, day: day, username: r.username, entity: r.entity_id || null, row: r };
            seen[key] = rec;
            out.push(rec);
        });
        return out;
    }, [mapRows]);

    var monthlyEntities = React.useMemo(function () {
        var m = {};
        mapRows.forEach(function (r) {
            if (r.form_name && r.form_name.trim() === 'Monthly Visit' && r.entity_id) m[r.entity_id] = true;
        });
        return m;
    }, [mapRows]);

    // Children whose Screening decision was "enrolled", counted once each (first
    // such Screening wins) and credited to the FLW who enrolled them.
    var enrolledByEntity = React.useMemo(function () {
        var m = {};
        submissions.forEach(function (s) {
            if (s.form !== 'Screening' || !s.entity) return;
            if (s.row.initial_enrollment_decision !== 'enrolled') return;
            if (!m[s.entity] || s.day < m[s.entity].day) {
                m[s.entity] = { entity: s.entity, day: s.day, username: s.username, oedema: s.row.enrollment_oedema_grade, admissionMuac: s.row.initial_muac != null ? s.row.initial_muac : s.row.muac_cm };
            }
        });
        return m;
    }, [submissions]);

    // Referral follow-ups: the Followup Referred Children and Call Non-Referred Sick Children forms, read from the
    // `referrals` pipeline (empty until that pipeline is added to this workflow). The latest per child. `outcome_value`
    // is what the form itself worked out: enrolled, deceased, refused, family_not_found or visit_referred (still not
    // resolved); the call form says lost_to_followup where the other says family_not_found.
    var latestReferralByEntity = React.useMemo(function () {
        var m = {};
        var rows = (((livePipelines && livePipelines.referrals && livePipelines.referrals.rows) || []).concat(hqRefRows)).sort(hqByTime);
        rows.forEach(function (r) {
            var fn = String(r.form_name || '').trim().toLowerCase();
            if (fn !== 'followup referred children' && fn !== 'call non-referred sick children' && fn !== 'referral visit (hq)') return;
            var e = r.entity_id;
            var day = dayOf(r.visit_date);
            if (!e || !day) return;
            var oc = r.outcome_value || '';
            if (oc === 'lost_to_followup') oc = 'family_not_found';
            if (!m[e] || day >= m[e].day) m[e] = { day: day, outcome: oc };
        });
        return m;
    }, [livePipelines]);

    var latestVisitByEntity = React.useMemo(function () {
        var m = {};
        submissions.forEach(function (s) {
            if (s.form !== 'Visit Form' || !s.entity) return;
            if (!m[s.entity] || s.day >= m[s.entity].day) m[s.entity] = s;
        });
        return m;
        // latestReferralByEntity: so every figure built from this one is rebuilt when referral rows arrive.
    }, [submissions, latestReferralByEntity]);

    function statusOfEntity(e) {
        var v = latestVisitByEntity[e];
        // A referral follow-up recorded after the last visit says where the child is now.
        var rf = latestReferralByEntity[e];
        if (rf && (!v || rf.day > v.day)) {
            if (rf.outcome === 'deceased') return 'deceased';
            if (rf.outcome === 'refused' || rf.outcome === 'family_not_found' || rf.outcome === 'lost_for_follow_up') return 'lost_for_follow_up';
            if (rf.outcome === 'visit_referred') return 'referred_pending';
            if (rf.outcome === 'enrolled') return 'active';
        }
        if (!v) return 'active';
        var ov = v.row.outcome_value;
        if (ov === 'deceased') return 'deceased';
        if (v.row.default_reason) return 'default';
        if (ov === 'recovered') return 'recovered';
        if (ov === 'non_response') return 'non_response';
        if (ov === 'lost_for_follow_up') return 'lost_for_follow_up';
        if (ov === 'visit_referred') return 'referred_pending';
        return 'active';
    }

    // Overdue = scheduled visit OVERDUE_DAYS or more days ago, still in treatment, no later visit.
    var overdueCutoff = addDays(todayStr, -OVERDUE_DAYS);

    // Every enrolled child with their current status. This one list drives every
    // "enrolled", "in treatment now" and exit figure on the page, so they always add up.
    var childStatus = React.useMemo(function () {
        var next = {};
        submissions.forEach(function (s) {
            if (!s.entity || !s.row.next_visit_date) return;
            if (!next[s.entity] || s.day >= next[s.entity].day) next[s.entity] = { day: s.day, date: String(s.row.next_visit_date).slice(0, 10) };
        });
        var out = {};
        Object.keys(enrolledByEntity).forEach(function (e) {
            var st = statusOfEntity(e);
            var nd = next[e] ? next[e].date : null;
            out[e] = {
                entity: e,
                username: enrolledByEntity[e].username,
                status: st,
                next: nd,
                overdue: st === 'active' && !!nd && nd <= overdueCutoff,
                atRisk: st === 'active' && !!nd && nd <= addDays(todayStr, -AT_RISK_DAYS),
            };
        });
        return out;
    }, [submissions, enrolledByEntity, latestVisitByEntity, overdueCutoff]);

    // Sex of each enrolled child. No form Connect receives asks it (it is on the registration forms only),
    // but the app builds the child's Connect ID from name + age + sex, so the ID ends in "female" or "male".
    // Only the ending is read; the ID itself, which holds the child's name, is never shown.
    function sexOfEntity(e) {
        var id = String(e || '').toLowerCase();
        if (id.slice(-6) === 'female') return 'Girls';
        if (id.slice(-4) === 'male') return 'Boys';
        return 'Not known';
    }
    var bySex = React.useMemo(function () {
        var rows = {};
        ['Girls', 'Boys', 'Not known'].forEach(function (k) {
            rows[k] = { sex: k, enrolled: 0, active: 0, referred: 0, recovered: 0, otherExit: 0 };
        });
        Object.keys(childStatus).forEach(function (e) {
            var r = rows[sexOfEntity(e)];
            var st = childStatus[e].status;
            r.enrolled += 1;
            if (st === 'active') r.active += 1;
            else if (st === 'referred_pending') r.referred += 1;
            else if (st === 'recovered') r.recovered += 1;
            else r.otherExit += 1;
        });
        return ['Girls', 'Boys', 'Not known'].map(function (k) { return rows[k]; }).filter(function (r) { return r.enrolled > 0 || r.sex !== 'Not known'; });
    }, [childStatus]);

    function emptyCounts() {
        return { enrolled: 0, active: 0, referred_pending: 0, recovered: 0, deceased: 0, non_response: 0, default: 0, lost_for_follow_up: 0, overdue: 0, atRisk: 0 };
    }
    var statusCounts = React.useMemo(function () {
        var tot = emptyCounts();
        var byFlw = {};
        Object.keys(childStatus).forEach(function (e) {
            var c = childStatus[e];
            var u = c.username || '(unknown)';
            if (!byFlw[u]) byFlw[u] = emptyCounts();
            [tot, byFlw[u]].forEach(function (t) {
                t.enrolled += 1;
                t[c.status] += 1;
                if (c.overdue) t.overdue += 1;
                if (c.atRisk) t.atRisk += 1;
            });
        });
        return { tot: tot, byFlw: byFlw };
    }, [childStatus]);
    // Children counted as in treatment with nothing recorded for them (visit, or referral visit or follow-up) for 4+ weeks.
    var NOT_SEEN_DAYS = 28;
    var notSeenInTreatment = React.useMemo(function () {
        var cutoff = addDays(todayStr, -NOT_SEEN_DAYS);
        return Object.keys(childStatus).filter(function (e) {
            if (childStatus[e].status !== 'active') return false;
            var last = enrolledByEntity[e] ? enrolledByEntity[e].day : null;
            var v = latestVisitByEntity[e];
            if (v && (!last || v.day > last)) last = v.day;
            var rf = latestReferralByEntity[e];
            if (rf && (!last || rf.day > last)) last = rf.day;
            return !!last && last < cutoff;
        }).length;
    }, [childStatus, enrolledByEntity, latestVisitByEntity, latestReferralByEntity, todayStr]);

    var [activeTab, setActiveTab] = React.useState('dashboard');
    // Referrals during treatment are not yet counted correctly; flag it wherever they show.
    var REFERRAL_NOTE = (
        <div className="text-xs text-amber-900 bg-amber-50 border border-amber-300 rounded px-3 py-2">
            <b>Referrals during treatment include visits recorded in CommCare HQ up to 28 Nov.</b> Newer referral visits will show once they reach Connect.
        </div>
    );
    // The period the Overview and Supervision figures cover; "now" figures ignore it.
    var [period, setPeriod] = React.useState('all');
    var [stockSub, setStockSub] = React.useState('weekly');
    var [openDef, setOpenDef] = React.useState(null);
    var [showMeasureFlags, setShowMeasureFlags] = React.useState(false);
    var [caseFilter, setCaseFilter] = React.useState('all');

    // The supervisor dashboard's saved state: supervisors record follow-ups ("followup:<child>")
    // and checked measurements ("checked:...") there. Declared in workflow_sources as "supervision".
    var SUPERVISOR_WORKFLOW = 27240;
    var SUPERVISOR_RUN_ID = 27243;
    var SUPERVISOR_URL = '/labs/workflow/27240/run?run_id=27243&opportunity_id=10243';
    var [supState, setSupState] = React.useState({ status: 'loading', state: {}, runId: null });
    React.useEffect(function () {
        // The run supervisors work in (SUPERVISOR_URL). The newest run of the supervisor dashboard can be an empty one
        // opened by someone without this run id, so "latest run" must not be used here.
        var runId = SUPERVISOR_RUN_ID;
        var cancelled = false;
        fetch('/labs/workflow/api/run/' + runId + '/', { credentials: 'same-origin' })
            .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
            .then(function (d) {
                if (!cancelled) setSupState({ status: 'ok', state: (d && d.run && d.run.state) || {}, runId: runId });
            })
            .catch(function (e) {
                if (!cancelled) setSupState({ status: 'error', state: {}, runId: runId, message: String((e && e.message) || e) });
            });
        return function () { cancelled = true; };
    }, []);

    // ---- Stock tabs: the ledger loads only when a stock tab is first opened ----
    var STOCK_SUBS = [['weekly', 'Weekly check and what to issue'], ['notes', 'How it is counted']];
    // Stock rows load with the page; until they arrive, or if the source is switched to on demand, they are fetched when a stock tab opens.
    var eagerLedger = livePipelines && livePipelines.ledger && livePipelines.ledger.rows;
    var [stockData, setStockData] = React.useState(eagerLedger && eagerLedger.length ? { status: 'ok', rows: eagerLedger, message: '' } : { status: 'idle', rows: [], message: '' });
    // Stock shows on the planning tab, the Overview (programme stock) and Supervision (FLW stock follow-up).

    // Supervisor observations of FLWs (Supervisor Observation Checklist, opp 2348), for the FLWs in the current filter.
    // Observations recorded in CommCare before the checklist moved to Connect, plus two from 26 Oct not yet in
    // Connect, from CBI's export of 26 Oct (child names and notes left out). Connect's own copy of a submission
    // comes first, so none is counted twice once it arrives.
    // Also 22 from an HQ export of 25 Nov: a supervisor on app v5 (26 Oct to 16 Nov), which had no deliver unit, so Connect never received them (child names and notes left out).
    var HISTORIC_OBSERVATIONS = []; // Synthetic copy: CBI's exported observations are not carried over.
    var obsRows = React.useMemo(function () {
        var live = (livePipelines && livePipelines.observations && livePipelines.observations.rows) || [];
        return live.concat(HISTORIC_OBSERVATIONS);
    }, [livePipelines]);
    var observations = React.useMemo(function () {
        // Only FLWs on the community roster: someone who has left the programme stays on the opportunity in
        // Connect, and would otherwise show as an FLW never observed.
        return buildObservations(obsRows, liveWorkers.filter(function (w) {
            return !!COMMUNITY_BY_NAME[w.name];
        }).map(function (w) {
            return { username: w.username, name: w.name || w.username, community: COMMUNITY_BY_NAME[w.name] || null };
        }), todayStr);
    }, [obsRows, liveWorkers, todayStr]);
    // FLWs working this month (at least one visit since the 1st): the denominator of IND-12.
    var activeThisMonth = React.useMemo(function () {
        var m = {};
        var start = todayStr.slice(0, 8) + '01';
        mapRows.forEach(function (r) { if (String(r.visit_date || '').slice(0, 10) >= start) m[r.username] = true; });
        return m;
    }, [mapRows, todayStr]);

    var stockWanted = activeTab === 'stock' || activeTab === 'dashboard' || activeTab === 'supervision';
    var [showProgStock, setShowProgStock] = React.useState(false);
    React.useEffect(function () {
        if (!stockWanted || stockData.status !== 'idle') return;
        var eager = livePipelines && livePipelines.ledger && livePipelines.ledger.rows;
        if (eager && eager.length) { setStockData({ status: 'ok', rows: eager, message: '' }); return; }
        if (!actions || !actions.queryPipelineRows) { setStockData({ status: 'error', rows: [], message: 'This page cannot load stock data.' }); return; }
        setStockData({ status: 'loading', rows: [], message: '' });
        (async function () {
            try {
                var all = [];
                for (var offset = 0; offset < 100000; offset += 500) {
                    var res = await actions.queryPipelineRows('ledger', { limit: 500, offset: offset, order_by: ['visit_date'], opportunity_id: 10243 });
                    var got = (res && res.rows) || [];
                    all = all.concat(got);
                    if (!got.length || all.length >= ((res && res.total) || 0)) break;
                }
                setStockData({ status: 'ok', rows: all, message: '' });
            } catch (err) {
                setStockData({ status: 'error', rows: [], message: String((err && err.message) || err || '') });
            }
        })();
    }, [stockWanted, stockData.status]);

    function stockPane(audience) {
        if (activeTab !== 'stock') return null;
        return (
            <div className="space-y-3">
                <div className="bg-white rounded-xl border border-gray-200 p-3 flex gap-2 flex-wrap">
                    {STOCK_SUBS.map(function (x) {
                        var on = stockSub === x[0];
                        // The weekly plan is what managers use most, so it stands out even when not selected.
                        var main = x[0] === 'weekly';
                        var cls = on ? (main ? "bg-green-600 text-white border-green-600" : "bg-indigo-600 text-white border-indigo-600")
                            : (main ? "bg-green-50 text-green-800 border-green-400 font-semibold" : "bg-white text-gray-600 border-gray-300");
                        return (
                            <button key={x[0]} onClick={function () { setStockSub(x[0]); }}
                                className={"px-3 py-1.5 text-sm font-medium rounded-full border " + cls}>{x[1]}</button>
                        );
                    })}
                </div>
                {stockView(stockSub, audience)}
            </div>
        );
    }
    // One stock view: 'weekly', 'notes' and 'flw' follow the supervisor filter; 'headline' and 'programme'
    // always cover the whole programme.
    function stockView(tab, audience) {
        if (stockData.status === 'error') {
            return (
                <div className="bg-yellow-50 border border-yellow-200 rounded-lg px-4 py-3 text-sm text-yellow-800">
                    Stock data could not be loaded{stockData.message ? ' (' + stockData.message.slice(0, 160) + ')' : ''}.
                    <button className="ml-2 underline" onClick={function () { setStockData({ status: 'idle', rows: [], message: '' }); }}>Try again</button>
                </div>
            );
        }
        if (stockData.status !== 'ok') {
            return <div className="bg-white rounded-xl border border-gray-200 p-6 text-sm text-gray-600">Loading RUTF stock data…</div>;
        }
        // A supervisor filter hands the FLW stock tabs only that supervisor's FLWs; the programme
        // stock tab always covers the whole programme.
        var stockRows = stockData.rows;
        var whole = tab === 'programme' || tab === 'headline';
        var stockCommunity = whole ? 'all' : community;
        if (filterDef && filterDef.names) {
            stockCommunity = 'all';
            if (!whole) {
                var mine = {};
                allWorkers.forEach(function (w) { if (inFilter(filterDef, w.name)) mine[w.username] = true; });
                stockRows = stockRows.filter(function (r) { return mine[r.username]; });
            }
        }
        return (
            <StockPanel
                embedded={true}
                audience={audience}
                tab={tab}
                community={stockCommunity}
                workers={allWorkers}
                pipelines={{ ledger: { rows: stockRows } }}
                actions={{}}
            />
        );
    }

    // Selection state for the Case Progress tab (ported from workflow 21549's
    // "AN_test" companion, which validated this drill-down against the same
    // performance_data/map_points pipelines this workflow already reads).
    var [selectedFlw, setSelectedFlw] = React.useState('');
    var [selectedChildId, setSelectedChildId] = React.useState(null);

    function toggleFlw(username) {
        setSelectedFlw(selectedFlw === username ? '' : username);
        setSelectedChildId(null);
    }

    function toggleChild(entityId) {
        setSelectedChildId(selectedChildId === entityId ? null : entityId);
    }

    var OPP_NAMES = {
        10243: "[Synthetic] RUTF - NG - CBI - P1 - Sept 26",
    };
    function oppLabel(id) {
        return OPP_NAMES[id] || ("Opp " + id);
    }

    var [oppFilter, setOppFilter] = React.useState('all');
    var [search, setSearch] = React.useState('');
    var [sortBy, setSortBy] = React.useState('name');

    // Every FLW on the roster gets a row, even with zero approved activity --
    // a missing pipeline row is a data-quality signal, not an absent FLW.
    var byUsername = React.useMemo(function () {
        var m = {};
        rows.forEach(function (r) { m[r.username] = r; });
        return m;
    }, [rows]);

    // SAM screenings per FLW, by the same rule as the headline figure.
    var samByUser = React.useMemo(function () {
        var m = {};
        submissions.forEach(function (s) {
            if (s.form === 'Screening' && isSamScreening(s.row)) m[s.username] = (m[s.username] || 0) + 1;
        });
        return m;
    }, [submissions]);

    var merged = React.useMemo(function () {
        return (liveWorkers || []).map(function (w) {
            var r = byUsername[w.username] || {};
            var sc = statusCounts.byFlw[w.username] || emptyCounts();
            var screened = r.count_children_screened || 0;
            var samIdentified = samByUser[w.username] || 0;
            return {
                username: w.username,
                name: w.name || w.username,
                community: COMMUNITY_BY_NAME[w.name] || null,
                opportunity_id: w.opportunity_id,
                approved_visits: r.approved_visits || 0,
                total_visits: r.total_visits || 0,
                last_visit_date: r.last_visit_date || null,
                count_children_screened: screened,
                sum_visits_done: r.sum_visits_done || 0,
                // Visit 1 happens inside the enrolling Screening, so treatment visits are
                // the children enrolled plus every follow-up Visit Form.
                visits_done_total: (r.sum_visits_done || 0) + (r.count_visit1_completed || 0),
                sam_identified: samIdentified,
                pct_sam_of_screened: screened > 0 ? (samIdentified / screened) * 100 : null,
                enrolled: sc.enrolled,
                in_treatment: sc.active,
                referred_pending: sc.referred_pending,
                recovered: sc.recovered,
                died: sc.deceased,
                non_response: sc.non_response,
                defaulted: sc.default,
                lost: sc.lost_for_follow_up,
                overdue: sc.overdue,
                atRisk: sc.atRisk,
                sum_rutf_sachets_dispensed: r.sum_rutf_sachets_dispensed || 0,
                count_muac_measured: r.count_muac_measured || 0,
                count_muac_photo_captured: r.count_muac_photo_captured || 0,
                pct_muac_with_photo: r.count_muac_measured > 0 ? (r.count_muac_photo_captured / r.count_muac_measured) * 100 : null,
            };
        });
    }, [liveWorkers, byUsername, statusCounts, samByUser]);

    var oppIds = React.useMemo(function () {
        var seen = {};
        merged.forEach(function (f) { if (f.opportunity_id != null) seen[f.opportunity_id] = true; });
        return Object.keys(seen).map(Number).sort();
    }, [merged]);

    var totals = React.useMemo(function () {
        var t = {
            count_children_screened: 0, sum_visits_done: 0, visits_done_total: 0, sam_identified: 0,
            count_referred_ever: 0, zero_visit_flws: 0,
            sum_rutf_sachets_dispensed: 0, count_muac_measured: 0, count_muac_photo_captured: 0,
        };
        merged.forEach(function (f) {
            t.count_children_screened += f.count_children_screened;
            t.sum_visits_done += f.sum_visits_done;
            t.visits_done_total += f.visits_done_total;
            t.sam_identified += f.sam_identified;
            t.sum_rutf_sachets_dispensed += f.sum_rutf_sachets_dispensed;
            t.count_muac_measured += f.count_muac_measured;
            t.count_muac_photo_captured += f.count_muac_photo_captured;
            if (f.approved_visits === 0) t.zero_visit_flws += 1;
        });
        rows.forEach(function (r) { t.count_referred_ever += r.count_referred || 0; });
        t.pct_sam_of_screened = t.count_children_screened > 0
            ? (t.sam_identified / t.count_children_screened) * 100 : null;
        t.pct_muac_with_photo = t.count_muac_measured > 0
            ? (t.count_muac_photo_captured / t.count_muac_measured) * 100 : null;
        return t;
    }, [merged, rows]);

    // Admission MUAC bands per the M&E framework, converted from its mm
    // notation to the app's cm values (<100mm / 100-<115mm -> <10.0cm / 10.0-<11.5cm).
    function admissionBand(muac) {
        if (muac == null) return null;
        if (muac < 10.0) return 'severe';
        if (muac < 11.5) return 'moderate';
        return null; // not SAM-range at admission
    }

    // Outcome rates over enrolled children who have finished treatment.
    var outcomeRates = React.useMemo(function () {
        var b = statusCounts.tot;
        var byBand = {
            severe: { recovered: 0, deceased: 0, non_response: 0, default: 0, lost_for_follow_up: 0, reached: 0 },
            moderate: { recovered: 0, deceased: 0, non_response: 0, default: 0, lost_for_follow_up: 0, reached: 0 },
        };
        var CLOSED = { recovered: 1, deceased: 1, non_response: 1, default: 1, lost_for_follow_up: 1 };
        Object.keys(childStatus).forEach(function (e) {
            var cat = childStatus[e].status;
            var band = admissionBand(enrolledByEntity[e].admissionMuac);
            if (band && CLOSED[cat]) {
                byBand[band][cat] += 1;
                byBand[band].reached += 1;
            }
        });
        var reached = b.recovered + b.deceased + b.non_response + b.default + b.lost_for_follow_up;
        function rate(n) { return reached > 0 ? (n / reached) * 100 : null; }
        return {
            buckets: b,
            reached: reached,
            recovery_rate: rate(b.recovered),
            mortality_rate: rate(b.deceased),
            default_rate: rate(b.default),
            non_response_rate: rate(b.non_response),
            lost_rate: rate(b.lost_for_follow_up),
            byBand: byBand,
        };
    }, [statusCounts, childStatus, enrolledByEntity]);

    var displayed = React.useMemo(function () {
        var list = merged;
        if (oppFilter !== 'all') {
            list = list.filter(function (f) { return String(f.opportunity_id) === oppFilter; });
        }
        if (search.trim()) {
            var q = search.trim().toLowerCase();
            list = list.filter(function (f) {
                return f.name.toLowerCase().indexOf(q) >= 0 || f.username.toLowerCase().indexOf(q) >= 0;
            });
        }
        return [].concat(list).sort(function (a, b) {
            if (sortBy === 'visits') return b.visits_done_total - a.visits_done_total;
            if (sortBy === 'sam') return b.enrolled - a.enrolled;
            if (sortBy === 'overdue') return b.overdue - a.overdue;
            if (sortBy === 'screened') return b.count_children_screened - a.count_children_screened;
            return a.name.localeCompare(b.name);
        });
    }, [merged, oppFilter, search, sortBy]);

    function fmtPct(v) { return v == null ? '—' : v.toFixed(0) + '%'; }

    // Indicator definitions -- click a KPI label or table column header to see
    // these. Same info already authored into the pipeline schema's field
    // descriptions; "calc" is a plain-language read of the actual aggregation
    // (no SQL panel here -- unlike KMC's semantic-registry indicators, these
    // are plain pipeline fields with nothing to introspect).
    var DEF = {
        screened: { label: "Children screened", text: "Children whose MUAC was checked at a Screening visit. A child screened more than once after enrolment is counted once.", calc: "Approved Screening visits" },
        samIdentified: { label: "SAM identified", text: "Children the app found to have SAM at Screening (MUAC 9–11.5 cm, or bilateral oedema grade 1 or 2, and weight at least 4 kg). Some of them are referred instead of enrolled, for example when they also have a danger sign.", calc: "Screenings where the app recorded SAM, or MUAC was under 11.5 cm, or oedema grade 1 or 2 was found. A child referred before MUAC was measured cannot be counted." },
        pctSam: { label: "% of screened with SAM", text: "Out of every 100 children screened, how many had SAM. Shows how well screening is finding cases.", calc: "SAM identified ÷ children screened × 100" },
        enrolled: { label: "Enrolled to date", text: "Children enrolled in home-based RUTF treatment since the programme started, counted once each. Includes children who have since finished treatment. In treatment now + referred + every exit always adds up to this number.", calc: "Children whose Screening decision was 'enrolled'" },
        inTreatment: { label: "In treatment now", text: "Enrolled children still receiving RUTF at home: not yet recovered, died, defaulted, lost to follow-up or non-responding, and not currently referred to a facility. A child enrolled this week with no follow-up visit yet counts here, and so does a child with no visit for weeks whose case was never closed: the tile says how many have not been seen in 4 weeks or more.", calc: "Enrolled children whose latest visit shows no exit and no referral" },
        samTarget: { label: "Enrolment progress", text: "Children enrolled to date against the M&E framework's dated ramp to the CIFF targets: about " + ENROL_TARGET + " children by 28 Feb 2027 (phases 1 and 2), rising to " + PHASE3_TARGET.toLocaleString() + " by 31 Aug 2027 (phase 3). On track means at or ahead of the ramp for today; more than 15% behind it is red.", calc: "Enrolled to date compared with the ramp for today (IND-06)" },
        visits: { label: "Treatment visits", text: "Every treatment visit: visit 1 (given at the enrolling Screening) plus every follow-up visit.", calc: "Children enrolled + follow-up visits" },
        recovered: { label: "Recovered", text: "Children whose latest visit shows they recovered: two visits in a row with MUAC of 12.5 cm or more, no oedema, a passed appetite test and rising weight (Protocol 7.1).", calc: "Enrolled children whose latest outcome is recovered" },
        died: { label: "Died", text: "Children reported to have died during treatment.", calc: "Enrolled children whose latest outcome is died" },
        nonResponse: { label: "Non-response", text: "Children who reached visit 12 (16 weeks) without meeting the recovery criteria.", calc: "Enrolled children whose latest outcome is non-response" },
        defaulted: { label: "Defaulted", text: "Children who missed 3 visits in a row, or whose family moved away or could not be found (Protocol 7.2).", calc: "Enrolled children with a default reason at their latest visit" },
        referred: { label: "Referred, not yet back", text: "Children whose latest visit referred them to a health facility and who have not had a visit since.", calc: "Enrolled children whose latest outcome is referred" },
        referredEver: { label: "Referred during treatment", text: "Children referred to a health facility at any follow-up visit, including those who have since come back into home treatment.", calc: "Enrolled children with any visit that referred them" },
        referredAtScreening: { label: "Referred at Screening", text: "Children referred to a facility at Screening instead of being enrolled: either because of a danger sign or other medical finding, or because a routine community health check found diarrhoea, fever or skin problems.", calc: "Screenings that ended in a referral" },
        referredAtCheckin: { label: "Referred at 3-month check-in", text: "Recovered children referred at their 3-month check-in. This can be a sign of relapse.", calc: "3-month check-ins that ended in a referral" },
        lostToFollowup: { label: "Lost to follow-up", text: "Children the FLW recorded as lost to follow-up.", calc: "Enrolled children whose latest outcome is lost to follow-up" },
        atRisk: { label: "Visit 7+ days overdue", text: "Children still in treatment with no visit recorded " + AT_RISK_DAYS + " or more days after the date the FLW set. Supervisors ask the FLW whether they tried and could not find the child (three failed attempts means the child defaults) or have not been yet. Failed attempts are not sent to Connect, so the page cannot tell the two apart.", calc: "Next visit date at least " + AT_RISK_DAYS + " days before today, no visit since" },
        overdue: { label: "Overdue for a visit", text: "Children still in treatment whose scheduled visit was " + OVERDUE_DAYS + " or more days ago, with no visit since.", calc: "Next visit date at least " + OVERDUE_DAYS + " days before today" },
        sachets: { label: "RUTF sachets given", text: "Sachets given to households: the first ration at enrolment plus every follow-up ration. Approved visits only.", calc: "Sum of sachets given, one value per visit" },
        pctMuacPhoto: { label: "% MUAC readings with a photo", text: "Share of MUAC readings where the FLW took a photo of the tape. Used to check readings.", calc: "MUAC readings with a photo ÷ all MUAC readings × 100" },
        recoveryRate: { label: "Recovery rate", text: "Of the children who have finished treatment, the share who recovered. Children still in treatment or referred are not counted yet. The M&E framework (IND-01) colours it green at " + BANDS.recovery.green + "% or more (the Sphere minimum) and red below " + BANDS.recovery.red + "%. With few children finished, this rate moves a lot from week to week.", calc: "Recovered ÷ children who finished treatment × 100" },
        mortalityRate: { label: "Death rate", text: "Of the children who have finished treatment, the share who died. The M&E framework (IND-03) colours it green below " + BANDS.death.green + "% and red above " + BANDS.death.red + "%.", calc: "Died ÷ children who finished treatment × 100" },
        defaultRate: { label: "Default rate", text: "Of the children who have finished treatment, the share who defaulted. The M&E framework (IND-04) colours it green below " + BANDS.default.green + "% and red above " + BANDS.default.red + "%.", calc: "Defaulted ÷ children who finished treatment × 100" },
        nonResponseRateSuite: { label: "Non-response rate", text: "Of the children who have finished treatment, the share who reached 16 weeks without recovering.", calc: "Non-response ÷ children who finished treatment × 100" },
        trendCum: { label: "Enrolment over time", text: "Children enrolled, counted once each on the day of their enrolling Screening. Same figure as 'Enrolled to date'.", calc: "Children enrolled, by Screening date" },
        ind28: { label: "Oedema at admission (IND-28)", text: "Share of enrolled children who had bilateral pitting oedema (grade 1 or 2) when enrolled. Children with no grade recorded are shown separately.", calc: "Enrolled with oedema grade 1 or 2 ÷ all enrolled × 100" },
        ind29: { label: "Danger signs (IND-29)", text: "Share of visits where the FLW recorded at least one danger sign (unable to drink, vomiting everything, convulsions, very sleepy). Follow-up visits and screenings are shown separately.", calc: "Visits with a danger sign ÷ visits where the question was answered × 100" },
        ind25: { label: "Average weekly MUAC gain (IND-25)", text: "For each enrolled child with at least two MUAC readings on different days: change from the first to the latest reading, in mm per week. The figure is the average across those children.", calc: "Average of (latest MUAC − first MUAC) in mm ÷ weeks between" },
        ind26: { label: "Average weight gain (IND-26)", text: "For each enrolled child with at least two weights on different days: grams gained per kg of first weight, per day. The figure is the average across those children.", calc: "Average of grams gained ÷ first weight in kg ÷ days between" },
        ind27: { label: "Median days to recovery (IND-27)", text: "Typical number of days from enrolment to the visit where the child was recorded as recovered.", calc: "Median of days from enrolment to recovery" },
        ind22: { label: "Recovered with 3-month check-in (IND-22)", text: "Share of recovered children who have had their 3-month check-in visit.", calc: "Recovered children with a check-in ÷ recovered children × 100" },
        ind43: { label: "Average children in treatment per FLW (IND-43)", text: "Children in treatment now, credited to the FLW who enrolled them, averaged across FLWs who have submitted any visit.", calc: "Children in treatment now ÷ active FLWs" },
        ind44: { label: "Visits per FLW working day (IND-44)", text: "Screenings and follow-up visits divided by the number of days each FLW submitted anything.", calc: "Visits ÷ days worked" },
        ind15: { label: "Enrolments per 100 screenings (IND-15)", text: "Children enrolled for every 100 Screenings marked as a community health check (CHC). Almost every Screening is marked as a CHC, so in practice this is enrolments per 100 Screenings. The planning assumption is about 4 per 100 (1 in 23.5).", calc: "Children enrolled ÷ Screenings marked as a CHC × 100" },
        ind51: { label: "SAM children enrolled (IND-51)", text: "Of the children found to have SAM at Screening, the share who were enrolled. The rest were referred. A child referred before a MUAC was taken cannot be counted as SAM, so this share can read a little high.", calc: "Children enrolled ÷ SAM identified × 100" },
        ind07: { label: "Visits 6–8 days apart (IND-07)", text: "Share of gaps between a child's consecutive visits that were 6 to 8 days long, as the protocol asks.", calc: "Gaps of 6–8 days ÷ all gaps × 100" },
        ind17: { label: "Average visits per finished case (IND-17)", text: "Average number of treatment visits for children who have finished treatment, counting the enrolling Screening as visit 1.", calc: "Average of (1 + follow-up visits) for finished children" },
        ind24: { label: "Relapses re-enrolled (IND-24)", text: "Of recovered children found to be relapsing at their 3-month check-in, the share re-enrolled in treatment.", calc: "Re-enrolled ÷ (re-enrolled + referred at check-in) × 100" },
        ind45: { label: "FLW travel per working day (IND-45)", text: "For each FLW working day with at least two GPS points, the straight-line distance between consecutive visits, averaged across days. Real walking routes are longer, so this is a minimum. Jumps over 50 km are treated as GPS errors.", calc: "Average over FLW-days of straight-line km between visits" },
        reachedOutcome: { label: "Children who finished treatment", text: "Enrolled children whose latest visit shows they recovered, died, defaulted, were lost to follow-up or did not respond. This is the base for every rate in this box.", calc: "Recovered + died + defaulted + lost + non-response" },
    };

    // Map tab: Screening-visit locations, coloured by whether that screening
    // confirmed SAM. Both signals (GPS + rutf_enrollment) live on the same
    // Screening submission, so no join to Visit Form data is needed.
    var screeningPoints = React.useMemo(function () {
        return submissions.filter(function (s) {
            return s.form === 'Screening' && s.row.lat != null && s.row.lon != null;
        }).map(function (s) { return s.row; });
    }, [submissions]);

    // The map pipeline is visit-level and doesn't carry the FLW's display name --
    // only the dashboard's worker roster does. Join it in here for readable popups.
    var flwNameByUsername = React.useMemo(function () {
        var m = {};
        (liveWorkers || []).forEach(function (w) { m[w.username] = w.name || w.username; });
        return m;
    }, [liveWorkers]);

    var mapRef = React.useRef(null);
    var mapInstanceRef = React.useRef(null);
    var [mapLoaded, setMapLoaded] = React.useState(false);
    var MAP_LAYER_ID = 'screening-points';

    // Mapbox GL via the shared ConnectMap helper -- not raw Leaflet/OSM tiles,
    // which OpenStreetMap's tile server blocks for apps that don't follow its
    // usage policy. ConnectMap.pins() colours by a boolean property.
    React.useEffect(function () {
        if (!mapRef.current || !window.ConnectMap || mapInstanceRef.current) return;
        var map = window.ConnectMap.createMap(mapRef.current, {
            center: [8.6753, 9.082], zoom: 6, style: 'mapbox://styles/mapbox/light-v11',
        });
        mapInstanceRef.current = map;
        map.on('load', function () {
            window.ConnectMap.pins(map, MAP_LAYER_ID, { type: 'FeatureCollection', features: [] }, {
                prop: 'sam_confirmed', confirmedColor: '#16a34a', absentColor: '#6366f1',
                radius: 6, strokeWidth: 1,
            });
            map.on('mouseenter', MAP_LAYER_ID, function () { map.getCanvas().style.cursor = 'pointer'; });
            map.on('mouseleave', MAP_LAYER_ID, function () { map.getCanvas().style.cursor = ''; });
            map.on('click', MAP_LAYER_ID, function (e) {
                var f = e.features[0];
                var p = f.properties;
                new window.mapboxgl.Popup()
                    .setLngLat(f.geometry.coordinates)
                    .setHTML(
                        '<div style="font-size:12px">' +
                        '<b>' + (p.entity_id || '(child name not recorded)') + '</b><br/>' +
                        'FLW: ' + (p.flw_name || '—') + '<br/>' +
                        'SAM confirmed: ' + (p.sam_confirmed ? 'Yes' : 'No') + '<br/>' +
                        'Screened: ' + (p.visit_date || '—') +
                        '</div>'
                    )
                    .addTo(map);
            });
            setMapLoaded(true);
        });
    }, []);

    React.useEffect(function () {
        if (!mapLoaded || !mapInstanceRef.current || !window.ConnectMap) return;
        var fc = {
            type: 'FeatureCollection',
            features: screeningPoints.map(function (p) {
                return {
                    type: 'Feature',
                    geometry: { type: 'Point', coordinates: [p.lon, p.lat] },
                    properties: {
                        sam_confirmed: p.sam_confirmed === 'yes',
                        entity_id: p.entity_id || null,
                        username: p.username || null,
                        flw_name: p.username ? (flwNameByUsername[p.username] || p.username) : null,
                        opportunity_id: p.opportunity_id,
                        visit_date: p.visit_date ? String(p.visit_date).slice(0, 10) : null,
                    },
                };
            }),
        };
        window.ConnectMap.setSource(mapInstanceRef.current, MAP_LAYER_ID, fc);
        if (fc.features.length > 0) {
            window.ConnectMap.fit(mapInstanceRef.current, fc, 40);
        }
    }, [mapLoaded, screeningPoints, flwNameByUsername]);

    React.useEffect(function () {
        if (activeTab === 'map' && mapInstanceRef.current) {
            setTimeout(function () { mapInstanceRef.current.resize(); }, 50);
        }
    }, [activeTab]);

    // ---- Insights tab derived data ----
    function muacBand(cm) {
        if (cm == null) return null;
        if (cm < 11.5) return 'red';
        if (cm < 12.5) return 'yellow';
        return 'green';
    }
    var BAND_COLORS = { red: '#dc2626', yellow: '#ca8a04', green: '#16a34a' };

    var allScreeningRows = React.useMemo(function () {
        return mapRows.filter(function (r) { return r.form_name && r.form_name.trim() === 'Screening'; });
    }, [mapRows]);

    var dailyCounts = React.useMemo(function () {
        var screenMap = {}, visitMap = {};
        submissions.forEach(function (s) {
            if (s.form === 'Screening') screenMap[s.day] = (screenMap[s.day] || 0) + 1;
            else visitMap[s.day] = (visitMap[s.day] || 0) + 1;
        });
        var days = Object.keys(Object.assign({}, screenMap, visitMap)).sort();
        return {
            labels: days,
            screenings: days.map(function (d) { return screenMap[d] || 0; }),
            visits: days.map(function (d) { return visitMap[d] || 0; }),
        };
    }, [submissions]);

    var muacBands = React.useMemo(function () {
        // Dedupe by (entity_id || form_instance_id) before counting -- an enrolled
        // child's single physical Screening submission produces TWO rows here (one
        // for the child case, one for the new "visits" sub-case Connect's visit cache
        // touches), while a screened-out/referred child (no case) produces exactly
        // one. Counting raw rows silently double-counts every enrolled (Red, <11.5cm)
        // child relative to Yellow/Green -- verified on this program's live data:
        // 1,256 raw Screening rows vs 1,103 distinct children, a gap of 153 that
        // tracks the enrolled population almost exactly, landing entirely in Red.
        var b = { red: 0, yellow: 0, green: 0 };
        var seen = {};
        allScreeningRows.forEach(function (r) {
            var key = r.entity_id || r.form_instance_id;
            if (key) {
                if (seen[key]) return;
                seen[key] = true;
            }
            var band = muacBand(r.muac_cm);
            if (band) b[band] += 1;
        });
        return b;
    }, [allScreeningRows]);

    var visitedEntityIds = React.useMemo(function () {
        var s = {};
        mapRows.forEach(function (r) {
            if (r.form_name && r.form_name.trim() === 'Visit Form' && r.entity_id) s[r.entity_id] = true;
        });
        return s;
    }, [mapRows]);

    // Visit 1 happens AT Screening -- a "visits" sub-case (visit_number=1) is
    // created directly from the Screening submission, with its own MUAC/weight/
    // RUTF-dispensed fields. There is no separate "Visit Form" for it. So a
    // SAM-confirmed child is never "awaiting their first visit" -- they already
    // had it. What's actually trackable is whether they're overdue for visit 2:
    // past the FLW-committed next_visit_date with no Visit Form submission yet.
    // (Flagged by Sophie/Abdoul in Slack 2026-09-22: the old "no Visit Form yet"
    // definition made every freshly-enrolled child look like a missed visit 1.)

    // ---- Visit Progress + Case Progress tabs (ported from workflow 21549's
    // "AN_test" companion; same performance_data/map_points pipelines, no schema
    // changes needed) ----

    // Visit-cadence funnel totals -- summed directly from the raw performance_data
    // rows, independent of `merged`/`totals` (which drive the FLW table above and
    // aren't touched here). Visit 1 is the enrollment/first-dose block inside the
    // Screening form; visits 2-12 come from the follow-up Visit Form's own
    // sequence field (form.var.visit_count).
    var visitCadenceTotals = React.useMemo(function () {
        var t = {
            count_visit1_completed: 0,
            count_followup_visit_2: 0, count_followup_visit_3: 0, count_followup_visit_4: 0,
            count_followup_visit_5: 0, count_followup_visit_6: 0, count_followup_visit_7: 0,
            count_followup_visit_8: 0, count_followup_visit_9: 0, count_followup_visit_10: 0,
            count_followup_visit_11: 0, count_followup_visit_12: 0,
        };
        rows.forEach(function (r) {
            Object.keys(t).forEach(function (k) { t[k] += r[k] || 0; });
        });
        return t;
    }, [rows]);

    // Children reaching each visit: each enrolled child's own visits recorded in Connect (the enrolling
    // Screening is visit 1, each Visit Form on another day adds one), so a child who reached visit 5 also
    // counts at visits 1 to 4 and the bars can only fall. The app's own visit counter is not used: it skips
    // numbers when a visit is not in Connect, and some children have Visit Forms but no approved enrolment.
    var visitCadence = React.useMemo(function () {
        var days = {};
        Object.keys(enrolledByEntity).forEach(function (e) { days[e] = {}; days[e][enrolledByEntity[e].day] = true; });
        submissions.forEach(function (s) {
            if (s.form !== 'Visit Form' || !s.entity || !days[s.entity]) return;
            if (s.day > enrolledByEntity[s.entity].day) days[s.entity][s.day] = true;
        });
        var counts = [];
        for (var k = 0; k < 12; k++) counts.push(0);
        Object.keys(days).forEach(function (e) {
            var n = Math.min(12, Object.keys(days[e]).length);
            for (var i = 0; i < n; i++) counts[i] += 1;
        });
        var visit1Count = counts[0] || 0;
        return counts.map(function (c, i) {
            var prev = i === 0 ? null : counts[i - 1];
            return {
                visitNumber: i + 1,
                count: c,
                retentionFromPrior: (i > 0 && prev > 0) ? c / prev : null,
                barPct: visit1Count > 0 ? Math.min(100, (c / visit1Count) * 100) : 0,
            };
        });
    }, [submissions, enrolledByEntity]);

    // Referral totals -- summed directly from the raw performance_data rows,
    // same pattern as visitCadenceTotals. Screening referral has TWO disjoint
    // reasons in this app (fixed 2026-09-28 on the shared pipeline): a danger
    // sign/anthropometric/comorbid finding, or a separate CHC-visit referral
    // (diarrhea/fever/skin-lesion signs found at a routine community health
    // check). count_referred_at_screening is the app's own union field
    // (screening_outcome.refer_on_screening) -- read it directly rather than
    // summing the two reason counts by hand, so a third reason added later is
    // picked up automatically. totals.count_referred (already computed above,
    // used by the "Referred" KPI/table column) is the during-treatment stage.
    var referralTotals = React.useMemo(function () {
        var t = {
            count_referred_at_screening: 0, count_needs_referral_screening: 0,
            count_chc_referral_screening: 0, count_relapse_postvisit_refer: 0,
            count_checkin_3mo: 0,
        };
        rows.forEach(function (r) {
            Object.keys(t).forEach(function (k) { t[k] += r[k] || 0; });
        });
        return t;
    }, [rows]);

    // Distinct children who reached at least one follow-up Visit Form -- the
    // denominator for "referred during treatment", independent of `merged`/
    // `totals` (which track visit COUNTS, not distinct children in treatment).
    var distinctChildrenInTreatment = React.useMemo(function () {
        var seen = {};
        mapRows.forEach(function (r) {
            if (r.form_name && r.form_name.trim() === 'Visit Form' && r.entity_id) seen[r.entity_id] = true;
        });
        return Object.keys(seen).length;
    }, [mapRows]);

    // The child's case identifier appears to follow a name+age-in-months+gender
    // convention (e.g. "Fatima18female" -> 18 months) -- consistent with the
    // app's own 6-59-month eligibility checks elsewhere. Returns null when the
    // pattern doesn't match, rather than guessing.
    function parseAgeMonths(id) {
        var m = /(\d+)\s*(male|female)\s*$/i.exec(id || '');
        if (!m) return null;
        var age = parseInt(m[1], 10);
        return isNaN(age) ? null : age;
    }

    var AGE_BANDS = [
        { label: '6-11mo', min: 6, max: 11 },
        { label: '12-23mo', min: 12, max: 23 },
        { label: '24-35mo', min: 24, max: 35 },
        { label: '36-47mo', min: 36, max: 47 },
        { label: '48-59mo', min: 48, max: 59 },
        { label: 'Other/Unknown', min: null, max: null },
    ];

    // Case progress: one row per enrolled child (entity_id set), built from the
    // SAME visit-level map_points rows the Map/Insights tabs already fetch -- no
    // extra network call. Only a lightweight roster (id, dates, latest reading)
    // is computed eagerly; the MUAC/weight chart itself is built only for
    // whichever ONE child is selected.
    var childrenRoster = React.useMemo(function () {
        var byChild = {};
        mapRows.forEach(function (r) {
            if (!r.entity_id) return;
            if (!byChild[r.entity_id]) byChild[r.entity_id] = [];
            byChild[r.entity_id].push(r);
        });
        return Object.keys(byChild).map(function (id) {
            var readings = byChild[id].slice().sort(function (a, b) {
                return String(a.visit_date) < String(b.visit_date) ? -1 : 1;
            });
            var withMuac = readings.filter(function (r) { return r.muac_cm != null; });
            var latest = withMuac.length ? withMuac[withMuac.length - 1] : null;
            var enrolledReading = readings.find(function (r) { return r.sam_confirmed === 'yes'; });
            // "Visits" = only REAL visits. A Screening row only counts as Visit 1
            // when initial_enrollment_decision='enrolled'. Then dedupe by
            // (form_name, date): a single Screening submission that enrolls a
            // child touches TWO cases at once (the child case AND a new "visits"
            // sub-case for visit_number=1), and Connect's visit cache emits one
            // row per case touched -- so one real enrollment event can show up as
            // 2 identical rows (same date, same decision).
            var seenKey = {};
            var realVisits = readings.filter(function (r) {
                if (r.form_name && r.form_name.trim() === 'Screening' && r.initial_enrollment_decision !== 'enrolled') {
                    return false;
                }
                var key = (r.form_name || '') + '|' + String(r.visit_date).slice(0, 10);
                if (seenKey[key]) return false;
                seenKey[key] = true;
                return true;
            });
            // Data-quality check: a GENUINE second Screening submission for this
            // child, as opposed to the two-case-touch artifact above -- those
            // paired rows share the SAME form_instance_id; a real re-screening
            // has a DIFFERENT one.
            var screeningInstanceIds = {};
            readings.forEach(function (r) {
                if (r.form_name && r.form_name.trim() === 'Screening' && r.form_instance_id) {
                    screeningInstanceIds[r.form_instance_id] = true;
                }
            });
            var screeningSubmissionCount = Object.keys(screeningInstanceIds).length;
            var withNextVisit = readings.filter(function (r) { return r.next_visit_date != null; });
            var latestNextVisit = withNextVisit.length ? withNextVisit[withNextVisit.length - 1] : null;
            var nextVisitDate = latestNextVisit ? latestNextVisit.next_visit_date : null;
            var nextVisitStr = nextVisitDate ? String(nextVisitDate).slice(0, 10) : null;
            return {
                entityId: id,
                // entity_id here IS the child's name (e.g. "Fatima18female" --
                // name+age-in-months+gender), not an anonymous case UUID.
                displayName: id,
                ageMonths: parseAgeMonths(id),
                // The FLW who enrolled this child -- the earliest reading's username.
                username: readings[0] ? readings[0].username : null,
                enrollmentDate: readings[0] ? readings[0].visit_date : null,
                visitCount: realVisits.length,
                latestMuac: latest ? latest.muac_cm : null,
                latestDate: latest ? latest.visit_date : null,
                nextVisitDate: nextVisitDate,
                // Overdue = the most recently scheduled next-visit date has already
                // passed. Only catches children with a KNOWN due date.
                overdue: !!(childStatus[id] && childStatus[id].overdue),
                enrolled: !!enrolledReading,
                screeningSubmissionCount: screeningSubmissionCount,
                reScreened: screeningSubmissionCount >= 2,
            };
        }).sort(function (a, b) { return String(b.enrollmentDate) > String(a.enrollmentDate) ? 1 : -1; });
    }, [mapRows, childStatus]);

    // Data-quality summary: children genuinely screened more than once, for a
    // banner + per-child badge.
    var dataQuality = React.useMemo(function () {
        var flagged = childrenRoster.filter(function (c) { return c.reScreened; });
        return { count: flagged.length, children: flagged };
    }, [childrenRoster]);

    // FLWs who have at least one enrolled child, for the expandable list -- each
    // carries its own overdue-visit count so missed visits are visible before
    // expanding, sorted most-overdue-first.
    var flwOptions = React.useMemo(function () {
        var counts = {};
        var overdueCounts = {};
        childrenRoster.forEach(function (c) {
            if (!c.username) return;
            counts[c.username] = (counts[c.username] || 0) + 1;
            if (c.overdue) overdueCounts[c.username] = (overdueCounts[c.username] || 0) + 1;
        });
        return Object.keys(counts).map(function (u) {
            var worker = (liveWorkers || []).find(function (w) { return w.username === u; });
            return {
                username: u,
                name: (worker && worker.name) || u,
                count: counts[u],
                overdueCount: overdueCounts[u] || 0,
            };
        }).sort(function (a, b) {
            if (b.overdueCount !== a.overdueCount) return b.overdueCount - a.overdueCount;
            return a.name.localeCompare(b.name);
        });
    }, [childrenRoster, liveWorkers]);

    // Program-wide missed-visit summary for the Case Progress banner.
    var missedVisits = React.useMemo(function () {
        var totalOverdue = 0;
        var flwsAffected = 0;
        flwOptions.forEach(function (f) {
            if (f.overdueCount > 0) {
                totalOverdue += f.overdueCount;
                flwsAffected += 1;
            }
        });
        return { totalOverdue: totalOverdue, flwsAffected: flwsAffected };
    }, [flwOptions]);

    // Children enrolled by the currently-expanded FLW.
    var flwChildren = React.useMemo(function () {
        if (!selectedFlw) return [];
        return childrenRoster.filter(function (c) { return c.username === selectedFlw; })
            .sort(function (a, b) { return a.displayName.localeCompare(b.displayName); });
    }, [childrenRoster, selectedFlw]);

    // Readings for the ONE selected child only, deduped and numbered in visit
    // order -- same (form_name, date) dedupe as the roster's visitCount.
    var selectedChildReadings = React.useMemo(function () {
        if (!selectedChildId) return [];
        var readings = mapRows
            .filter(function (r) { return r.entity_id === selectedChildId; })
            .sort(function (a, b) { return String(a.visit_date) < String(b.visit_date) ? -1 : 1; });
        var seenKey = {};
        var deduped = readings.filter(function (r) {
            if (r.form_name && r.form_name.trim() === 'Screening' && r.initial_enrollment_decision !== 'enrolled') {
                return false;
            }
            var key = (r.form_name || '') + '|' + String(r.visit_date).slice(0, 10);
            if (seenKey[key]) return false;
            seenKey[key] = true;
            return true;
        });
        return deduped.map(function (r, i) {
            var withNumber = {};
            for (var k in r) { withNumber[k] = r[k]; }
            withNumber.visitNumber = i + 1;
            return withNumber;
        });
    }, [mapRows, selectedChildId]);

    // Case Progress's own MUAC/Weight trend charts -- separate refs from the
    // Insights tab's MUAC-at-screening distribution chart above. Destroyed/
    // recreated on child selection change, never one per roster row.
    var caseMuacChartRef = React.useRef(null);
    var caseMuacChartInstance = React.useRef(null);
    var caseWeightChartRef = React.useRef(null);
    var caseWeightChartInstance = React.useRef(null);

    React.useEffect(function () {
        if (activeTab !== 'ops' || !selectedChildId || !window.Chart) return;

        var muacPoints = selectedChildReadings.filter(function (r) { return r.muac_cm != null; });
        var weightPoints = selectedChildReadings.filter(function (r) { return r.weight_kg != null; });

        if (caseMuacChartRef.current) {
            if (caseMuacChartInstance.current) caseMuacChartInstance.current.destroy();
            caseMuacChartInstance.current = new window.Chart(caseMuacChartRef.current, {
                type: 'line',
                data: {
                    labels: muacPoints.map(function (r) { return String(r.visit_date).slice(0, 10); }),
                    datasets: [{
                        label: 'MUAC (cm)', data: muacPoints.map(function (r) { return r.muac_cm; }),
                        borderColor: '#dc2626', backgroundColor: '#dc2626', tension: 0.2,
                    }],
                },
                options: {
                    responsive: true, maintainAspectRatio: false,
                    scales: { y: { suggestedMin: 8, suggestedMax: 18 } },
                },
            });
        }

        if (caseWeightChartRef.current) {
            if (caseWeightChartInstance.current) caseWeightChartInstance.current.destroy();
            caseWeightChartInstance.current = new window.Chart(caseWeightChartRef.current, {
                type: 'line',
                data: {
                    labels: weightPoints.map(function (r) { return String(r.visit_date).slice(0, 10); }),
                    datasets: [{
                        label: 'Weight (kg)', data: weightPoints.map(function (r) { return r.weight_kg; }),
                        borderColor: '#6366f1', backgroundColor: '#6366f1', tension: 0.2,
                    }],
                },
                options: { responsive: true, maintainAspectRatio: false },
            });
        }

        return function () {
            if (caseMuacChartInstance.current) caseMuacChartInstance.current.destroy();
            if (caseWeightChartInstance.current) caseWeightChartInstance.current.destroy();
        };
    }, [activeTab, selectedChildId, selectedChildReadings]);

    // Age distribution -- only buildable for children who have a CASE (roughly
    // the SAM-enrolled + referred subset). The broader screened population's age
    // is never captured anywhere in this app's current data (the Register/
    // demographics forms that would carry it are never submitted), so a true
    // "screened children" age chart can't be built from what's collected today
    // -- this is the honest substitute, split by enrolled vs. other case
    // outcomes so it's clear what it does and doesn't cover. Distinct from the
    // "Age Distribution of Screened Children" chart below, which reads the
    // registration form's own age field (currently empty in this program).
    var caseLinkedAgeDistribution = React.useMemo(function () {
        var bands = AGE_BANDS.map(function (b) { return { label: b.label, enrolled: 0, other: 0 }; });
        childrenRoster.forEach(function (c) {
            var idx = bands.length - 1;
            if (c.ageMonths != null) {
                for (var i = 0; i < AGE_BANDS.length - 1; i++) {
                    if (c.ageMonths >= AGE_BANDS[i].min && c.ageMonths <= AGE_BANDS[i].max) { idx = i; break; }
                }
            }
            if (c.enrolled) bands[idx].enrolled += 1; else bands[idx].other += 1;
        });
        return bands;
    }, [childrenRoster]);

    var caseLinkedAgeChartRef = React.useRef(null);
    var caseLinkedAgeChartInstance = React.useRef(null);
    React.useEffect(function () {
        if (activeTab !== 'clinical' || !window.Chart) return;
        if (!caseLinkedAgeChartRef.current) return;
        if (caseLinkedAgeChartInstance.current) caseLinkedAgeChartInstance.current.destroy();
        caseLinkedAgeChartInstance.current = new window.Chart(caseLinkedAgeChartRef.current, {
            type: 'bar',
            data: {
                labels: caseLinkedAgeDistribution.map(function (b) { return b.label; }),
                datasets: [
                    {
                        label: 'Children enrolled',
                        data: caseLinkedAgeDistribution.map(function (b) { return b.enrolled; }),
                        backgroundColor: '#22c55e',
                    },
                ],
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                scales: { x: { stacked: true }, y: { stacked: true, beginAtZero: true } },
                plugins: { legend: { position: 'top' } },
            },
        });
        return function () {
            if (caseLinkedAgeChartInstance.current) caseLinkedAgeChartInstance.current.destroy();
        };
    }, [activeTab, caseLinkedAgeDistribution]);

    var awaitingBands = React.useMemo(function () {
        // Overdue for ANY next visit, not just visit 2 (Sophie 2026-10-14: most
        // children are already past visit 2). Same definition as the Case
        // Progress tab: the child's latest scheduled next-visit date has passed.
        // Banded by the child's latest MUAC.
        var b = { red: 0, yellow: 0, green: 0, total: 0 };
        childrenRoster.forEach(function (c) {
            if (!c.enrolled || !c.overdue) return;
            var band = muacBand(c.latestMuac);
            if (!band) return;
            b[band] += 1;
            b.total += 1;
        });
        return b;
    }, [childrenRoster]);

    // Age lives only on the registration forms (Register a New Family / Register),
    // which have zero submissions in this program so far -- this renders an empty-state
    // card rather than a misleading all-zero chart until that data exists.
    var ageBands = React.useMemo(function () {
        var bands = { '<6mo': 0, '6-11mo': 0, '12-23mo': 0, '24-59mo': 0, '60mo+': 0 };
        var seen = {};
        mapRows.forEach(function (r) {
            if (r.childs_age_in_months == null || !r.entity_id || seen[r.entity_id]) return;
            seen[r.entity_id] = true;
            var m = r.childs_age_in_months;
            if (m < 6) bands['<6mo'] += 1;
            else if (m < 12) bands['6-11mo'] += 1;
            else if (m < 24) bands['12-23mo'] += 1;
            else if (m < 60) bands['24-59mo'] += 1;
            else bands['60mo+'] += 1;
        });
        return bands;
    }, [mapRows]);

    var hasAgeData = (ageBands['<6mo'] + ageBands['6-11mo'] + ageBands['12-23mo'] + ageBands['24-59mo'] + ageBands['60mo+']) > 0;

    var dailyChartRef = React.useRef(null);
    var dailyChartInstance = React.useRef(null);
    React.useEffect(function () {
        if (activeTab !== 'trends' || !dailyChartRef.current || !window.Chart) return;
        if (dailyChartInstance.current) dailyChartInstance.current.destroy();
        dailyChartInstance.current = new window.Chart(dailyChartRef.current, {
            type: 'bar',
            data: {
                labels: dailyCounts.labels,
                datasets: [
                    { label: 'Screenings', data: dailyCounts.screenings, backgroundColor: '#6366f1' },
                    { label: 'Visits', data: dailyCounts.visits, backgroundColor: '#16a34a' },
                ],
            },
            options: { responsive: true, maintainAspectRatio: false },
        });
        return function () { if (dailyChartInstance.current) dailyChartInstance.current.destroy(); };
    }, [activeTab, dailyCounts]);

    var muacChartRef = React.useRef(null);
    var muacChartInstance = React.useRef(null);
    React.useEffect(function () {
        if (activeTab !== 'clinical' || !muacChartRef.current || !window.Chart) return;
        if (muacChartInstance.current) muacChartInstance.current.destroy();
        muacChartInstance.current = new window.Chart(muacChartRef.current, {
            type: 'bar',
            data: {
                labels: ['Red (<11.5cm)', 'Yellow (11.5–12.5cm)', 'Green (≥12.5cm)'],
                datasets: [{ data: [muacBands.red, muacBands.yellow, muacBands.green], backgroundColor: [BAND_COLORS.red, BAND_COLORS.yellow, BAND_COLORS.green] }],
            },
            options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } } },
        });
        return function () { if (muacChartInstance.current) muacChartInstance.current.destroy(); };
    }, [activeTab, muacBands]);

    var awaitingChartRef = React.useRef(null);
    var awaitingChartInstance = React.useRef(null);
    React.useEffect(function () {
        if (activeTab !== 'trends' || !awaitingChartRef.current || !window.Chart) return;
        if (awaitingChartInstance.current) awaitingChartInstance.current.destroy();
        awaitingChartInstance.current = new window.Chart(awaitingChartRef.current, {
            type: 'bar',
            data: {
                labels: ['Red (<11.5cm)', 'Yellow (11.5–12.5cm)', 'Green (≥12.5cm)'],
                datasets: [{ data: [awaitingBands.red, awaitingBands.yellow, awaitingBands.green], backgroundColor: [BAND_COLORS.red, BAND_COLORS.yellow, BAND_COLORS.green] }],
            },
            options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } } },
        });
        return function () { if (awaitingChartInstance.current) awaitingChartInstance.current.destroy(); };
    }, [activeTab, awaitingBands]);

    var ageChartRef = React.useRef(null);
    var ageChartInstance = React.useRef(null);
    React.useEffect(function () {
        if (activeTab !== 'clinical' || !hasAgeData || !ageChartRef.current || !window.Chart) return;
        if (ageChartInstance.current) ageChartInstance.current.destroy();
        var labels = ['<6mo', '6-11mo', '12-23mo', '24-59mo', '60mo+'];
        ageChartInstance.current = new window.Chart(ageChartRef.current, {
            type: 'bar',
            data: {
                labels: labels,
                datasets: [{ data: labels.map(function (l) { return ageBands[l]; }), backgroundColor: '#6366f1' }],
            },
            options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } } },
        });
        return function () { if (ageChartInstance.current) ageChartInstance.current.destroy(); };
    }, [activeTab, hasAgeData, ageBands]);

    // SAM Enrollment Progress bar (ported from workflow 21549's "AN_test"
    // companion) -- pilot target 2,500 children enrolled in home-based RUTF
    // treatment, with the next 500-child milestone marked (raised from 200,
    // Sophie 2026-10-14; no due date).
    var enrolledTotal = statusCounts.tot.enrolled;
    var MILESTONE_TARGET = ENROL_TARGET;
    var samProgressPct = Math.min(100, (enrolledTotal / ENROL_TARGET) * 100);
    var milestone = { met: enrolledTotal >= ENROL_TARGET, gap: Math.max(0, ENROL_TARGET - enrolledTotal) };
    // The ramp's expected enrolment on any day, straight-line between month-ends.
    function rampOn(day) {
        for (var i = 0; i < RAMP.length; i++) {
            if (RAMP[i][0] >= day) {
                var prev = i ? RAMP[i - 1] : RAMP[i];
                var span = dayNum(RAMP[i][0]) - dayNum(prev[0]);
                var f = span > 0 ? (dayNum(day) - dayNum(prev[0])) / span : 1;
                return Math.round(prev[1] + (RAMP[i][1] - prev[1]) * Math.max(0, f));
            }
        }
        return RAMP[RAMP.length - 1][1];
    }
    var rampToday = rampOn(todayStr);
    var rampStatus = enrolledTotal >= rampToday ? ['On track', 'green'] : enrolledTotal < rampToday * 0.85 ? ['Behind', 'red'] : ['Slightly behind', 'amber'];

    // Framework data checks: implausible recoveries, cases that should have closed, the MUAC bug.
    var dataChecks = (function () {
        var visitsBy = {};
        submissions.forEach(function (x) { if (x.form === 'Visit Form' && x.entity) visitsBy[x.entity] = (visitsBy[x.entity] || 0) + 1; });
        var c = { fast: 0, recovered: 0, longOpen: 0, preFix: 0, enrolled: 0 };
        Object.keys(childStatus).forEach(function (e) {
            var k = childStatus[e];
            var n = 1 + (visitsBy[e] || 0);
            var enrolDay = enrolledByEntity[e].day;
            c.enrolled += 1;
            if (enrolDay < MUAC_FIX_DAY) c.preFix += 1;
            if (k.status === 'recovered') { c.recovered += 1; if (n < 3) c.fast += 1; }
            if ((k.status === 'active' || k.status === 'referred_pending') && (n > 12 || dayNum(todayStr) - dayNum(enrolDay) > 112)) c.longOpen += 1;
        });

        // Measurements: every MUAC and weight against the ranges, and each enrolled child's
        // change from one visit to the next.
        var m = { muacN: 0, muacImpossible: 0, muacUnlikely: 0, muacChanges: 0, muacJump: 0,
            weightN: 0, weightImpossible: 0, weightUnlikely: 0, weightChanges: 0, weightGain: 0, weightLoss: 0, flags: [], byFlw: {} };
        function wf(x) {
            var u = x.username || '(unknown)';
            return m.byFlw[u] || (m.byFlw[u] = { username: u, changes: 0, gain: 0, loss: 0, kgWeek: 0 });
        }
        function flag(x, what, detail) {
            m.flags.push({ entity: x.entity, username: x.username, day: x.day, what: what, detail: detail });
        }
        submissions.forEach(function (x) {
            var mu = x.row.muac_cm, w = x.row.weight_kg;
            if (mu != null) {
                m.muacN += 1;
                if (mu < MEASURE.muacImpossible[0] || mu > MEASURE.muacImpossible[1]) { m.muacImpossible += 1; flag(x, 'MUAC impossible', mu + ' cm'); }
                else if (mu < MEASURE.muacUnlikely[0] || mu > MEASURE.muacUnlikely[1]) { m.muacUnlikely += 1; flag(x, 'MUAC unlikely', mu + ' cm'); }
            }
            if (w != null && w > 0) {
                m.weightN += 1;
                if (w < MEASURE.weightImpossible[0] || w > MEASURE.weightImpossible[1]) { m.weightImpossible += 1; flag(x, 'Weight impossible', w + ' kg'); }
                else if (w < MEASURE.weightUnlikely[0] || w > MEASURE.weightUnlikely[1]) { m.weightUnlikely += 1; flag(x, 'Weight unlikely', w + ' kg'); }
            }
        });
        var byChild = {};
        submissions.forEach(function (x) {
            if (!x.entity || !enrolledByEntity[x.entity]) return;
            if (x.form === 'Screening' && x.row.initial_enrollment_decision !== 'enrolled') return;
            (byChild[x.entity] = byChild[x.entity] || []).push(x);
        });
        Object.keys(byChild).forEach(function (e) {
            var list = byChild[e].slice().sort(function (a, b) { return a.day < b.day ? -1 : (a.day > b.day ? 1 : 0); });
            var lastM = null, lastW = null;
            list.forEach(function (x) {
                var mu = x.row.muac_cm, w = x.row.weight_kg;
                if (mu != null) {
                    if (lastM && x.day > lastM.day) {
                        var perWeek = (mu - lastM.v) / ((dayNum(x.day) - dayNum(lastM.day)) / 7);
                        m.muacChanges += 1;
                        if (Math.abs(perWeek) > MEASURE.muacChangePerWeek) { m.muacJump += 1; flag(x, 'MUAC changed fast', lastM.v + ' → ' + mu + ' cm in ' + (dayNum(x.day) - dayNum(lastM.day)) + ' days'); }
                    }
                    lastM = { day: x.day, v: mu };
                }
                if (w != null && w > 0) {
                    if (lastW && x.day > lastW.day) {
                        var days = dayNum(x.day) - dayNum(lastW.day);
                        var gkd = ((w - lastW.v) * 1000 / lastW.v) / days;
                        m.weightChanges += 1;
                        var wfx = wf(x);
                        wfx.changes += 1;
                        if (days <= 8 && w - lastW.v >= 1) wfx.kgWeek += 1;
                        if (gkd > MEASURE.weightGainGkgDay) { m.weightGain += 1; wfx.gain += 1; flag(x, 'Weight gain too fast', lastW.v + ' → ' + w + ' kg in ' + days + ' days'); }
                        else if ((lastW.v - w) / lastW.v > MEASURE.weightLossShare) { m.weightLoss += 1; wfx.loss += 1; flag(x, 'Weight loss over 10%', lastW.v + ' → ' + w + ' kg in ' + days + ' days'); }
                    }
                    lastW = { day: x.day, v: w };
                }
            });
        });
        m.flags.sort(function (a, b) { return a.day < b.day ? 1 : (a.day > b.day ? -1 : 0); });
        c.measure = m;

        // Protocol 7.1: one qualifying visit is enough to discharge only at the FIRST visit back from a referral.
        // Flag a recovered single-visit exit whose previous Visit Form still had the referral pending (and was not
        // itself the referring visit), with no gap in the app's visit counter (a gap is a hidden referral visit).
        var singleExit = [];
        var vfByChild = {};
        submissions.forEach(function (x) {
            if (x.form !== 'Visit Form' || x.row.status === 'rejected') return;
            var cid = x.row.child_case_id || x.entity;
            if (!cid) return;
            (vfByChild[cid] = vfByChild[cid] || []).push(x);
        });
        Object.keys(vfByChild).forEach(function (cid) {
            var list = vfByChild[cid].slice().sort(function (a, b) {
                if (a.day !== b.day) return a.day < b.day ? -1 : 1;
                return (a.row.visit_count || 0) - (b.row.visit_count || 0);
            });
            for (var i = 1; i < list.length; i++) {
                var cur = list[i].row, prev = list[i - 1].row;
                var oc = cur.outcome_value || cur.outcome_value_update;
                var poc = prev.outcome_value || prev.outcome_value_update;
                if (oc === 'recovered' && cur.single_visit_exit === 'yes' && prev.returned_from_referral_pending === 'yes'
                    && poc !== 'visit_referred' && cur.visit_count != null && prev.visit_count != null
                    && Number(cur.visit_count) - Number(prev.visit_count) === 1) {
                    singleExit.push({ entity: list[i].entity || cid, username: list[i].username, day: list[i].day, visit: cur.visit_count });
                }
            }
        });
        singleExit.sort(function (a, b) { return a.day < b.day ? 1 : (a.day > b.day ? -1 : 0); });
        c.singleExit = singleExit;
        return c;
    })();

    // ---- Supervision: the supervisor dashboard's "needs a nurse" flags, read with what supervisors recorded ----
    var MUAC_DROP_CM = 0.2, NOT_IMPROVING_VISITS = 6, REFERRAL_CHECK_DAYS = 7;
    // Same rule as the supervisor dashboard: a flag that comes back at the next visit stays followed up for this many days after the
    // follow-up; a danger sign, or a kind of flag the follow-up did not cover, opens the child again at once.
    var FOLLOW_HOLD_DAYS = 3;
    function flagKey(t) {
        if (t === 'Danger sign at last visit') return 'danger';
        if (t === 'MUAC fell') return 'muac';
        if (t === 'Lost weight') return 'weight';
        if (t.indexOf('No MUAC gain') === 0) return 'flat';
        if (t === 'Referral not back') return 'referral';
        return t;
    }
    // Weight loss needs a nurse when it is more than this share since the last visit, or happens at two visits running.
    var WEIGHT_DROP_SHARE = 0.05;
    function weightFlag(wt) {
        var n = wt.length;
        if (n < 2) return false;
        var a = wt[n - 1].row.weight_kg, b = wt[n - 2].row.weight_kg;
        if (a < b * (1 - WEIGHT_DROP_SHARE)) return true;
        return n >= 3 && a < b && b < wt[n - 3].row.weight_kg;
    }
    var supervision = (function () {
        var st = supState.state || {};
        var byChild = {};
        submissions.forEach(function (x) {
            if (!x.entity || !enrolledByEntity[x.entity]) return;
            if (x.form === 'Screening' && x.row.initial_enrollment_decision !== 'enrolled') return;
            (byChild[x.entity] = byChild[x.entity] || []).push(x);
        });
        function groupOf(username) {
            var name = flwNameByUsername[username] || username;
            for (var i = 0; i < SUPERVISOR_ROSTER.length; i++) {
                if (SUPERVISOR_ROSTER[i].flws.indexOf(name) >= 0) return SUPERVISOR_ROSTER[i].supervisor;
            }
            var cm = COMMUNITY_BY_NAME[name];
            return cm ? String(cm).replace(/_/g, ' ') : 'No community';
        }
        var groups = {};
        function g(name) {
            if (!groups[name]) groups[name] = { name: name, flws: {}, open: 0, done: 0, dangerOpen: 0, oldest: 0, atRisk: 0, toCheck: 0, checked: 0, outOfBand: 0, notFound: 0, notFoundWeek: 0 };
            return groups[name];
        }
        var openList = [], followups = [], doneList = [], chaseList = [];
        Object.keys(childStatus).forEach(function (e) {
            var c = childStatus[e];
            var grp = g(groupOf(c.username));
            grp.flws[c.username] = true;
            if (c.atRisk) grp.atRisk += 1;
            if (c.status !== 'active' && c.status !== 'referred_pending') return;
            var list = (byChild[e] || []).slice().sort(function (a, b) { return a.day < b.day ? -1 : (a.day > b.day ? 1 : 0); });
            if (!list.length) return;
            var last = list[list.length - 1];
            // Marked "Child not found or moved" on the supervisor dashboard, with no visit since: still open
            // in Connect until the FLW records an exit (defaulted or lost to follow-up).
            var chase = st['chase:' + e];
            // Any chase of an overdue visit with no visit since (not found, referred to the SC, called ...), for the status list.
            if (chase && chase.on && chase.visitDay >= last.day) chaseList.push({ entity: e, username: c.username, group: grp.name, chase: chase, day: last.day });
            if (chase && chase.action === 'Child not found or moved' && chase.visitDay >= last.day) {
                grp.notFound += 1;
                if (dayNum(todayStr) - dayNum(chase.on) >= 7) grp.notFoundWeek += 1;
            }
            var mu = list.filter(function (x) { return x.row.muac_cm != null; });
            var wt = list.filter(function (x) { return x.row.weight_kg != null && x.row.weight_kg > 0; });
            var visits = 1 + list.filter(function (x) { return x.form === 'Visit Form'; }).length;
            var admission = enrolledByEntity[e].admissionMuac;
            // MUAC and weight drops count only for highest-risk children (same rule as the Highest risk list below;
            // thresholds repeated here because HIGH_RISK is declared further down). Elsewhere most drops are measuring error.
            var lmHr = mu.length ? Number(mu[mu.length - 1].row.muac_cm) : (admission != null ? Number(admission) : null);
            var dropsCount = c.status === 'active' && ((admission != null && Number(admission) < 10.5) ||
                (lmHr != null && lmHr < 11.5 && dayNum(todayStr) - dayNum(enrolledByEntity[e].day) >= 21));
            var flags = [];
            if (last.row.any_danger_sign === 'yes') flags.push('Danger sign at last visit');
            if (dropsCount && mu.length >= 2 && mu[mu.length - 1].row.muac_cm <= mu[mu.length - 2].row.muac_cm - MUAC_DROP_CM) flags.push('MUAC fell');
            if (dropsCount && weightFlag(wt)) flags.push('Lost weight');
            if (visits >= NOT_IMPROVING_VISITS && mu.length && admission != null && mu[mu.length - 1].row.muac_cm <= admission) flags.push('No MUAC gain after ' + visits + ' visits');
            if (c.status === 'referred_pending' && dayNum(todayStr) - dayNum(latestReferralByEntity[e] && latestReferralByEntity[e].day > last.day ? latestReferralByEntity[e].day : last.day) >= REFERRAL_CHECK_DAYS) flags.push('Referral not back');
            var fu = st['followup:' + e];
            var heldFu = !!(fu && fu.on && fu.visitDay < last.day && dayNum(todayStr) - dayNum(fu.on) < FOLLOW_HOLD_DAYS && flags.length > 0 &&
                flags.every(function (f) { return flagKey(f) !== 'danger' && (fu.flags || []).indexOf(flagKey(f)) >= 0; }));
            if (fu && fu.on) followups.push({ entity: e, username: c.username, group: grp.name, fu: fu, stillFlagged: flags.length > 0 && fu.visitDay < last.day && !heldFu });
            if (!flags.length) return;
            var current = !!(fu && fu.visitDay >= last.day) || heldFu;
            var danger = flags[0] === 'Danger sign at last visit';
            if (current) { grp.done += 1; doneList.push({ entity: e, username: c.username, group: grp.name, flags: flags, day: last.day, fu: fu, held: heldFu }); return; }
            grp.open += 1;
            if (danger) grp.dangerOpen += 1;
            var waiting = dayNum(todayStr) - dayNum(last.day);
            if (waiting > grp.oldest) grp.oldest = waiting;
            openList.push({ entity: e, username: c.username, group: grp.name, flags: flags, day: last.day, waiting: waiting, danger: danger, earlier: fu });
        });
        // Measurements: the same readings the Data checks list shows, against what supervisors marked as checked.
        var checkedKeys = {};
        Object.keys(st).forEach(function (k) {
            if (k.indexOf('checked:') !== 0 || !st[k]) return;
            var p = k.slice(8).split('|');
            checkedKeys[(p[0] || '') + '|' + p[2] + '|' + p[3]] = true;
        });
        dataChecks.measure.flags.forEach(function (x) {
            var grp = g(groupOf(x.username));
            grp.flws[x.username] = true;
            if (checkedKeys[(x.entity || '') + '|' + x.day + '|' + x.what]) grp.checked += 1; else grp.toCheck += 1;
        });
        Object.keys(statusCounts.byFlw).forEach(function (u) {
            var n = statusCounts.byFlw[u].active;
            var grp = g(groupOf(u));
            grp.flws[u] = true;
            if (n < BANDS.caseload.rLo || n > BANDS.caseload.rHi) grp.outOfBand += 1;
        });
        var list = Object.keys(groups).map(function (k) { var x = groups[k]; x.nFlws = Object.keys(x.flws).length; return x; })
            .sort(function (a, b) { return b.dangerOpen - a.dangerOpen || b.open - a.open || a.name.localeCompare(b.name); });
        var tot = { open: 0, done: 0, dangerOpen: 0, oldest: 0, atRisk: 0, toCheck: 0, checked: 0, notFound: 0, notFoundWeek: 0 };
        list.forEach(function (x) {
            ['open', 'done', 'dangerOpen', 'atRisk', 'toCheck', 'checked', 'notFound', 'notFoundWeek'].forEach(function (k) { tot[k] += x[k]; });
            if (x.oldest > tot.oldest) tot.oldest = x.oldest;
        });
        openList.sort(function (a, b) { return (b.danger - a.danger) || (b.waiting - a.waiting); });
        followups.sort(function (a, b) { return a.fu.on < b.fu.on ? 1 : (a.fu.on > b.fu.on ? -1 : 0); });
        return { list: list, tot: tot, openList: openList, followups: followups, doneList: doneList, chaseList: chaseList };
    })();


    // ---- Trends ----
    var trends = React.useMemo(function () {
        var days = submissions.map(function (s) { return s.day; }).sort();
        var empty = { weekLabels: [], screenings: [], visits: [], samRate: [], dayLabels: [], cumulative: [], enrolledTotal: 0, enrolledLast7: 0, lastDay: null };
        if (!days.length) return empty;
        var first = days[0];
        var last = days[days.length - 1];
        var weeks = [];
        var w = weekStartOf(first);
        var wLast = weekStartOf(last);
        while (w <= wLast) { weeks.push(w); w = addDays(w, 7); }
        var scr = {}, vis = {}, sam = {};
        submissions.forEach(function (s) {
            var wk = weekStartOf(s.day);
            if (s.form === 'Screening') {
                scr[wk] = (scr[wk] || 0) + 1;
                if (isSamScreening(s.row)) sam[wk] = (sam[wk] || 0) + 1;
            } else {
                vis[wk] = (vis[wk] || 0) + 1;
            }
        });
        var perDay = {};
        var enrolledTotal = 0;
        Object.keys(enrolledByEntity).forEach(function (e) {
            var d = enrolledByEntity[e].day;
            perDay[d] = (perDay[d] || 0) + 1;
            enrolledTotal += 1;
        });
        var dayLabels = [];
        var cumulative = [];
        var run = 0;
        var d = first;
        var enrolledLast7 = 0;
        var cutoff = addDays(last, -6);
        while (d <= last) {
            dayLabels.push(d);
            run += perDay[d] || 0;
            cumulative.push(run);
            if (d >= cutoff) enrolledLast7 += perDay[d] || 0;
            d = addDays(d, 1);
        }
        return {
            weekLabels: weeks.map(function (x) { return 'Wk of ' + x.slice(5); }),
            screenings: weeks.map(function (x) { return scr[x] || 0; }),
            visits: weeks.map(function (x) { return vis[x] || 0; }),
            samRate: weeks.map(function (x) { return scr[x] ? ((sam[x] || 0) / scr[x]) * 100 : null; }),
            dayLabels: dayLabels,
            cumulative: cumulative,
            enrolledTotal: enrolledTotal,
            enrolledLast7: enrolledLast7,
            lastDay: last,
        };
    }, [submissions, enrolledByEntity]);

    var trendWeeklyRef = React.useRef(null);
    var trendWeeklyInstance = React.useRef(null);
    React.useEffect(function () {
        if (activeTab !== 'trends' || !trendWeeklyRef.current || !window.Chart) return;
        if (trendWeeklyInstance.current) trendWeeklyInstance.current.destroy();
        trendWeeklyInstance.current = new window.Chart(trendWeeklyRef.current, {
            type: 'bar',
            data: {
                labels: trends.weekLabels,
                datasets: [
                    { label: 'Screenings', data: trends.screenings, backgroundColor: '#6366f1' },
                    { label: 'Follow-up visits', data: trends.visits, backgroundColor: '#16a34a' },
                ],
            },
            options: { responsive: true, maintainAspectRatio: false, scales: { y: { beginAtZero: true } } },
        });
        return function () { if (trendWeeklyInstance.current) trendWeeklyInstance.current.destroy(); };
    }, [activeTab, trends]);

    var trendRateRef = React.useRef(null);
    var trendRateInstance = React.useRef(null);
    React.useEffect(function () {
        if (activeTab !== 'trends' || !trendRateRef.current || !window.Chart) return;
        if (trendRateInstance.current) trendRateInstance.current.destroy();
        trendRateInstance.current = new window.Chart(trendRateRef.current, {
            type: 'line',
            data: {
                labels: trends.weekLabels,
                datasets: [{ label: '% of screenings identifying SAM', data: trends.samRate, borderColor: '#6366f1', backgroundColor: '#6366f1', tension: 0.2, spanGaps: true }],
            },
            options: { responsive: true, maintainAspectRatio: false, scales: { y: { beginAtZero: true } } },
        });
        return function () { if (trendRateInstance.current) trendRateInstance.current.destroy(); };
    }, [activeTab, trends]);

    // ---- Clinical Progress ----
    var clinical = React.useMemo(function () {
        var enrolledKeys = Object.keys(enrolledByEntity);
        var oed = { none: 0, grade_1: 0, grade_2: 0, unrecorded: 0 };
        enrolledKeys.forEach(function (k) {
            var g = enrolledByEntity[k].oedema;
            if (g === 'none' || g === 'grade_1' || g === 'grade_2') oed[g] += 1; else oed.unrecorded += 1;
        });
        var withOedema = oed.grade_1 + oed.grade_2;

        var dsV = { n: 0, yes: 0 };
        var dsS = { n: 0, yes: 0 };
        submissions.forEach(function (s) {
            var a = s.row.any_danger_sign;
            if (a !== 'yes' && a !== 'no') return;
            var t = s.form === 'Visit Form' ? dsV : dsS;
            t.n += 1;
            if (a === 'yes') t.yes += 1;
        });

        var readings = {};
        submissions.forEach(function (s) {
            if (!s.entity || !enrolledByEntity[s.entity]) return;
            if (!readings[s.entity]) readings[s.entity] = [];
            readings[s.entity].push(s);
        });
        var muacGain = [];
        var weightGain = [];
        Object.keys(readings).forEach(function (e) {
            var rs = readings[e].slice().sort(function (a, b) { return a.day < b.day ? -1 : (a.day > b.day ? 1 : 0); });
            var m = rs.filter(function (s) { return s.row.muac_cm != null; });
            if (m.length >= 2) {
                var dm = dayNum(m[m.length - 1].day) - dayNum(m[0].day);
                if (dm > 0) muacGain.push(((m[m.length - 1].row.muac_cm - m[0].row.muac_cm) * 10) / (dm / 7));
            }
            var wts = rs.filter(function (s) { return s.row.weight_kg != null && s.row.weight_kg > 0; });
            if (wts.length >= 2) {
                var dw = dayNum(wts[wts.length - 1].day) - dayNum(wts[0].day);
                if (dw > 0) {
                    var w0 = wts[0].row.weight_kg;
                    weightGain.push((((wts[wts.length - 1].row.weight_kg - w0) * 1000) / w0) / dw);
                }
            }
        });

        var recoveredN = 0;
        var recoveredDays = [];
        var recoveredWithCheckin = 0;
        enrolledKeys.forEach(function (e) {
            if (statusOfEntity(e) !== 'recovered') return;
            recoveredN += 1;
            var v = latestVisitByEntity[e];
            var dd = dayNum(v.day) - dayNum(enrolledByEntity[e].day);
            if (dd >= 0) recoveredDays.push(dd);
            if (monthlyEntities[e]) recoveredWithCheckin += 1;
        });

        return {
            enrolled: enrolledKeys.length,
            oed: oed,
            pctOedema: enrolledKeys.length ? (withOedema / enrolledKeys.length) * 100 : null,
            dsV: dsV,
            dsS: dsS,
            pctDsV: dsV.n ? (dsV.yes / dsV.n) * 100 : null,
            pctDsS: dsS.n ? (dsS.yes / dsS.n) * 100 : null,
            muacGain: meanOf(muacGain),
            muacGainN: muacGain.length,
            weightGain: meanOf(weightGain),
            weightGainN: weightGain.length,
            recoveredN: recoveredN,
            medianDaysToRecovery: medianOf(recoveredDays),
            recoveredWithCheckin: recoveredWithCheckin,
            pctRecoveredCheckin: recoveredN ? (recoveredWithCheckin / recoveredN) * 100 : null,
        };
    }, [submissions, enrolledByEntity, latestVisitByEntity, monthlyEntities]);

    // ---- FLW Operations ----
    var ops = React.useMemo(function () {
        var flw = {};
        function get(u) {
            if (!flw[u]) flw[u] = { username: u, submissions: 0, days: {}, chc: 0, sam: 0, enrolled: 0, active: 0, intervals: 0, inWindow: 0 };
            return flw[u];
        }
        var samSeen = {};
        submissions.forEach(function (s) {
            var f = get(s.username || '(unknown)');
            f.submissions += 1;
            f.days[s.day] = true;
            if (s.form === 'Screening') {
                if (s.row.chc_visit === 'yes') f.chc += 1;
                if (isSamScreening(s.row)) {
                    var ck = s.entity || s.row.form_instance_id || ((s.username || '') + s.day);
                    if (!samSeen[ck]) { samSeen[ck] = true; f.sam += 1; }
                }
            }
        });
        var visitDays = {};
        submissions.forEach(function (s) {
            if (s.form !== 'Visit Form' || !s.entity) return;
            if (!visitDays[s.entity]) visitDays[s.entity] = {};
            visitDays[s.entity][s.day] = true;
        });
        Object.keys(enrolledByEntity).forEach(function (e) {
            var c = enrolledByEntity[e];
            var f = get(c.username || '(unknown)');
            f.enrolled += 1;
            if (statusOfEntity(e) === 'active') f.active += 1;
            var seq = [c.day];
            Object.keys(visitDays[e] || {}).sort().forEach(function (d) { if (d > c.day) seq.push(d); });
            for (var i = 1; i < seq.length; i++) {
                var gap = dayNum(seq[i]) - dayNum(seq[i - 1]);
                f.intervals += 1;
                if (gap >= 6 && gap <= 8) f.inWindow += 1;
            }
        });
        var tot = { flws: 0, submissions: 0, flwDays: 0, chc: 0, sam: 0, enrolled: 0, active: 0, intervals: 0, inWindow: 0 };
        var list = Object.keys(flw).map(function (u) {
            var f = flw[u];
            var nDays = Object.keys(f.days).length;
            tot.flws += 1;
            tot.submissions += f.submissions;
            tot.flwDays += nDays;
            tot.chc += f.chc;
            tot.sam += f.sam;
            tot.enrolled += f.enrolled;
            tot.active += f.active;
            tot.intervals += f.intervals;
            tot.inWindow += f.inWindow;
            return {
                username: u,
                name: flwNameByUsername[u] || u,
                submissions: f.submissions,
                activeDays: nDays,
                perDay: nDays ? f.submissions / nDays : null,
                enrolled: f.enrolled,
                active: f.active,
                per100: f.chc ? (f.enrolled / f.chc) * 100 : null,
                pctEnrolled: f.sam ? (f.enrolled / f.sam) * 100 : null,
                pctWindow: f.intervals ? (f.inWindow / f.intervals) * 100 : null,
                intervals: f.intervals,
            };
        }).sort(function (a, b) { return b.submissions - a.submissions; });
        return {
            list: list,
            tot: tot,
            meanCaseload: tot.flws ? tot.active / tot.flws : null,
            perDay: tot.flwDays ? tot.submissions / tot.flwDays : null,
            per100: tot.chc ? (tot.enrolled / tot.chc) * 100 : null,
            pctEnrolled: tot.sam ? (tot.enrolled / tot.sam) * 100 : null,
            pctWindow: tot.intervals ? (tot.inWindow / tot.intervals) * 100 : null,
        };
    }, [submissions, enrolledByEntity, latestVisitByEntity, flwNameByUsername]);

    // ---- IND-17 visits per closed case, IND-24 relapses re-enrolled, IND-45 travel ----
    var CLOSED_STATUSES = { recovered: 1, deceased: 1, non_response: 1, default: 1, lost_for_follow_up: 1 };
    var closedStats = React.useMemo(function () {
        var visitsByEntity = {};
        submissions.forEach(function (s) {
            if (s.form === 'Visit Form' && s.entity) visitsByEntity[s.entity] = (visitsByEntity[s.entity] || 0) + 1;
        });
        var all = [];
        Object.keys(enrolledByEntity).forEach(function (e) {
            if (!CLOSED_STATUSES[statusOfEntity(e)]) return;
            all.push(1 + (visitsByEntity[e] || 0));
        });
        return { n: all.length, mean: meanOf(all) };
    }, [submissions, enrolledByEntity, latestVisitByEntity]);

    var relapse = React.useMemo(function () {
        var reenrol = 0;
        var refer = 0;
        rows.forEach(function (r) {
            reenrol += r.count_relapse_reenroll || 0;
            refer += r.count_relapse_postvisit_refer || 0;
        });
        var identified = reenrol + refer;
        return { reenrol: reenrol, identified: identified, pct: identified ? (reenrol / identified) * 100 : null };
    }, [rows]);

    function haversineKm(lat1, lon1, lat2, lon2) {
        var rad = Math.PI / 180;
        var dLat = (lat2 - lat1) * rad;
        var dLon = (lon2 - lon1) * rad;
        var a = Math.sin(dLat / 2) * Math.sin(dLat / 2)
            + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
        return 2 * 6371 * Math.asin(Math.sqrt(a));
    }
    var MAX_LEG_KM = 50;
    var travel = React.useMemo(function () {
        var byFlwDay = {};
        submissions.forEach(function (s) {
            var lat = s.row.lat;
            var lon = s.row.lon;
            if (lat == null || lon == null || (lat === 0 && lon === 0)) return;
            var key = (s.username || '') + '|' + s.day;
            if (!byFlwDay[key]) byFlwDay[key] = { username: s.username || '', pts: [] };
            byFlwDay[key].pts.push({ t: s.row.date_created || '', lat: lat, lon: lon });
        });
        var perFlw = {};
        var allDays = [];
        Object.keys(byFlwDay).forEach(function (k) {
            var pts = byFlwDay[k].pts.sort(function (a, b) { return a.t < b.t ? -1 : (a.t > b.t ? 1 : 0); });
            if (pts.length < 2) return;
            var km = 0;
            for (var i = 1; i < pts.length; i++) {
                var leg = haversineKm(pts[i - 1].lat, pts[i - 1].lon, pts[i].lat, pts[i].lon);
                if (leg <= MAX_LEG_KM) km += leg;
            }
            allDays.push(km);
            var u = byFlwDay[k].username;
            if (!perFlw[u]) perFlw[u] = [];
            perFlw[u].push(km);
        });
        var meanByFlw = {};
        Object.keys(perFlw).forEach(function (u) { meanByFlw[u] = meanOf(perFlw[u]); });
        return { meanKm: meanOf(allDays), days: allDays.length, meanByFlw: meanByFlw };
    }, [submissions]);

    // ---- Period switch ----
    var PERIODS = [['all', 'Since the start'], ['thisweek', 'This week'], ['lastweek', 'Last week'], ['thismonth', 'This month'], ['lastmonth', 'Last month']];
    var range = (function () {
        var mon = weekStartOf(todayStr);
        var m0 = todayStr.slice(0, 8) + '01';
        if (period === 'thisweek') return { from: mon, to: todayStr, label: 'this week' };
        if (period === 'lastweek') return { from: addDays(mon, -7), to: addDays(mon, -1), label: 'last week' };
        if (period === 'thismonth') return { from: m0, to: todayStr, label: 'this month' };
        if (period === 'lastmonth') { var pm = addDays(m0, -1); return { from: pm.slice(0, 8) + '01', to: pm, label: 'last month' }; }
        return { from: '0000-00-00', to: todayStr, label: 'since the start' };
    })();
    function inPeriod(d) { return !!d && d >= range.from && d <= range.to; }

    // ---- Commodities given (pipeline 29562, alias 'commodities'; same counting as the Commodities Given page 29564) ----
    // One row per Screening / Visit Form; enrolling Screenings and some Visit Forms are exported twice, so dedupe on
    // instance_id. Vitamin A and deworming are counted against screenings where the child was NOT enrolled: under the
    // protocol an enrolling child gets vitamin A through RUTF and is dewormed at Visit 2. Follows the period only.
    var comm = (function () {
        var src = livePipelines && livePipelines.commodities;
        if (!src || !src.rows || !src.rows.length) return null;
        function blank() {
            return { scr: 0, chc: 0, va: 0, vaRef: 0, dw: 0, dwElig: 0, dwRef: 0, enr: 0, enrVa: 0, enrDw: 0, ors: 0,
                amox: 0, rutfEnr: 0, sachEnr: 0, fu: 0, rutfFu: 0, sachFu: 0, diarr: 0, orsNew: 0,
                mrdtPos: 0, mrdtNeg: 0, mrdtPosEnr: 0, alAsked: 0, alYes: 0, alUnasked: 0, paraAsked: 0, paraYes: 0,
                fastBreath: 0, pneuAmox: 0 };
        }
        function num(v) { var n = parseInt(v, 10); return isNaN(n) ? 0 : n; }
        var t = blank(), byFlw = {}, seen = {};
        src.rows.forEach(function (r) {
            if (!r || r.status === 'rejected') return;
            var fn = String(r.form_name || '').trim();
            if (fn !== 'Screening' && fn !== 'Visit Form') return;
            var d = dayOf(r.visit_date);
            if (!inPeriod(d)) return;
            var key = r.instance_id || (r.username + '|' + d + '|' + r.entity_id + '|' + fn);
            if (seen[key]) return;
            seen[key] = true;
            var f = byFlw[r.username] = byFlw[r.username] || blank();
            [t, f].forEach(function (x) {
                if (r.mrdt_result === 'positive') {
                    x.mrdtPos++;
                    if (fn === 'Screening') x.mrdtPosEnr++;
                    else if (r.al_given === 'yes' || r.al_given === 'no') { x.alAsked++; if (r.al_given === 'yes') x.alYes++; }
                    else x.alUnasked++;
                }
                if (r.mrdt_result === 'negative') x.mrdtNeg++;
                if (r.paracetamol_given) x.paraAsked++;
                if (r.paracetamol_given === 'yes') x.paraYes++;
                if (fn === 'Screening') {
                    x.scr++;
                    if (r.enrollment_decision === 'enrolled') {
                        x.enr++;
                        if (r.va_status === 'VA Delivered') x.enrVa++;
                        if (r.dw_status === 'DW Delivered') x.enrDw++;
                        if (r.ors_status === 'ORS Delivered') x.ors++;
                        if (r.amox_given === 'yes') x.amox++;
                        if (num(r.rutf_sachets) > 0) x.rutfEnr++;
                        x.sachEnr += num(r.rutf_sachets);
                        if (r.pneumonia_amox === 'yes') x.pneuAmox++;
                    } else {
                        x.chc++;
                        if (r.va_status === 'VA Delivered') x.va++;
                        else if (r.va_status && r.va_consent === 'refuse') x.vaRef++;
                        if (r.dw_status === 'DW Delivered' || r.dw_status === 'DW Not Delivered') x.dwElig++;
                        if (r.dw_status === 'DW Delivered') x.dw++;
                        else if (r.dw_status === 'DW Not Delivered' && r.dw_consent === 'refuse') x.dwRef++;
                    }
                } else {
                    x.fu++;
                    if (num(r.rutf_sachets) > 0) x.rutfFu++;
                    x.sachFu += num(r.rutf_sachets);
                    if (r.diarrhoea_present === 'yes') {
                        x.diarr++;
                        if (r.ors_already === 'no' || r.ors_remaining === 'no') x.orsNew++;
                    }
                    if (r.fast_breathing === 'yes') x.fastBreath++;
                }
            });
        });
        var flws = Object.keys(byFlw).map(function (u) { return { username: u, name: flwNameByUsername[u] || u, t: byFlw[u] }; })
            .sort(function (a, b) { return a.name.localeCompare(b.name); });
        return { t: t, flws: flws };
    })();

    // Every visit an FLW scheduled (a next_visit_date up to today) and what happened: on time (a visit
    // within OVERDUE_DAYS of the date), late, missed, or not yet due. A child who left treatment first is left out.
    var scheduledVisits = (function () {
        var closedSet = { recovered: 1, deceased: 1, non_response: 1, default: 1, lost_for_follow_up: 1 };
        var byChild = {};
        submissions.forEach(function (x) {
            if (!x.entity || !enrolledByEntity[x.entity]) return;
            if (x.form === 'Screening' && x.row.initial_enrollment_decision !== 'enrolled') return;
            if (x.form !== 'Screening' && x.form !== 'Visit Form') return;
            (byChild[x.entity] = byChild[x.entity] || []).push(x);
        });
        // A referral visit recorded only in HQ (before app v25 such visits never reached Connect) is still a visit:
        // it meets the date the previous visit set, and it sets no new date of its own while the child is at the facility.
        hqRefRows.forEach(function (r) {
            if (r.form_name !== 'Referral Visit (HQ)' || !byChild[r.entity_id]) return;
            var d = dayOf(r.visit_date);
            if (d) byChild[r.entity_id].push({ form: 'Referral Visit (HQ)', day: d, entity: r.entity_id, row: {} });
        });
        var out = [];
        Object.keys(childStatus).forEach(function (e) {
            var c = childStatus[e];
            var last = latestVisitByEntity[e];
            var list = (byChild[e] || []).slice().sort(function (a, b) { return a.day < b.day ? -1 : (a.day > b.day ? 1 : 0); });
            list.forEach(function (x, i) {
                var d = x.row.next_visit_date ? String(x.row.next_visit_date).slice(0, 10) : null;
                if (!d || d > todayStr) return;
                var grace = addDays(d, OVERDUE_DAYS);
                var nxt = list[i + 1];
                if (!nxt && closedSet[c.status] && last && last.day <= grace) return;
                var outcome = nxt && nxt.day <= grace ? 'onTime' : nxt ? 'late' : grace < todayStr ? 'missed' : 'pending';
                out.push({ date: d, username: c.username, outcome: outcome });
            });
        });
        return out;
    })();

    // Counts for the period, all from approved visits so every period is counted the same way.
    var periodStats = (function () {
        var p = { screened: 0, sam: 0, refScreening: 0, followups: 0, enrolled: 0, refTreat: 0,
            exits: { recovered: 0, deceased: 0, non_response: 0, default: 0, lost_for_follow_up: 0 }, reached: 0,
            due: 0, onTime: 0, late: 0, missed: 0, pending: 0 };
        var refKids = {};
        submissions.forEach(function (x) {
            if (!inPeriod(x.day)) return;
            if (x.form === 'Screening') {
                p.screened += 1;
                if (isSamScreening(x.row)) p.sam += 1;
                if (x.row.refer_on_screening === 'yes') p.refScreening += 1;
            } else if (x.form === 'Visit Form') {
                p.followups += 1;
                if (x.row.outcome_value === 'visit_referred' && x.entity) refKids[x.entity] = true;
            }
        });
        // Referral visits recorded in HQ that Connect never received, for children in the current filter.
        var hqScope = {};
        submissions.forEach(function (x) { if (x.entity) hqScope[x.entity] = true; });
        hqRefRows.forEach(function (r) {
            if (r.form_name === 'Referral Visit (HQ)' && r.outcome_value === 'visit_referred' && hqScope[r.entity_id] && inPeriod(dayOf(r.visit_date))) refKids[r.entity_id] = true;
        });
        p.refTreat = Object.keys(refKids).length;
        var closedSet = { recovered: 1, deceased: 1, non_response: 1, default: 1, lost_for_follow_up: 1 };
        scheduledVisits.forEach(function (v) {
            if (!inPeriod(v.date)) return;
            p.due += 1;
            p[v.outcome] += 1;
        });
        Object.keys(childStatus).forEach(function (e) {
            var c = childStatus[e];
            if (inPeriod(enrolledByEntity[e].day)) p.enrolled += 1;
            var last = latestVisitByEntity[e];
            if (closedSet[c.status] && last && inPeriod(last.day)) { p.exits[c.status] += 1; p.reached += 1; }
        });
        function rate(n) { return p.reached > 0 ? (n / p.reached) * 100 : null; }
        p.recovery = rate(p.exits.recovered);
        p.death = rate(p.exits.deceased);
        p.defaultRate = rate(p.exits.default);
        p.nonResponse = rate(p.exits.non_response);
        return p;
    })();

    // ---- Week by week: new enrolments against the ramp's weekly need, and visits on time ----
    var weekly = (function () {
        var days = submissions.map(function (x) { return x.day; }).sort();
        if (!days.length) return { labels: [], enrolled: [], needed: [], onTimePct: [], due: [] };
        var weeks = [];
        for (var w = weekStartOf(days[0]); w <= weekStartOf(todayStr); w = addDays(w, 7)) weeks.push(w);
        var enrolled = {}, due = {}, onTime = {};
        Object.keys(enrolledByEntity).forEach(function (e) {
            var wk = weekStartOf(enrolledByEntity[e].day);
            enrolled[wk] = (enrolled[wk] || 0) + 1;
        });
        scheduledVisits.forEach(function (v) {
            if (v.outcome === 'pending') return;
            var wk = weekStartOf(v.date);
            due[wk] = (due[wk] || 0) + 1;
            if (v.outcome === 'onTime') onTime[wk] = (onTime[wk] || 0) + 1;
        });
        return {
            labels: weeks.map(function (x) { return 'Wk of ' + x.slice(5); }),
            enrolled: weeks.map(function (x) { return enrolled[x] || 0; }),
            // What the ramp adds over each week: expected by its Sunday minus expected by the Sunday before.
            needed: weeks.map(function (x) { return Math.max(0, rampOn(addDays(x, 6)) - rampOn(addDays(x, -1))); }),
            onTimePct: weeks.map(function (x) { return due[x] ? Math.round((onTime[x] || 0) / due[x] * 100) : null; }),
            due: weeks.map(function (x) { return due[x] || 0; }),
        };
    })();
    var weekEnrolRef = React.useRef(null);
    var weekEnrolChart = React.useRef(null);
    React.useEffect(function () {
        if (activeTab !== 'trends' || !weekEnrolRef.current || !window.Chart) return;
        if (weekEnrolChart.current) weekEnrolChart.current.destroy();
        weekEnrolChart.current = new window.Chart(weekEnrolRef.current, {
            type: 'bar',
            data: {
                labels: weekly.labels,
                datasets: [
                    { type: 'bar', label: 'New enrolments', data: weekly.enrolled, backgroundColor: '#16a34a' },
                    { type: 'line', label: 'Needed to stay on the CIFF ramp', data: weekly.needed, borderColor: '#6b7280', borderDash: [6, 4], pointRadius: 0, fill: false },
                ],
            },
            options: { responsive: true, maintainAspectRatio: false, scales: { y: { beginAtZero: true } } },
        });
        return function () { if (weekEnrolChart.current) weekEnrolChart.current.destroy(); };
    }, [activeTab, weekly.labels.join(','), weekly.enrolled.join(',')]);
    var weekOnTimeRef = React.useRef(null);
    var weekOnTimeChart = React.useRef(null);
    React.useEffect(function () {
        if (activeTab !== 'trends' || !weekOnTimeRef.current || !window.Chart) return;
        if (weekOnTimeChart.current) weekOnTimeChart.current.destroy();
        weekOnTimeChart.current = new window.Chart(weekOnTimeRef.current, {
            type: 'line',
            data: {
                labels: weekly.labels,
                datasets: [{ label: '% of scheduled visits done on time', data: weekly.onTimePct, borderColor: '#4f39f6', backgroundColor: '#4f39f6', tension: 0.2, spanGaps: true }],
            },
            options: { responsive: true, maintainAspectRatio: false, scales: { y: { beginAtZero: true, max: 100 } } },
        });
        return function () { if (weekOnTimeChart.current) weekOnTimeChart.current.destroy(); };
    }, [activeTab, weekly.labels.join(','), weekly.onTimePct.join(',')]);

    // FLWs whose phone balance is below what the children due up to this Sunday need (14 sachets each),
    // the same week the Weekly plan uses.
    var stockShort = (function () {
        var rows = (livePipelines && livePipelines.ledger && livePipelines.ledger.rows) || [];
        if (!rows.length) return { loaded: false, n: 0, list: [] };
        var mine = {};
        liveWorkers.forEach(function (w) { mine[w.username] = true; });
        var bal = {};
        rows.forEach(function (r) {
            if (!mine[r.username] || r.stock_after == null || r.stock_after === '') return;
            var t = r.time_end || r.visit_date || '';
            if (!bal[r.username] || t > bal[r.username].t) bal[r.username] = { t: t, v: Number(r.stock_after) };
        });
        var need = {};
        var weekEnd = addDays(todayStr, (7 - new Date(todayStr + 'T00:00:00Z').getUTCDay()) % 7);
        Object.keys(childStatus).forEach(function (e) {
            var c = childStatus[e];
            if (c.status !== 'active') return;
            if (c.overdue || (c.next && c.next >= todayStr && c.next <= weekEnd)) need[c.username] = (need[c.username] || 0) + 14;
        });
        var list = [];
        Object.keys(bal).forEach(function (u) { if (bal[u].v < (need[u] || 0)) list.push({ username: u, held: bal[u].v, need: need[u] || 0 }); });
        return { loaded: true, n: list.length, list: list };
    })();

    var periodFollowups = supervision.followups.filter(function (x) { return inPeriod(x.fu.on); });

    // One line per case a supervisor has to deal with, with what they recorded: flagged and not followed up, flagged again after a
    // follow-up, an overdue visit being chased, or flagged and followed up. The supervisor's note holds the concerns and the action taken.
    var caseRows = (function () {
        var out = [];
        supervision.openList.forEach(function (k) {
            out.push({ key: 'o:' + k.entity, status: k.earlier && k.earlier.on ? 'open_again' : 'open', entity: k.entity, username: k.username, group: k.group, flags: k.flags, day: k.day, waiting: k.waiting, danger: k.danger, rec: k.earlier || null });
        });
        supervision.chaseList.forEach(function (k) {
            out.push({ key: 'c:' + k.entity, status: 'chase', entity: k.entity, username: k.username, group: k.group, flags: [], day: k.day, waiting: null, danger: false, rec: k.chase });
        });
        supervision.doneList.forEach(function (k) {
            out.push({ key: 'd:' + k.entity, status: 'followed', entity: k.entity, username: k.username, group: k.group, flags: k.flags, day: k.day, waiting: null, danger: false, rec: k.fu, held: k.held });
        });
        var order = { open: 0, open_again: 1, chase: 2, followed: 3 };
        out.sort(function (a, b) {
            return (order[a.status] - order[b.status]) || ((b.danger ? 1 : 0) - (a.danger ? 1 : 0)) || ((b.waiting || 0) - (a.waiting || 0))
                || String((b.rec && b.rec.on) || '').localeCompare(String((a.rec && a.rec.on) || ''));
        });
        return out;
    })();

    function periodBar(note) {
        return (
            <div className="bg-white rounded-xl border border-gray-200 p-3">
                <div className="flex gap-2 flex-wrap items-center">
                    <span className="text-xs text-gray-500">Period:</span>
                    {PERIODS.map(function (x) {
                        var on = period === x[0];
                        return (
                            <button key={x[0]} onClick={function () { setPeriod(x[0]); }}
                                className={"px-3 py-1.5 text-xs font-medium rounded-full border " + (on ? "bg-indigo-600 text-white border-indigo-600" : "bg-white text-gray-600 border-gray-300")}>{x[1]}</button>
                        );
                    })}
                </div>
                {note && <div className="text-xs text-gray-500 mt-2">{note}</div>}
            </div>
        );
    }

    // A tile that takes you to the tab where the detail is.
    function GoTile(props) {
        return (
            <button onClick={function () { setActiveTab(props.tab); if (props.sub) setStockSub(props.sub); }}
                className="text-left" style={{ display: 'block', width: '100%' }}>
                <Kpi label={props.label} value={props.value} color={props.color} subtitle={(props.subtitle ? props.subtitle + ' · ' : '') + 'See ' + props.where + ' ›'} />
            </button>
        );
    }

    // Section 1 of the Clinical tab: who is screened, and who of them is enrolled.
    var intake = (function () {
        var x = { screened: 0, sam: 0, mam: 0, normal: 0, noMuac: 0, referred: 0, enrolled: 0,
            muacUnder10: 0, muac10to11: 0, muac11plus: 0, muacUnknown: 0 };
        submissions.forEach(function (sub) {
            if (sub.form !== 'Screening') return;
            x.screened += 1;
            var m = sub.row.muac_cm;
            if (m == null) x.noMuac += 1;
            else if (m < 11.5) x.sam += 1;
            else if (m < 12.5) x.mam += 1;
            else x.normal += 1;
            if (sub.row.refer_on_screening === 'yes') x.referred += 1;
        });
        Object.keys(enrolledByEntity).forEach(function (e) {
            x.enrolled += 1;
            var m = enrolledByEntity[e].admissionMuac;
            if (m == null) x.muacUnknown += 1;
            else if (m < 10) x.muacUnder10 += 1;
            else if (m < 11.5) x.muac10to11 += 1;
            else x.muac11plus += 1;
        });
        return x;
    })();

    // Framework reference lines that set only a green line: at or above is green, below is amber.
    function refColor(v, ref, n) {
        if (v == null || (n != null && n < MIN_SAMPLE)) return 'gray';
        return v >= ref ? 'green' : 'amber';
    }
    // IND-22: recovered children who are 3 months past recovery, and how many had their check-in.
    var afterRecovery = (function () {
        var due = 0, done = 0, firstDue = null;
        var cutoff = addDays(todayStr, -90);
        Object.keys(enrolledByEntity).forEach(function (e) {
            if (statusOfEntity(e) !== 'recovered') return;
            var v = latestVisitByEntity[e];
            if (!v) return;
            if (v.day <= cutoff) { due += 1; if (monthlyEntities[e]) done += 1; }
            else { var d = addDays(v.day, 90); if (!firstDue || d < firstDue) firstDue = d; }
        });
        return { due: due, done: done, pct: due ? (done / due) * 100 : null, firstDue: firstDue };
    })();

    // Why children were referred at Screening. Reasons come from pipeline 27910 (alias outcomes),
    // joined on the form instance id: the app's referral reason, or the danger sign found.
    var screenRefs = React.useMemo(function () {
        var ex = {};
        ((livePipelines && livePipelines.outcomes && livePipelines.outcomes.rows) || []).forEach(function (r) {
            if (r.form_instance_id && !ex[r.form_instance_id]) ex[r.form_instance_id] = r;
        });
        var counts = {};
        var danger = 0;
        var other = 0;
        submissions.forEach(function (s) {
            if (s.form !== 'Screening' || s.row.refer_on_screening !== 'yes') return;
            var x = ex[s.row.form_instance_id] || {};
            var isDanger = s.row.any_danger_sign === 'yes';
            if (isDanger) danger += 1; else other += 1;
            var why = x.danger_sign_symptom || x.screening_referral_symptom
                || (s.row.initial_enrollment_decision === 'chc_visit_with_referral' ? 'Sick at a CHC visit (detail not saved)' : 'Reason not recorded');
            why = String(why).trim();
            why = why.charAt(0).toUpperCase() + why.slice(1).toLowerCase();
            why = why.replace(/muac/gi, 'MUAC').replace(/chc/gi, 'CHC');
            var key = (isDanger ? 'd|' : 'o|') + why;
            counts[key] = (counts[key] || 0) + 1;
        });
        var reasons = Object.keys(counts).map(function (k) {
            return { danger: k.slice(0, 2) === 'd|', reason: k.slice(2), n: counts[k] };
        }).sort(function (a, b) { return (b.danger - a.danger) || (b.n - a.n) || (a.reason < b.reason ? -1 : 1); });
        return { danger: danger, other: other, reasons: reasons };
    }, [submissions, livePipelines]);

    // Highest-risk children in treatment, a step below "Needs a nurse": the most severely wasted at enrolment,
    // and those still in the SAM range after three weeks. Same rules as the supervisor dashboard's Highest risk tab.
    var HIGH_RISK = { severeMuac: 10.5, slowMuac: 11.5, slowDays: 21 };
    var highRisk = React.useMemo(function () {
        var latest = {};
        submissions.forEach(function (s) {
            if (!s.entity || !enrolledByEntity[s.entity] || s.row.muac_cm == null) return;
            if (s.form === 'Screening' && s.row.initial_enrollment_decision !== 'enrolled') return;
            if (!latest[s.entity] || s.day >= latest[s.entity].day) latest[s.entity] = { day: s.day, v: Number(s.row.muac_cm) };
        });
        var list = [];
        Object.keys(childStatus).forEach(function (e) {
            var c = childStatus[e];
            if (c.status !== 'active') return;
            var enr = enrolledByEntity[e];
            var m0 = enr.admissionMuac != null ? Number(enr.admissionMuac) : null;
            var lm = latest[e] ? latest[e].v : m0;
            var days = dayNum(todayStr) - dayNum(enr.day);
            var severe = m0 != null && m0 < HIGH_RISK.severeMuac;
            var slow = lm != null && lm < HIGH_RISK.slowMuac && days >= HIGH_RISK.slowDays;
            if (!severe && !slow) return;
            var name = flwNameByUsername[c.username] || c.username;
            list.push({ entity: e, flw: name, community: COMMUNITY_BY_NAME[name] || null, m0: m0, lm: lm, days: days,
                next: c.next, overdue: c.overdue, severe: severe, slow: slow });
        });
        list.sort(function (a, b) { return (a.lm == null ? 99 : a.lm) - (b.lm == null ? 99 : b.lm); });
        return {
            list: list,
            severe: list.filter(function (x) { return x.severe; }).length,
            slow: list.filter(function (x) { return x.slow; }).length,
            overdue: list.filter(function (x) { return x.overdue; }).length,
        };
    }, [submissions, enrolledByEntity, childStatus, todayStr, flwNameByUsername]);
    var [showHighRisk, setShowHighRisk] = React.useState(false);

    function tabBtn(id, label) {
        var active = activeTab === id;
        return (
            <button
                key={id}
                onClick={function () { setActiveTab(id); }}
                style={{ whiteSpace: 'nowrap', flexShrink: 0 }}
                className={"px-3 py-2 text-sm font-medium rounded-t-lg border-b-2 " +
                    (active ? "border-indigo-600 text-indigo-700 bg-white" : "border-transparent text-gray-500 hover:text-gray-700")}
            >{label}</button>
        );
    }

    function communityBtn(id, label) {
        var active = community === id;
        return (
            <button
                key={id}
                onClick={function () { setCommunity(id); setSelectedFlw(''); setSelectedChildId(null); }}
                className={"px-3 py-1.5 text-xs font-medium rounded-full border " +
                    (active ? "bg-indigo-600 text-white border-indigo-600" : "bg-white text-gray-600 border-gray-300 hover:bg-gray-50")}
            >{label}</button>
        );
    }

    function sexBtn(id, label) {
        var active = sexFilter === id;
        return (
            <button
                key={id}
                onClick={function () { setSexFilter(id); setSelectedChildId(null); }}
                className={"px-3 py-1.5 text-xs font-medium rounded-full border " +
                    (active ? "bg-indigo-600 text-white border-indigo-600" : "bg-white text-gray-600 border-gray-300 hover:bg-gray-50")}
            >{label}</button>
        );
    }

    // Tap or click a label to see how it is counted.
    function DefLabel(props) {
        return (
            <span
                className="cursor-pointer hover:underline decoration-dotted underline-offset-2"
                onClick={function () { setOpenDef(props.defKey); }}
            >{props.children}</span>
        );
    }

    function grid(min) {
        return { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(' + min + 'px, 1fr))', gap: '0.75rem' };
    }

    // Rate tile against a Sphere standard: green when met, red when not.
    // Colour a figure by the framework's green and red lines (amber in between).
    function ragHigher(v, band, n) {
        if (v == null || (n != null && n < MIN_SAMPLE)) return 'gray';
        return v >= band.green ? 'green' : v < band.red ? 'red' : 'amber';
    }
    function ragLower(v, band, n) {
        if (v == null || (n != null && n < MIN_SAMPLE)) return 'gray';
        return v < band.green ? 'green' : v > band.red ? 'red' : 'amber';
    }
    function ragBand(v, band) {
        if (v == null) return 'gray';
        return v >= band.gLo && v <= band.gHi ? 'green' : (v < band.rLo || v > band.rHi) ? 'red' : 'amber';
    }

    var STATUS_LABEL = {
        active: ['In treatment', 'green'], referred_pending: ['Referred', 'amber'], recovered: ['Recovered', 'blue'],
        deceased: ['Died', 'red'], default: ['Defaulted', 'gray'], non_response: ['Non-response', 'purple'], lost_for_follow_up: ['Lost to follow-up', 'gray'],
    };

    var sc = statusCounts.tot;
    var SMALL_SAMPLE = 30;

    return (
        <div className="space-y-4" style={{ maxWidth: '100%', overflowX: 'hidden' }}>
            {openDef && DEF[openDef] && (
                <div
                    className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
                    onClick={function () { setOpenDef(null); }}
                >
                    <div
                        className="bg-white rounded-lg shadow-xl max-w-md w-full p-5"
                        onClick={function (e) { e.stopPropagation(); }}
                    >
                        <div className="flex items-start justify-between mb-3">
                            <h3 className="text-base font-semibold text-gray-900">{DEF[openDef].label}</h3>
                            <button
                                onClick={function () { setOpenDef(null); }}
                                className="text-gray-400 hover:text-gray-600 text-xl leading-none px-1"
                            >×</button>
                        </div>
                        <p className="text-sm text-gray-700 mb-3">{DEF[openDef].text}</p>
                        {DEF[openDef].calc && (
                            <div className="text-xs text-gray-500 bg-gray-50 border border-gray-200 rounded px-3 py-2">
                                How it is counted: {DEF[openDef].calc}
                            </div>
                        )}
                    </div>
                </div>
            )}

            <div className="bg-white rounded-xl border border-gray-200 p-4">
                <h1 className="text-xl font-bold text-gray-900">{definition.name}</h1>
                <p className="text-sm text-gray-600 mt-1">
                    How the programme is doing: enrolment against the target, treatment results, and each FLW's work.
                </p>
                <p className="text-xs text-gray-500 mt-1">
                    Since the programme started. Counts every submitted visit, including the few that were rejected or over the payment limit. Figures update each time you open the page.
                    Tap any underlined label to see how it is counted.
                    {view.isCompleted && <span> Viewing a saved copy as of {view.asOf}.</span>}
                </p>
                <div className="mt-3 flex gap-2 flex-wrap">
                    {SUPERVISOR_FILTERS.length > 0 && <span className="text-xs text-gray-500">Supervisor:</span>}
                    {SUPERVISOR_FILTERS.map(function (f) { return communityBtn(f.id, f.label); })}
                    {SUPERVISOR_FILTERS.length > 0 && <span className="text-xs text-gray-500" style={{ flexBasis: '100%', height: 0 }}></span>}
                    {SUPERVISOR_FILTERS.length > 0 && <span className="text-xs text-gray-500">Community:</span>}
                    {communityBtn('all', SUPERVISOR_FILTERS.length > 0 ? 'All' : 'All communities')}
                    {COMMUNITY_FILTERS.map(function (f) { return communityBtn(f.id, f.label); })}
                </div>
                <div className="mt-2 flex gap-2 flex-wrap items-center">
                    <span className="text-xs text-gray-500">Gender:</span>
                    {sexBtn('all', 'All')}
                    {sexBtn('girls', 'Girls')}
                    {sexBtn('boys', 'Boys')}
                </div>
                {sexOn && (
                    <p className="text-xs text-amber-700 mt-2">
                        Showing enrolled {sexLabel} only. The figures about enrolled children (enrolled, in treatment, referred, exits, visits on time) follow this filter.
                        Screenings can't be split by gender, because most of them don't record the child, so those figures show a dash. Each FLW's visit counts, MUAC photos, stock and observations are not split by gender.
                    </p>
                )}
            </div>

            <div className="flex gap-1 border-b border-gray-200" style={{ overflowX: 'auto', WebkitOverflowScrolling: 'touch' }}>
                {tabBtn('dashboard', 'Overview')}
                {tabBtn('supervision', 'Supervision')}
                {tabBtn('ops', 'FLWs')}
                {tabBtn('clinical', 'Clinical')}
                {tabBtn('commodities', 'Commodities')}
                {tabBtn('trends', 'Week by week')}
                {tabBtn('stock', 'RUTF stock planning')}
                {tabBtn('map', 'Screening map')}
            </div>

            {/* ---------------- Overview: four questions ---------------- */}
            <div style={{ display: activeTab === 'dashboard' ? 'block' : 'none' }} className="space-y-4">
                {periodBar('The period changes the screening, enrolment, visit, exit and referral figures. Figures marked "now" always show today.')}

                <h2 className="text-lg font-semibold text-gray-900 px-1">1. Are we on track?</h2>
                <div className="bg-white rounded-xl border border-gray-200 p-4">
                    <div className="flex items-baseline justify-between flex-wrap gap-2 mb-2">
                        <h2 className="text-lg font-semibold text-gray-900"><DefLabel defKey="samTarget">Enrolment progress</DefLabel></h2>
                        <div className="text-sm text-gray-600">
                            <span className="font-semibold">{enrolledTotal}</span> enrolled · {rampToday} expected by today
                            {' '}<Badge color={rampStatus[1]}>{rampStatus[0]}</Badge>
                        </div>
                    </div>
                    <div className="relative w-full bg-gray-100 rounded-full h-4 overflow-hidden">
                        <div className="h-4 rounded-full" style={{
                            width: Math.max(samProgressPct, enrolledTotal > 0 ? 1.5 : 0) + '%',
                            background: '#a5b4fc',
                        }}></div>
                        <div className="absolute top-0 bottom-0 border-l-2 border-dashed border-gray-600"
                            style={{ left: Math.min(100, (rampToday / ENROL_TARGET) * 100) + '%' }} title="Expected by today"></div>
                    </div>
                    <div className="mt-2 text-xs text-gray-500">
                        The bar runs to the phases 1 and 2 target of {ENROL_TARGET} children by 28 Feb 2027 ({milestone.met ? 'reached' : milestone.gap + ' to go'}).
                        The dashed line is where the M&amp;E framework's enrolment ramp expects us to be today.
                        {' '}The target rises to {PHASE3_TARGET.toLocaleString()} children by 31 Aug 2027 (phase 3).
                    </div>
                </div>

                <div style={grid(140)}>
                    <Kpi label={<DefLabel defKey="screened">Children screened</DefLabel>} value={sexOn ? '—' : periodStats.screened} subtitle={sexOn ? "can't be split by gender" : range.label} />
                    <Kpi label={<DefLabel defKey="samIdentified">SAM identified</DefLabel>} value={sexOn ? '—' : periodStats.sam}
                        subtitle={sexOn ? "can't be split by gender" : (periodStats.screened ? fmtPct((periodStats.sam / periodStats.screened) * 100) + ' of screened · ' : '') + range.label} />
                    <Kpi label={<DefLabel defKey="enrolled">{period === 'all' ? 'Enrolled to date' : 'New enrolments'}</DefLabel>} value={periodStats.enrolled} color="green" subtitle={range.label} />
                    <Kpi label={<DefLabel defKey="inTreatment">In treatment</DefLabel>} value={sc.active} color="green" subtitle={'now' + (notSeenInTreatment ? ' · ' + notSeenInTreatment + ' not seen in 4+ weeks' : '')} />
                </div>
                {period !== 'all' && (
                    <div className="bg-white rounded-xl border border-gray-200 p-4">
                        <div className="text-sm font-semibold text-gray-700">Visits due {range.label}</div>
                        <div className="text-xs text-gray-500 mb-3">
                            Each visit an FLW scheduled for a date in this period. On time means within {OVERDUE_DAYS} days of that date. A referral visit recorded only in HQ counts as the visit, and a child at a facility after a referral has no visit due until they come back. {periodStats.followups} follow-up visits were done {range.label} in all.
                        </div>
                        <div style={grid(120)}>
                            <Kpi small={true} label="Due" value={periodStats.due} />
                            <Kpi small={true} color="green" label="On time" value={periodStats.onTime} subtitle={periodStats.due ? fmtPct((periodStats.onTime / periodStats.due) * 100) : null} />
                            <Kpi small={true} color={periodStats.late ? 'amber' : 'gray'} label="Late" value={periodStats.late} />
                            <Kpi small={true} color={periodStats.missed ? 'red' : 'gray'} label="Missed so far" value={periodStats.missed} />
                            <Kpi small={true} label="Not yet due" value={periodStats.pending} subtitle={'within ' + OVERDUE_DAYS + ' days'} />
                        </div>
                    </div>
                )}

                <h2 className="text-lg font-semibold text-gray-900 px-1 pt-2">2. Will we have enough RUTF?</h2>
                <div className="bg-white rounded-xl border border-gray-200 p-4 space-y-3">
                    {stockView('headline', 'manager')}
                    <button className="text-sm text-indigo-700 underline" onClick={function () { setShowProgStock(!showProgStock); }}>
                        {showProgStock ? 'Hide' : 'Show'} the full programme stock: every sachet from the store to households, and sachets per child
                    </button>
                    {showProgStock && stockView('programme', 'manager')}
                </div>

                <h2 className="text-lg font-semibold text-gray-900 px-1 pt-2">3. Are children getting better?</h2>
                <div className="bg-white rounded-xl border border-gray-200 p-4">
                    <div className="text-sm font-semibold text-gray-700">Where enrolled children are now</div>
                    <div className="text-xs text-gray-500 mb-3">These add up to the {sc.enrolled} children enrolled to date.</div>
                    <div className="mb-3">{REFERRAL_NOTE}</div>
                    <div style={grid(120)}>
                        <Kpi small={true} color="green" label={<DefLabel defKey="inTreatment">In treatment</DefLabel>} value={sc.active} />
                        <Kpi small={true} color="amber" label={<DefLabel defKey="referred">Referred, not yet back</DefLabel>} value={sc.referred_pending} />
                        <Kpi small={true} color="blue" label={<DefLabel defKey="recovered">Recovered</DefLabel>} value={sc.recovered} />
                        <Kpi small={true} color={sc.deceased > 0 ? 'red' : 'gray'} label={<DefLabel defKey="died">Died</DefLabel>} value={sc.deceased} />
                        <Kpi small={true} label={<DefLabel defKey="defaulted">Defaulted</DefLabel>} value={sc.default} />
                        <Kpi small={true} label={<DefLabel defKey="lostToFollowup">Lost to follow-up</DefLabel>} value={sc.lost_for_follow_up} />
                        <Kpi small={true} color="purple" label={<DefLabel defKey="nonResponse">Non-response</DefLabel>} value={sc.non_response} />
                    </div>
                </div>

                <div className="bg-white rounded-xl border border-gray-200 p-4">
                    <div className="flex items-center justify-between flex-wrap gap-2 mb-1">
                        <div className="text-sm font-semibold text-gray-700">Treatment results {range.label}</div>
                        <DefLabel defKey="reachedOutcome"><span className="text-xs text-gray-500">{periodStats.reached} children finished treatment {range.label}</span></DefLabel>
                    </div>
                    <div className="text-xs text-gray-500 mb-3">
                        Coloured by the M&amp;E framework's green and red lines, with amber in between. Rates are not coloured until at least {MIN_SAMPLE} children have finished treatment in the period.
                    </div>
                    {periodStats.reached > 0 && periodStats.reached < SMALL_SAMPLE && (
                        <div className="mb-3 text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded px-3 py-2">
                            Only {periodStats.reached} children finished treatment {range.label}, so these rates will change a lot as more children finish.
                        </div>
                    )}
                    <div style={grid(140)}>
                        <Kpi label={<DefLabel defKey="recoveryRate">Recovery rate</DefLabel>} value={fmtPct(periodStats.recovery)}
                            color={ragHigher(periodStats.recovery, BANDS.recovery, periodStats.reached)}
                            subtitle={'Green ' + BANDS.recovery.green + '%+, red below ' + BANDS.recovery.red + '% · ' + periodStats.exits.recovered + ' recovered'} />
                        <Kpi label={<DefLabel defKey="mortalityRate">Death rate</DefLabel>} value={fmtPct(periodStats.death)}
                            color={ragLower(periodStats.death, BANDS.death, periodStats.reached)}
                            subtitle={'Green below ' + BANDS.death.green + '%, red above ' + BANDS.death.red + '% · ' + periodStats.exits.deceased + ' died'} />
                        <Kpi label={<DefLabel defKey="defaultRate">Default rate</DefLabel>} value={fmtPct(periodStats.defaultRate)}
                            color={ragLower(periodStats.defaultRate, BANDS.default, periodStats.reached)}
                            subtitle={'Green below ' + BANDS.default.green + '%, red above ' + BANDS.default.red + '% · ' + periodStats.exits.default + ' defaulted'} />
                        <Kpi label={<DefLabel defKey="nonResponseRateSuite">Non-response rate</DefLabel>} value={fmtPct(periodStats.nonResponse)}
                            subtitle={periodStats.exits.non_response + ' non-response'} />
                    </div>
                    {period === 'all' && (
                    <div>{(outcomeRates.byBand.severe.reached > 0 || outcomeRates.byBand.moderate.reached > 0) && (
                        <div className="mt-4 overflow-x-auto">
                            <div className="text-xs font-semibold text-gray-600 mb-1">By MUAC at enrolment</div>
                            <table className="min-w-full text-xs">
                                <thead>
                                    <tr className="text-gray-500 uppercase">
                                        <th className="text-left py-1 pr-4">MUAC at enrolment</th>
                                        <th className="text-right py-1 px-3">Finished</th>
                                        <th className="text-right py-1 px-3">Recovered</th>
                                        <th className="text-right py-1 px-3">Died</th>
                                        <th className="text-right py-1 px-3">Defaulted</th>
                                        <th className="text-right py-1 px-3">Non-resp.</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {['severe', 'moderate'].map(function (band) {
                                        var d = outcomeRates.byBand[band];
                                        function bp(n) { return d.reached > 0 ? (n / d.reached * 100).toFixed(0) + '%' : '—'; }
                                        return (
                                            <tr key={band} className="border-t border-gray-100">
                                                <td className="py-1.5 pr-4 text-gray-700">{band === 'severe' ? 'Under 10 cm' : '10 to 11.4 cm'}</td>
                                                <td className="py-1.5 px-3 text-right">{d.reached}</td>
                                                <td className="py-1.5 px-3 text-right">{bp(d.recovered)}</td>
                                                <td className="py-1.5 px-3 text-right">{bp(d.deceased)}</td>
                                                <td className="py-1.5 px-3 text-right">{bp(d.default)}</td>
                                                <td className="py-1.5 px-3 text-right">{bp(d.non_response)}</td>
                                            </tr>
                                        );
                                    })}
                                </tbody>
                            </table>
                        </div>
                    )}</div>
                    )}
                </div>

                <h2 className="text-lg font-semibold text-gray-900 px-1 pt-2">4. What needs attention now?</h2>
                <div style={grid(150)}>
                    <GoTile tab="supervision" where="Supervision" label="Needs a nurse" value={supervision.tot.open}
                        color={supervision.tot.open > 0 ? 'red' : 'gray'} subtitle={supervision.tot.done + ' followed up'} />
                    <GoTile tab="supervision" where="Supervision" label="Danger sign, not followed up" value={supervision.tot.dangerOpen}
                        color={supervision.tot.dangerOpen > 0 ? 'red' : 'gray'} />
                    <GoTile tab="ops" where="FLWs" label={'Overdue for a visit'} value={sc.overdue}
                        color={sc.overdue > 0 ? 'red' : 'gray'} subtitle={OVERDUE_DAYS + '+ days late'} />
                    <GoTile tab="ops" where="FLWs" label="Visit 7+ days overdue" value={sc.atRisk}
                        color={sc.atRisk > 0 ? 'red' : 'gray'} subtitle={AT_RISK_DAYS + '+ days past their visit'} />
                    <GoTile tab="supervision" where="Supervision" label="Measurements that look wrong" value={supervision.tot.toCheck}
                        color={supervision.tot.toCheck > 0 ? 'amber' : 'gray'} subtitle={supervision.tot.checked + ' checked'} />
                    <GoTile tab="clinical" where="Clinical" label="Highest-risk children" value={highRisk.list.length}
                        color={highRisk.list.length > 0 ? 'amber' : 'gray'}
                        subtitle={highRisk.severe + ' enrolled under ' + HIGH_RISK.severeMuac + ' cm · ' + highRisk.slow + ' still under ' + HIGH_RISK.slowMuac + ' cm after 3+ weeks'} />
                    <GoTile tab="supervision" where="Supervision" label="FLWs not observed this month" value={observations.notObservedThisMonth}
                        color={observations.notObservedThisMonth > 0 ? 'red' : 'gray'} subtitle={'by a supervisor with the checklist · ' + observations.thisMonth.length + ' observations this month'} />
                    <GoTile tab="stock" sub="weekly" where="RUTF stock planning" label="FLWs who may run short of RUTF this week" value={stockShort.loaded ? stockShort.n : '—'}
                        color={stockShort.n > 0 ? 'amber' : 'gray'} subtitle="phone balance below 14 sachets per child due by Sunday" />
                </div>

                <h2 className="text-lg font-semibold text-gray-900 px-1 pt-2">5. Referrals {range.label}</h2>
                <div className="bg-white rounded-xl border border-gray-200 p-4">
                    <div className="mb-3">{REFERRAL_NOTE}</div>
                    <div style={grid(150)}>
                        <Kpi small={true} color="amber" label={<DefLabel defKey="referredAtScreening">At Screening</DefLabel>} value={sexOn ? '—' : periodStats.refScreening}
                            subtitle={sexOn ? "can't be split by gender" : period === 'all' ? (referralTotals.count_needs_referral_screening + ' for danger signs, ' + referralTotals.count_chc_referral_screening + ' from a health check') : range.label} />
                        <Kpi small={true} color="amber" label={<DefLabel defKey="referredEver">During treatment</DefLabel>} value={periodStats.refTreat}
                            subtitle={sc.referred_pending + ' not yet back (now)'} />
                        {period === 'all' && (
                            <Kpi small={true} color="amber" label={<DefLabel defKey="referredAtCheckin">At 3-month check-in</DefLabel>} value={referralTotals.count_relapse_postvisit_refer}
                                subtitle={referralTotals.count_checkin_3mo + ' check-ins so far'} />
                        )}
                    </div>
                </div>
            </div>

            {/* ---------------- FLWs ---------------- */}
            <div style={{ display: activeTab === 'ops' ? 'block' : 'none' }} className="space-y-4">
                <div style={grid(150)}>
                    <Kpi label={<DefLabel defKey="ind43">Children in treatment per FLW</DefLabel>} value={fmtNum(ops.meanCaseload, 1)} color={ragBand(ops.meanCaseload, BANDS.caseload)}
                        subtitle={'Green ' + BANDS.caseload.gLo + ' to ' + BANDS.caseload.gHi + ', red below ' + BANDS.caseload.rLo + ' or above ' + BANDS.caseload.rHi + ' · ' + ops.tot.active + ' children, ' + ops.tot.flws + ' FLWs'} />
                    <Kpi label={<DefLabel defKey="ind44">Visits per FLW working day</DefLabel>} value={fmtNum(ops.perDay, 1)} color="blue" />
                    <Kpi label={<DefLabel defKey="ind15">Enrolments per 100 screenings</DefLabel>} value={fmtNum(ops.per100, 1)} color={ragBand(ops.per100, BANDS.chc)}
                        subtitle={'Green 4 to 14, red below 3 or above 16 · ' + ops.tot.enrolled + ' enrolled, ' + ops.tot.chc + ' screenings marked as a CHC'} />
                    <Kpi label={<DefLabel defKey="ind51">SAM children enrolled</DefLabel>} value={fmtPct(ops.pctEnrolled)} color="green"
                        subtitle={ops.tot.enrolled + ' of ' + ops.tot.sam + ' identified with a MUAC'} />
                    <Kpi label={<DefLabel defKey="ind07">Visits 6–8 days apart</DefLabel>} value={fmtPct(ops.pctWindow)} color={ragHigher(ops.pctWindow, BANDS.window, ops.tot.intervals)}
                        subtitle={'Green 85%+, red below 70% · ' + (ops.tot.intervals ? (ops.tot.inWindow + ' of ' + ops.tot.intervals + ' gaps') : 'no follow-up visits yet')} />
                    <Kpi label={<DefLabel defKey="ind45">Km per working day</DefLabel>} value={fmtNum(travel.meanKm, 1)} color="blue"
                        subtitle="Straight line, a minimum" />
                </div>

                {totals.zero_visit_flws > 0 && (
                    <div className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded px-3 py-2">
                        {totals.zero_visit_flws} FLW{totals.zero_visit_flws === 1 ? ' has' : 's have'} no approved visits yet. Their visits may be waiting for review, or they may not have started.
                    </div>
                )}

                <div className="bg-white rounded-xl border border-gray-200 p-3 flex flex-wrap gap-2 items-center">
                    <input
                        type="text"
                        value={search}
                        onChange={function (e) { setSearch(e.target.value); }}
                        placeholder="Search FLW..."
                        className="flex-1 border border-gray-300 rounded px-3 py-2 text-sm"
                        style={{ minWidth: '140px' }}
                    />
                    <select value={sortBy} onChange={function (e) { setSortBy(e.target.value); }}
                        className="border border-gray-300 rounded px-3 py-2 text-sm">
                        <option value="name">Sort: Name</option>
                        <option value="overdue">Sort: Most overdue</option>
                        <option value="sam">Sort: Most enrolled</option>
                        <option value="visits">Sort: Most visits</option>
                        <option value="screened">Sort: Most screened</option>
                    </select>
                    <span className="text-xs text-gray-500">{displayed.length} of {merged.length} FLWs</span>
                </div>

                <div className="bg-white rounded-xl border border-gray-200">
                    <div className="px-4 py-3 border-b border-gray-100">
                        <h2 className="text-lg font-semibold text-gray-900">Caseload by FLW</h2>
                        <p className="text-xs text-gray-500 mt-1">Children are credited to the FLW who enrolled them.</p>
                    </div>
                    {isMobile ? (
                        <div className="divide-y divide-gray-100">
                            {displayed.map(function (f) {
                                return (
                                    <div key={f.username + '-' + f.opportunity_id} className={"px-4 py-3 " + (f.approved_visits === 0 ? "bg-amber-50" : "")}>
                                        <div className="flex items-center justify-between gap-2 flex-wrap">
                                            <span className="font-medium text-gray-900">{f.name}</span>
                                            {f.overdue > 0 && <Badge color="red">{f.overdue} overdue</Badge>}
                                            {f.atRisk > 0 && <Badge color="red">{f.atRisk} 7+ days overdue</Badge>}
                                        </div>
                                        <div className="text-xs text-gray-500">{f.community || 'No community'} · last visit {f.last_visit_date || '—'}</div>
                                        <div className="mt-2 text-xs text-gray-700" style={grid(90)}>
                                            <span>Screened <b>{f.count_children_screened}</b></span>
                                            <span>Enrolled <b>{f.enrolled}</b></span>
                                            <span>In treatment <Badge color={ragBand(f.in_treatment, BANDS.caseload)}>{f.in_treatment}</Badge></span>
                                            <span>Recovered <b>{f.recovered}</b></span>
                                            <span>Referred <b>{f.referred_pending}</b></span>
                                            <span>Died <b>{f.died}</b></span>
                                            <span>Defaulted <b>{f.defaulted + f.lost}</b></span>
                                            <span>MUAC photo <b>{fmtPct(f.pct_muac_with_photo)}</b></span>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    ) : (
                        <div className="overflow-x-auto">
                            <table className="min-w-full divide-y divide-gray-200 text-sm">
                                <thead className="bg-gray-50">
                                    <tr>
                                        <th className="px-3 py-2 text-left text-xs font-medium text-gray-500 uppercase">FLW</th>
                                        <th className="px-3 py-2 text-left text-xs font-medium text-gray-500 uppercase">Community</th>
                                        <th className="px-3 py-2 text-right text-xs font-medium text-gray-500 uppercase"><DefLabel defKey="screened">Screened</DefLabel></th>
                                        <th className="px-3 py-2 text-right text-xs font-medium text-gray-500 uppercase"><DefLabel defKey="enrolled">Enrolled</DefLabel></th>
                                        <th className="px-3 py-2 text-right text-xs font-medium text-gray-500 uppercase"><DefLabel defKey="inTreatment">In treatment</DefLabel></th>
                                        <th className="px-3 py-2 text-right text-xs font-medium text-gray-500 uppercase"><DefLabel defKey="overdue">Overdue</DefLabel></th>
                                        <th className="px-3 py-2 text-right text-xs font-medium text-gray-500 uppercase"><DefLabel defKey="atRisk">7+ days overdue</DefLabel></th>
                                        <th className="px-3 py-2 text-right text-xs font-medium text-gray-500 uppercase"><DefLabel defKey="referred">Referred</DefLabel></th>
                                        <th className="px-3 py-2 text-right text-xs font-medium text-gray-500 uppercase"><DefLabel defKey="recovered">Recovered</DefLabel></th>
                                        <th className="px-3 py-2 text-right text-xs font-medium text-gray-500 uppercase"><DefLabel defKey="died">Died</DefLabel></th>
                                        <th className="px-3 py-2 text-right text-xs font-medium text-gray-500 uppercase"><DefLabel defKey="defaulted">Defaulted</DefLabel></th>
                                        <th className="px-3 py-2 text-right text-xs font-medium text-gray-500 uppercase"><DefLabel defKey="lostToFollowup">Lost</DefLabel></th>
                                        <th className="px-3 py-2 text-right text-xs font-medium text-gray-500 uppercase"><DefLabel defKey="nonResponse">Non-resp.</DefLabel></th>
                                        <th className="px-3 py-2 text-right text-xs font-medium text-gray-500 uppercase"><DefLabel defKey="sachets">Sachets</DefLabel></th>
                                        <th className="px-3 py-2 text-right text-xs font-medium text-gray-500 uppercase"><DefLabel defKey="pctMuacPhoto">MUAC photo</DefLabel></th>
                                        <th className="px-3 py-2 text-left text-xs font-medium text-gray-500 uppercase">Last visit</th>
                                    </tr>
                                </thead>
                                <tbody className="bg-white divide-y divide-gray-200">
                                    {displayed.map(function (f) {
                                        return (
                                            <tr key={f.username + '-' + f.opportunity_id} className={f.approved_visits === 0 ? "bg-amber-50" : "hover:bg-gray-50"}>
                                                <td className="px-3 py-2 font-medium text-gray-900">{f.name}</td>
                                                <td className="px-3 py-2 text-gray-600">{f.community || '—'}</td>
                                                <td className="px-3 py-2 text-right">{f.count_children_screened}</td>
                                                <td className="px-3 py-2 text-right">{f.enrolled}</td>
                                                <td className="px-3 py-2 text-right"><Badge color={ragBand(f.in_treatment, BANDS.caseload)}>{f.in_treatment}</Badge></td>
                                                <td className="px-3 py-2 text-right">{f.overdue > 0 ? <Badge color="red">{f.overdue}</Badge> : 0}</td>
                                                <td className="px-3 py-2 text-right">{f.atRisk > 0 ? <Badge color="red">{f.atRisk}</Badge> : 0}</td>
                                                <td className="px-3 py-2 text-right">{f.referred_pending}</td>
                                                <td className="px-3 py-2 text-right">{f.recovered}</td>
                                                <td className="px-3 py-2 text-right">{f.died}</td>
                                                <td className="px-3 py-2 text-right">{f.defaulted}</td>
                                                <td className="px-3 py-2 text-right">{f.lost}</td>
                                                <td className="px-3 py-2 text-right">{f.non_response}</td>
                                                <td className="px-3 py-2 text-right">{f.sum_rutf_sachets_dispensed}</td>
                                                <td className="px-3 py-2 text-right">{fmtPct(f.pct_muac_with_photo)}</td>
                                                <td className="px-3 py-2 text-gray-600">{f.last_visit_date || '—'}</td>
                                            </tr>
                                        );
                                    })}
                                </tbody>
                            </table>
                        </div>
                    )}
                    {displayed.length === 0 && (
                        <div className="px-4 py-12 text-center text-sm text-gray-500">No FLWs match.</div>
                    )}
                </div>

                <div className="bg-white rounded-xl border border-gray-200">
                    <div className="px-4 py-3 border-b border-gray-100">
                        <h2 className="text-lg font-semibold text-gray-900">Work rate by FLW</h2>
                    </div>
                    <div className="overflow-x-auto">
                        <table className="min-w-full divide-y divide-gray-200 text-sm">
                            <thead className="bg-gray-50">
                                <tr>
                                    <th className="px-3 py-2 text-left text-xs font-medium text-gray-500 uppercase">FLW</th>
                                    <th className="px-3 py-2 text-right text-xs font-medium text-gray-500 uppercase">Visits</th>
                                    <th className="px-3 py-2 text-right text-xs font-medium text-gray-500 uppercase">Days worked</th>
                                    <th className="px-3 py-2 text-right text-xs font-medium text-gray-500 uppercase"><DefLabel defKey="ind44">Per day</DefLabel></th>
                                    <th className="px-3 py-2 text-right text-xs font-medium text-gray-500 uppercase"><DefLabel defKey="ind15">Enrol. / 100 CHC</DefLabel></th>
                                    <th className="px-3 py-2 text-right text-xs font-medium text-gray-500 uppercase"><DefLabel defKey="ind51">% SAM enrolled</DefLabel></th>
                                    <th className="px-3 py-2 text-right text-xs font-medium text-gray-500 uppercase"><DefLabel defKey="ind07">6–8 days apart</DefLabel></th>
                                    <th className="px-3 py-2 text-right text-xs font-medium text-gray-500 uppercase"><DefLabel defKey="ind45">Km / day</DefLabel></th>
                                </tr>
                            </thead>
                            <tbody className="bg-white divide-y divide-gray-200">
                                {ops.list.map(function (f) {
                                    return (
                                        <tr key={f.username} className="hover:bg-gray-50">
                                            <td className="px-3 py-2 font-medium text-gray-900">{f.name}</td>
                                            <td className="px-3 py-2 text-right">{f.submissions}</td>
                                            <td className="px-3 py-2 text-right">{f.activeDays}</td>
                                            <td className="px-3 py-2 text-right">{fmtNum(f.perDay, 1)}</td>
                                            <td className="px-3 py-2 text-right">{fmtNum(f.per100, 1)}</td>
                                            <td className="px-3 py-2 text-right">{fmtPct(f.pctEnrolled)}</td>
                                            <td className="px-3 py-2 text-right">{f.intervals ? fmtPct(f.pctWindow) : '—'}</td>
                                            <td className="px-3 py-2 text-right">{fmtNum(travel.meanByFlw[f.username], 1)}</td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>
                    {ops.list.length === 0 && (
                        <div className="px-4 py-12 text-center text-sm text-gray-500">No FLW activity yet.</div>
                    )}
                    {isMobile && <div className="px-4 py-2 text-xs text-gray-400 border-t border-gray-100">Swipe the table sideways to see every column.</div>}
                </div>
            </div>

            {/* ---------------- FLWs: each FLW's children ---------------- */}
            <div style={{ display: activeTab === 'ops' ? 'block' : 'none' }} className="space-y-4 mt-4">
                {missedVisits.totalOverdue > 0 && (
                    <div className="bg-amber-50 border border-amber-200 rounded-lg px-4 py-3 text-sm text-amber-800">
                        <strong>{missedVisits.totalOverdue} child{missedVisits.totalOverdue === 1 ? '' : 'ren'}</strong> overdue for a visit
                        ({OVERDUE_DAYS}+ days late), across {missedVisits.flwsAffected} FLW{missedVisits.flwsAffected === 1 ? '' : 's'}.
                        FLWs with the most overdue children are listed first.
                    </div>
                )}
                {dataQuality.count > 0 && (
                    <div className="bg-purple-50 border border-purple-200 rounded-lg px-4 py-3 text-sm text-purple-800">
                        {dataQuality.count} child{dataQuality.count === 1 ? ' has' : 'ren have'} been screened more than once. Check with the FLW that this is the same child:
                        <ul className="mt-2 ml-6 list-disc space-y-0.5">
                            {dataQuality.children.map(function (c) {
                                return <li key={c.entityId}>{c.displayName} ({c.screeningSubmissionCount} screenings)</li>;
                            })}
                        </ul>
                    </div>
                )}
                <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
                    <div className="px-4 py-3 border-b border-gray-100">
                        <h2 className="text-lg font-semibold text-gray-900">Each FLW's children</h2>
                        <p className="text-xs text-gray-500 mt-1">
                            Tap an FLW to see their children. Tap a child to see their MUAC and weight over time.
                        </p>
                    </div>
                    <div className="divide-y divide-gray-100">
                        {flwOptions.map(function (f) {
                            var flwExpanded = selectedFlw === f.username;
                            return (
                                <div key={f.username}>
                                    <button
                                        onClick={function () { toggleFlw(f.username); }}
                                        className="w-full flex items-center justify-between flex-wrap gap-2 px-4 py-3 text-left hover:bg-gray-50"
                                    >
                                        <span className="flex items-center gap-2">
                                            <span className="text-gray-400 text-xs w-3 inline-block">{flwExpanded ? '▾' : '▸'}</span>
                                            <span className="font-medium text-gray-900">{f.name}</span>
                                        </span>
                                        <span className="flex items-center gap-2 text-xs text-gray-500">
                                            {f.overdueCount > 0 && <Badge color="red">{f.overdueCount} overdue</Badge>}
                                            <span>{f.count} children</span>
                                        </span>
                                    </button>

                                    {flwExpanded && (
                                        <div className="bg-gray-50 px-2 py-3 space-y-2">
                                            {flwChildren.map(function (c) {
                                                var childExpanded = c.entityId === selectedChildId;
                                                var nextVisitStr = c.nextVisitDate ? String(c.nextVisitDate).slice(0, 10) : null;
                                                var cs = childStatus[c.entityId];
                                                var st = cs ? (STATUS_LABEL[cs.status] || [cs.status, 'gray']) : ['Not enrolled', 'gray'];
                                                return (
                                                    <div key={c.entityId} className={"bg-white border rounded-lg overflow-hidden " + (c.overdue ? "border-red-300" : "border-gray-200")}>
                                                        <button
                                                            onClick={function () { toggleChild(c.entityId); }}
                                                            className="w-full px-3 py-2.5 text-left hover:bg-gray-50"
                                                        >
                                                            <div className="flex items-center gap-2 flex-wrap">
                                                                <span className="text-gray-400 text-xs w-3 inline-block">{childExpanded ? '▾' : '▸'}</span>
                                                                <span className="font-medium text-gray-900" style={{ wordBreak: 'break-word' }}>{c.displayName}</span>
                                                                <Badge color={st[1]}>{st[0]}</Badge>
                                                                {cs && cs.atRisk && <Badge color="red">7+ days overdue</Badge>}
                                                                {c.overdue && <Badge color="red">overdue</Badge>}
                                                                {c.reScreened && <Badge color="purple">screened ×{c.screeningSubmissionCount}</Badge>}
                                                            </div>
                                                            <div className="flex items-center gap-3 flex-wrap text-xs text-gray-500 mt-1" style={{ paddingLeft: '1.25rem' }}>
                                                                <span>{c.visitCount} visit{c.visitCount === 1 ? '' : 's'}</span>
                                                                <span>MUAC {c.latestMuac != null ? c.latestMuac + ' cm' : '—'}</span>
                                                                <span>Next visit: {cs && cs.status === 'active' && nextVisitStr ? nextVisitStr : '—'}</span>
                                                            </div>
                                                        </button>

                                                        {childExpanded && (
                                                            <div className="border-t border-gray-100 px-3 py-3">
                                                                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                                                    <div>
                                                                        <div className="text-sm font-semibold text-gray-700 mb-2">MUAC (cm)</div>
                                                                        <div style={{ height: '200px' }}><canvas ref={caseMuacChartRef}></canvas></div>
                                                                    </div>
                                                                    <div>
                                                                        <div className="text-sm font-semibold text-gray-700 mb-2">Weight (kg)</div>
                                                                        <div style={{ height: '200px' }}><canvas ref={caseWeightChartRef}></canvas></div>
                                                                    </div>
                                                                </div>
                                                                <div className="mt-4 overflow-x-auto">
                                                                    <table className="min-w-full text-xs">
                                                                        <thead className="bg-gray-50">
                                                                            <tr>
                                                                                <th className="px-2 py-1 text-left font-semibold text-gray-500 uppercase">Date</th>
                                                                                <th className="px-2 py-1 text-left font-semibold text-gray-500 uppercase">Visit</th>
                                                                                <th className="px-2 py-1 text-right font-semibold text-gray-500 uppercase">MUAC</th>
                                                                                <th className="px-2 py-1 text-right font-semibold text-gray-500 uppercase">Weight</th>
                                                                            </tr>
                                                                        </thead>
                                                                        <tbody className="divide-y">
                                                                            {selectedChildReadings.map(function (r, i) {
                                                                                return (
                                                                                    <tr key={i}>
                                                                                        <td className="px-2 py-1 text-gray-600">{String(r.visit_date).slice(0, 10)}</td>
                                                                                        <td className="px-2 py-1 text-gray-600">{r.visitNumber}</td>
                                                                                        <td className="px-2 py-1 text-right">{r.muac_cm != null ? r.muac_cm : '—'}</td>
                                                                                        <td className="px-2 py-1 text-right">{r.weight_kg != null ? r.weight_kg : '—'}</td>
                                                                                    </tr>
                                                                                );
                                                                            })}
                                                                        </tbody>
                                                                    </table>
                                                                </div>
                                                            </div>
                                                        )}
                                                    </div>
                                                );
                                            })}
                                            {flwChildren.length === 0 && (
                                                <div className="px-2 py-4 text-center text-sm text-gray-500">No children enrolled by this FLW yet.</div>
                                            )}
                                        </div>
                                    )}
                                </div>
                            );
                        })}
                        {flwOptions.length === 0 && (
                            <div className="px-6 py-8 text-center text-sm text-gray-500">No children enrolled yet.</div>
                        )}
                    </div>
                </div>
            </div>

            {/* ---------------- Supervision ---------------- */}
            <div style={{ display: activeTab === 'supervision' ? 'block' : 'none' }} className="space-y-4">
                <div className="bg-white rounded-xl border border-gray-200 p-4">
                    <h2 className="text-lg font-semibold text-gray-900">How the nurse supervisors are following up</h2>
                    <p className="text-sm text-gray-600 mt-1">
                        Children flagged for a nurse on the supervisor dashboard, and whether a supervisor has recorded a visit, call or referral for them, or decided no follow-up was needed.
                        A follow-up counts until the child's next visit. If that visit is flagged for the same thing, the child stays followed up for {FOLLOW_HOLD_DAYS} days; a danger sign or a new kind of flag opens the child again at once.
                        {SUPERVISOR_ROSTER.length ? ' Grouped by supervisor.' : ' Grouped by community until CBI sends each supervisor\'s FLW list.'}
                    </p>
                    <a className="inline-block mt-2 text-sm text-indigo-700 underline" href={SUPERVISOR_URL} target="_blank" rel="noopener">Open the supervisor dashboard</a>
                    {supState.status === 'loading' && <div className="mt-2 text-xs text-gray-500">Reading the supervisors' follow-ups…</div>}
                    {supState.status === 'error' && (
                        <div className="mt-2 text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded px-3 py-2">
                            Could not read the supervisors' follow-ups ({supState.message}). The figures below show what is flagged, not what has been followed up.
                        </div>
                    )}
                </div>

                {periodBar('The period changes the follow-ups recorded list. The tiles show today.')}
                <div style={grid(140)}>
                    <Kpi label="Needs a nurse" value={supervision.tot.open} color={supervision.tot.open > 0 ? 'red' : 'gray'}
                        subtitle={supervision.tot.done + ' followed up'} />
                    <Kpi label="Danger sign, not followed up" value={supervision.tot.dangerOpen} color={supervision.tot.dangerOpen > 0 ? 'red' : 'gray'} />
                    <Kpi label="Longest wait (days since the flagged visit)" value={supervision.tot.open ? supervision.tot.oldest : '—'}
                        color={supervision.tot.oldest > 7 ? 'red' : supervision.tot.oldest > 3 ? 'amber' : 'gray'} />
                    <Kpi label="Visit 7+ days overdue" value={supervision.tot.atRisk} color={supervision.tot.atRisk > 0 ? 'red' : 'gray'} />
                    <Kpi label="Not found, still open in Connect" value={supervision.tot.notFound} color={supervision.tot.notFoundWeek > 0 ? 'red' : supervision.tot.notFound > 0 ? 'amber' : 'gray'}
                        subtitle={supervision.tot.notFoundWeek + ' marked a week or more ago'} />
                    <Kpi label="Measurements that look wrong" value={supervision.tot.toCheck} color={supervision.tot.toCheck > 0 ? 'amber' : 'gray'}
                        subtitle={supervision.tot.checked + ' checked'} />
                </div>

                <div className="bg-white rounded-xl border border-gray-200">
                    <div className="px-4 py-3 border-b border-gray-100">
                        <div className="font-semibold text-gray-900">By {SUPERVISOR_ROSTER.length ? 'supervisor' : 'community'}</div>
                        <details className="mt-1 text-xs text-gray-600">
                            <summary className="cursor-pointer text-indigo-700">What the columns mean</summary>
                            <div className="mt-1 space-y-1">
                                <div>
                                    <b>Needs a nurse:</b> children in treatment, or referred and not back, who have at least one of these at their latest visit, and whom no supervisor
                                    has followed up since: a danger sign; for highest-risk children only, MUAC down {MUAC_DROP_CM} cm or more since the visit before, or weight down more than {Math.round(WEIGHT_DROP_SHARE * 100)}% since
                                    the visit before, or down at two visits running; no MUAC gain since enrolment after {NOT_IMPROVING_VISITS} or more visits; or a referral {REFERRAL_CHECK_DAYS} or
                                    more days ago with no visit since.
                                </div>
                                <div><b>Followed up:</b> flagged children a supervisor has recorded as visited, called, referred or needing no follow-up, on the supervisor dashboard. A newer visit flagged for something new, or a danger sign, opens the child again; the same flag stays held for {FOLLOW_HOLD_DAYS} days after the follow-up.</div>
                                <div><b>Not found, still open:</b> children a supervisor marked "Child not found or moved" while chasing an overdue visit, with no visit since. They stay open in Connect until the FLW records them in the app as defaulted or lost to follow-up. Red when any were marked a week or more ago.</div>
                                <div><b>Danger sign waiting:</b> children needing a nurse because of a danger sign. The most urgent.</div>
                                <div><b>Longest wait:</b> days since the flagged visit, for the oldest child still needing a nurse.</div>
                                <div><b>Visit 7+ days overdue:</b> no visit recorded {AT_RISK_DAYS} or more days after the date the FLW set.</div>
                                <div><b>Measurements that look wrong / Checked:</b> impossible, unlikely or too-fast-changing MUAC and weight readings, and how many a supervisor has marked as checked.</div>
                                <div><b>FLWs outside {BANDS.caseload.rLo}–{BANDS.caseload.rHi} children:</b> FLWs with fewer than {BANDS.caseload.rLo} or more than {BANDS.caseload.rHi} children in treatment.</div>
                            </div>
                        </details>
                    </div>
                    {isMobile ? (
                        <div className="divide-y divide-gray-100">
                            {supervision.list.map(function (x) {
                                return (
                                    <div key={x.name} className="px-4 py-3" style={x.dangerOpen ? { borderLeft: '4px solid #dc2626' } : x.open ? { borderLeft: '4px solid #d97706' } : null}>
                                        <div className="flex justify-between gap-2"><span className="font-medium text-gray-900">{x.name}</span><span className="text-xs text-gray-500">{x.nFlws} FLWs</span></div>
                                        <div className="mt-2 text-xs text-gray-700" style={grid(120)}>
                                            <span>Needs a nurse <b className={x.open ? 'text-red-700' : ''}>{x.open}</b></span>
                                            <span>Followed up <b>{x.done}</b></span>
                                            <span>Danger sign waiting <b className={x.dangerOpen ? 'text-red-700' : ''}>{x.dangerOpen}</b></span>
                                            <span>Longest wait <b>{x.open ? x.oldest + ' days' : '—'}</b></span>
                                            <span>Visit 7+ days overdue <b>{x.atRisk}</b></span>
                                            <span>Not found, still open <b className={x.notFoundWeek ? 'text-red-700' : ''}>{x.notFound}</b></span>
                                            <span>To check <b className={x.toCheck ? 'text-amber-700' : ''}>{x.toCheck}</b> ({x.checked} checked)</span>
                                            <span>FLWs outside {BANDS.caseload.rLo}–{BANDS.caseload.rHi} <b>{x.outOfBand}</b></span>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    ) : (
                        <div className="overflow-x-auto">
                            <table className="min-w-full divide-y divide-gray-200 text-sm">
                                <thead className="bg-gray-50">
                                    <tr>
                                        {[SUPERVISOR_ROSTER.length ? 'Supervisor' : 'Community', 'FLWs', 'Needs a nurse', 'Followed up', 'Danger sign waiting', 'Longest wait', 'Visit 7+ days overdue', 'Not found, still open', 'Measurements that look wrong', 'Checked', 'FLWs outside ' + BANDS.caseload.rLo + '–' + BANDS.caseload.rHi + ' children'].map(function (h, i) {
                                            return <th key={h} className={"px-3 py-2 text-xs font-medium text-gray-500 uppercase " + (i === 0 ? 'text-left' : 'text-right')}>{h}</th>;
                                        })}
                                    </tr>
                                </thead>
                                <tbody className="bg-white divide-y divide-gray-200">
                                    {supervision.list.map(function (x) {
                                        return (
                                            <tr key={x.name}>
                                                <td className="px-3 py-2 font-medium text-gray-900">{x.name}</td>
                                                <td className="px-3 py-2 text-right">{x.nFlws}</td>
                                                <td className="px-3 py-2 text-right">{x.open ? <Badge color="red">{x.open}</Badge> : 0}</td>
                                                <td className="px-3 py-2 text-right">{x.done}</td>
                                                <td className="px-3 py-2 text-right">{x.dangerOpen ? <Badge color="red">{x.dangerOpen}</Badge> : 0}</td>
                                                <td className="px-3 py-2 text-right">{x.open ? x.oldest + ' days' : '—'}</td>
                                                <td className="px-3 py-2 text-right">{x.atRisk ? <Badge color="red">{x.atRisk}</Badge> : 0}</td>
                                                <td className="px-3 py-2 text-right">{x.notFound ? <Badge color={x.notFoundWeek ? 'red' : 'amber'}>{x.notFound}</Badge> : 0}</td>
                                                <td className="px-3 py-2 text-right">{x.toCheck ? <Badge color="amber">{x.toCheck}</Badge> : 0}</td>
                                                <td className="px-3 py-2 text-right">{x.checked}</td>
                                                <td className="px-3 py-2 text-right">{x.outOfBand}</td>
                                            </tr>
                                        );
                                    })}
                                </tbody>
                            </table>
                        </div>
                    )}
                </div>

                {(function () {
                    var FILTERS = [['all', 'All'], ['open', 'Not followed up'], ['open_again', 'Flagged again'], ['chase', 'Chasing an overdue visit'], ['followed', 'Followed up']];
                    var counts = { all: caseRows.length };
                    caseRows.forEach(function (x) { counts[x.status] = (counts[x.status] || 0) + 1; });
                    var shown = caseRows.filter(function (x) { return caseFilter === 'all' || x.status === caseFilter; });
                    var LABEL = { open: 'Not followed up', open_again: 'Flagged again', followed: 'Followed up' };
                    var COLOR = { open: 'red', open_again: 'amber', chase: 'amber', followed: 'green' };
                    var PREFIX = { open_again: 'Earlier follow-up', chase: 'Chase', followed: 'Follow-up' };
                    return (
                        <div className="bg-white rounded-xl border border-gray-200">
                            <div className="px-4 py-3 border-b border-gray-100">
                                <div className="font-semibold text-gray-900">Status of each case</div>
                                <div className="text-xs text-gray-500">
                                    Every child a supervisor has to deal with, and what they recorded for each: the action, the date, and their note (concerns, what they observed, what they did).
                                    Not followed up and flagged again come first, danger signs on top.
                                </div>
                                <div className="mt-2 flex gap-2 flex-wrap">
                                    {FILTERS.map(function (f) {
                                        var on = caseFilter === f[0];
                                        return (
                                            <button key={f[0]} onClick={function () { setCaseFilter(f[0]); }}
                                                className={"px-3 py-1.5 text-xs font-medium rounded-full border " + (on ? "bg-indigo-600 text-white border-indigo-600" : "bg-white text-gray-600 border-gray-300")}>{f[1] + ' (' + (counts[f[0]] || 0) + ')'}</button>
                                        );
                                    })}
                                </div>
                            </div>
                            {shown.length === 0 ? (
                                <div className="px-4 py-6 text-center text-sm text-gray-500">No cases in this list.</div>
                            ) : (
                                <div className="divide-y divide-gray-100">
                                    {shown.slice(0, 150).map(function (x) {
                                        return (
                                            <div key={x.key} className="px-4 py-2 text-sm" style={x.danger ? { borderLeft: '4px solid #dc2626' } : null}>
                                                <div className="flex gap-2 flex-wrap items-center">
                                                    <Badge color={COLOR[x.status]}>{x.status === 'chase' ? x.rec.action : LABEL[x.status]}</Badge>
                                                    <span className="font-medium text-gray-900" style={{ wordBreak: 'break-word' }}>{x.entity}</span>
                                                    {x.flags.map(function (f) { return <Badge key={f} color="red">{f}</Badge>; })}
                                                </div>
                                                <div className="text-xs text-gray-500">
                                                    {x.group} · FLW {flwNameByUsername[x.username] || x.username}{x.day ? ' · last visit ' + x.day : ''}{x.waiting != null ? ' · waiting ' + x.waiting + ' days' : ''}
                                                </div>
                                                {x.rec && x.rec.on && (
                                                    <div className="text-xs text-gray-700 mt-0.5" style={{ wordBreak: 'break-word' }}>
                                                        {x.status === 'chase' ? 'Marked on ' + x.rec.on : (PREFIX[x.status] || 'Recorded') + ': ' + x.rec.action + ' on ' + x.rec.on}{x.rec.note ? ' · ' + x.rec.note : ''}{x.held ? ' · flagged again at a later visit, held for ' + FOLLOW_HOLD_DAYS + ' days after the follow-up' : ''}
                                                    </div>
                                                )}
                                            </div>
                                        );
                                    })}
                                    {shown.length > 150 && <div className="px-4 py-2 text-xs text-gray-500">Showing the first 150 of {shown.length}.</div>}
                                </div>
                            )}
                        </div>
                    );
                })()}

                <div className="bg-white rounded-xl border border-gray-200">
                    <div className="px-4 py-3 border-b border-gray-100">
                        <div className="font-semibold text-gray-900">Children who need a nurse, not yet followed up</div>
                        <div className="text-xs text-gray-500">Danger signs first, then the longest waiting.</div>
                    </div>
                    {supervision.openList.length === 0 ? (
                        <div className="px-4 py-6 text-center text-sm text-green-800">Every flagged child has been followed up.</div>
                    ) : (
                        <div className="divide-y divide-gray-100">
                            {supervision.openList.slice(0, 100).map(function (k) {
                                return (
                                    <div key={k.entity} className="px-4 py-2 text-sm" style={k.danger ? { borderLeft: '4px solid #dc2626' } : null}>
                                        <div className="flex gap-2 flex-wrap items-center">
                                            <span className="font-medium text-gray-900" style={{ wordBreak: 'break-word' }}>{k.entity}</span>
                                            {k.flags.map(function (f) { return <Badge key={f} color="red">{f}</Badge>; })}
                                        </div>
                                        <div className="text-xs text-gray-500">
                                            {k.group} · FLW {flwNameByUsername[k.username] || k.username} · flagged at the visit on {k.day} · waiting {k.waiting} days
                                            {k.earlier ? ' · last marked "' + k.earlier.action + '" on ' + k.earlier.on : ''}
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </div>

                <div className="bg-white rounded-xl border border-gray-200">
                    <div className="px-4 py-3 border-b border-gray-100">
                        <div className="font-semibold text-gray-900">Follow-ups recorded by supervisors {range.label}</div>
                        <div className="text-xs text-gray-500">
                            {periodFollowups.length} in all, newest first
                            {periodFollowups.length ? ': ' + ['Visited', 'Called', 'Referred', 'No follow-up needed'].map(function (a) {
                                return periodFollowups.filter(function (x) { return x.fu.action === a; }).length + ' ' + a.toLowerCase();
                            }).join(', ') : ''}.
                        </div>
                    </div>
                    {periodFollowups.length === 0 ? (
                        <div className="px-4 py-6 text-center text-sm text-gray-500">No follow-ups recorded {range.label}.</div>
                    ) : (
                        <div className="divide-y divide-gray-100">
                            {periodFollowups.slice(0, 100).map(function (x) {
                                return (
                                    <div key={x.entity} className="px-4 py-2 text-sm">
                                        <div className="flex gap-2 flex-wrap items-center">
                                            <Badge color={x.fu.action === 'No follow-up needed' ? 'gray' : 'green'}>{x.fu.action}</Badge>
                                            <span className="text-gray-900">{x.fu.on}</span>
                                            <span className="text-gray-700" style={{ wordBreak: 'break-word' }}>{x.entity}</span>
                                            {x.stillFlagged && <Badge color="amber">still flagged at a later visit</Badge>}
                                        </div>
                                        <div className="text-xs text-gray-500">
                                            {x.group} · FLW {flwNameByUsername[x.username] || x.username}{x.fu.note ? ' · ' + x.fu.note : ''}
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </div>
                <h2 className="text-lg font-semibold text-gray-900 px-1 pt-2">FLW observations</h2>
                <div className="text-xs text-gray-500 px-1">
                    Nurse supervisors watch FLWs at screening and follow-up visits and fill in the observation checklist. A supervisor who has observed no one shows as a red row.
                </div>
                <ObservationsPanel obs={observations} activeUsers={activeThisMonth} audience="manager" />

                <h2 className="text-lg font-semibold text-gray-900 px-1 pt-2">FLW stock follow-up</h2>
                <div className="text-xs text-gray-500 px-1">
                    FLWs whose RUTF does not add up: balances lowered between visits, sachets not returned by households, and household counts that did not match. Supervisors raise these with the FLW.
                </div>
                {stockView('flw', 'manager')}

                <h2 className="text-lg font-semibold text-gray-900 px-1 pt-2">Data quality</h2>
                <div style={grid(170)}>
                    <Kpi label={<DefLabel defKey="pctMuacPhoto">MUAC readings with a photo</DefLabel>} value={fmtPct(totals.pct_muac_with_photo)}
                        color={ragHigher(totals.pct_muac_with_photo, BANDS.photo)} subtitle={'Green ' + BANDS.photo.green + '%+, red below ' + BANDS.photo.red + '%'} />
                </div>
                <div className="bg-white rounded-xl border border-gray-200 p-4">
                    <div className="text-sm font-semibold text-gray-700 mb-2">Data checks</div>
                    <div className="space-y-1 text-sm">
                        <div className="flex justify-between gap-2"><span>Recovered in fewer than 3 visits (should be 0)</span><b className={dataChecks.fast ? 'text-red-700' : 'text-green-700'}>{dataChecks.fast} of {dataChecks.recovered}</b></div>
                        <div className="flex justify-between gap-2"><span>Still in treatment after 12 visits or 16 weeks (should be 0)</span><b className={dataChecks.longOpen ? 'text-red-700' : 'text-green-700'}>{dataChecks.longOpen}</b></div>
                        <div className="flex justify-between gap-2"><span>Enrolled before the MUAC entry fix (13 Oct)</span><b className={dataChecks.preFix ? 'text-amber-700' : 'text-gray-900'}>{dataChecks.preFix} of {dataChecks.enrolled}</b></div>
                        <div className="flex justify-between gap-2"><span>Discharged on one visit, not at first visit back from referral (should be 0)</span><b className={dataChecks.singleExit.length ? 'text-red-700' : 'text-green-700'}>{dataChecks.singleExit.length ? dataChecks.singleExit.length : 'None'}</b></div>
                    </div>
                    <div className="text-xs text-gray-500 mt-1">
                        Discharged on a single qualifying visit, but this wasn't the child's first visit back from a referral. The protocol needs two consecutive qualifying visits here (section 7.1). Check the child is still well in post-recovery follow-up.
                    </div>
                    {dataChecks.singleExit.length > 0 && (
                        <div className="mt-2 space-y-1">
                            {dataChecks.singleExit.map(function (x) {
                                return (
                                    <div key={x.entity + '|' + x.day} className="text-xs border border-gray-200 rounded px-2 py-1.5">
                                        <div className="flex gap-2 flex-wrap items-center">
                                            <Badge color="red">Discharged {x.day}</Badge>
                                            <span className="text-gray-900">Visit {x.visit}</span>
                                        </div>
                                        <div className="text-gray-500 mt-0.5" style={{ wordBreak: 'break-word' }}>
                                            {x.entity} · FLW {flwNameByUsername[x.username] || x.username || '—'}
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    )}
                    <div className="text-xs text-gray-500 mt-2">
                        From the M&amp;E framework's plausibility checks. MUAC readings entered before 13 Oct 2026 were affected by a known app bug, so MUAC-based figures for children enrolled before then (recovery, MUAC gain) should be read with care.
                    </div>

                    <div className="text-sm font-semibold text-gray-700 mt-4 mb-1">Measurements that look wrong</div>
                    <div className="text-xs text-gray-500 mb-2">
                        MUAC or weight readings that are impossible, unlikely, or changed too fast since the last visit. Nurse supervisors ask the FLW about each one
                        (a typing slip, or a misread tape or scale?), look at the MUAC photo or measure the child again, then mark it as checked. Marking it does not change the reading in CommCare.
                    </div>
                    {(function () {
                        var mm = dataChecks.measure;
                        function line(label, n, of, unit, warnAt) {
                            var cls = n === 0 ? 'text-green-700' : (warnAt === 'red' ? 'text-red-700' : 'text-amber-700');
                            return (
                                <div className="flex justify-between gap-2" key={label}>
                                    <span>{label}</span>
                                    <b className={cls} style={{ whiteSpace: 'nowrap' }}>{n} of {of.toLocaleString()} {unit}</b>
                                </div>
                            );
                        }
                        return (
                            <div className="space-y-1 text-sm">
                                {line('MUAC impossible (under ' + MEASURE.muacImpossible[0] + ' or over ' + MEASURE.muacImpossible[1] + ' cm)', mm.muacImpossible, mm.muacN, 'readings', 'red')}
                                {line('MUAC unlikely (under ' + MEASURE.muacUnlikely[0] + ' or over ' + MEASURE.muacUnlikely[1] + ' cm)', mm.muacUnlikely, mm.muacN, 'readings')}
                                {line('MUAC changed more than ' + MEASURE.muacChangePerWeek + ' cm a week between visits', mm.muacJump, mm.muacChanges, 'changes')}
                                {line('Weight impossible (under ' + MEASURE.weightImpossible[0] + ' or over ' + MEASURE.weightImpossible[1] + ' kg)', mm.weightImpossible, mm.weightN, 'weights', 'red')}
                                {line('Weight unlikely (under ' + MEASURE.weightUnlikely[0] + ' or over ' + MEASURE.weightUnlikely[1] + ' kg)', mm.weightUnlikely, mm.weightN, 'weights')}
                                {line('Weight gain over ' + MEASURE.weightGainGkgDay + ' g/kg/day between visits', mm.weightGain, mm.weightChanges, 'changes')}
                                {line('Weight loss over ' + Math.round(MEASURE.weightLossShare * 100) + '% between visits', mm.weightLoss, mm.weightChanges, 'changes')}
                            </div>
                        );
                    })()}
                    <div className="text-xs text-gray-500 mt-2">
                        Impossible means outside any child aged 6 to 59 months. The other lines are the M&amp;E framework's rough references, still to be confirmed by Njiru.
                        For comparison, children on RUTF usually gain about 5 to 10 g/kg/day; 20 g/kg/day is about 1.4 kg in a week for a 7 kg child.
                        A flagged reading may still be right: check it with the FLW or the MUAC photo.
                    </div>
                    {(function () {
                        var list = Object.keys(dataChecks.measure.byFlw).map(function (u) {
                            var f = dataChecks.measure.byFlw[u];
                            var name = flwNameByUsername[u] || u;
                            return Object.assign({}, f, { name: name, community: COMMUNITY_BY_NAME[name] || '—', share: f.changes ? (f.gain + f.loss) / f.changes : null });
                        }).filter(function (f) { return f.changes > 0; })
                            .sort(function (a, b) { return (b.share - a.share) || (b.changes - a.changes); });
                        if (!list.length) return null;
                        var tot = dataChecks.measure;
                        var overall = tot.weightChanges ? (tot.weightGain + tot.weightLoss) / tot.weightChanges : null;
                        return (
                            <div className="mt-4">
                                <div className="text-sm font-semibold text-gray-700 mb-1">Weight readings that look wrong, by FLW</div>
                                <div className="text-xs text-gray-500 mb-2">
                                    Each FLW's weight changes from one visit to the next (credited to the FLW who took the later weight), highest share flagged first.
                                    Across all FLWs, {overall != null ? Math.round(overall * 100) + '%' : '—'} of changes are flagged. If a few FLWs stand out, look at their scales and how they weigh;
                                    if most FLWs are high, the scales or the weighing training may be the problem for everyone.
                                </div>
                                <div style={{ overflowX: 'auto' }}>
                                    <table className="min-w-full text-xs">
                                        <thead>
                                            <tr className="text-gray-500 uppercase">
                                                <th className="text-left py-1 pr-3">FLW</th>
                                                <th className="text-left py-1 px-2">Community</th>
                                                <th className="text-right py-1 px-2">Weight changes</th>
                                                <th className="text-right py-1 px-2">Gain over {MEASURE.weightGainGkgDay} g/kg/day</th>
                                                <th className="text-right py-1 px-2">Loss over {Math.round(MEASURE.weightLossShare * 100)}%</th>
                                                <th className="text-right py-1 px-2">1 kg+ in a week</th>
                                                <th className="text-right py-1 px-2">Share flagged</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {list.map(function (f) {
                                                var few = f.changes < 5;
                                                var color = few ? null : (f.share >= 0.4 ? '#b91c1c' : f.share >= 0.2 ? '#b45309' : '#15803d');
                                                return (
                                                    <tr key={f.username} className="border-t border-gray-100">
                                                        <td className="py-1.5 pr-3 text-gray-800">{f.name}</td>
                                                        <td className="py-1.5 px-2 text-gray-600">{String(f.community).replace('_', ' ')}</td>
                                                        <td className="py-1.5 px-2 text-right">{f.changes}</td>
                                                        <td className="py-1.5 px-2 text-right">{f.gain}</td>
                                                        <td className="py-1.5 px-2 text-right">{f.loss}</td>
                                                        <td className="py-1.5 px-2 text-right">{f.kgWeek}</td>
                                                        <td className="py-1.5 px-2 text-right" style={color ? { color: color, fontWeight: 600 } : null}>
                                                            {Math.round(f.share * 100) + '%'}{few ? ' (few)' : ''}
                                                        </td>
                                                    </tr>
                                                );
                                            })}
                                        </tbody>
                                    </table>
                                </div>
                                <div className="text-xs text-gray-500 mt-1">Red 40% or more, amber 20% or more, green under 20%. Not coloured under 5 changes.</div>
                            </div>
                        );
                    })()}
                    <div className="text-xs text-indigo-800 bg-indigo-50 border border-indigo-200 rounded px-3 py-2 mt-2">
                        This list shows every flagged reading, including ones a nurse supervisor has already checked. "Measurements that look wrong" at the top of this tab
                        counts only the ones not yet checked; supervisors mark them on the{' '}
                        <a className="underline font-medium" href={'/labs/workflow/27240/run?run_id=27243&opportunity_id=10243'} target="_blank" rel="noopener">supervisor dashboard</a>.
                    </div>
                    {dataChecks.measure.flags.length > 0 && (
                        <div className="mt-2">
                            <button className="text-sm text-indigo-700 underline" onClick={function () { setShowMeasureFlags(!showMeasureFlags); }}>
                                {showMeasureFlags ? 'Hide' : 'Show'} the {dataChecks.measure.flags.length} flagged readings
                            </button>
                            {showMeasureFlags && (
                                <div className="mt-2 space-y-1">
                                    {dataChecks.measure.flags.slice(0, 200).map(function (f, i) {
                                        return (
                                            <div key={i} className="text-xs border border-gray-200 rounded px-2 py-1.5">
                                                <div className="flex gap-2 flex-wrap items-center">
                                                    <Badge color={/impossible/.test(f.what) ? 'red' : 'amber'}>{f.what}</Badge>
                                                    <span className="text-gray-900">{f.detail}</span>
                                                </div>
                                                <div className="text-gray-500 mt-0.5" style={{ wordBreak: 'break-word' }}>
                                                    {f.day} · {f.entity || 'screening (no case)'} · FLW {flwNameByUsername[f.username] || f.username || '—'}
                                                </div>
                                            </div>
                                        );
                                    })}
                                    {dataChecks.measure.flags.length > 200 && <div className="text-xs text-gray-500">Showing the latest 200.</div>}
                                </div>
                            )}
                        </div>
                    )}
                </div>

            </div>

            {/* ---------------- Week by week: the pace of the programme ---------------- */}
            <div style={{ display: activeTab === 'trends' ? 'block' : 'none' }} className="space-y-4">
                <div className="bg-white rounded-xl border border-gray-200 p-4 text-sm text-gray-600">
                    The pace of the programme, one week at a time (weeks start on Monday; the latest week is still in progress).
                    The Overview shows where things stand; this tab shows which way they are moving.
                </div>
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                    <div className="bg-white rounded-xl border border-gray-200 p-4">
                        <div className="text-sm font-semibold text-gray-700 mb-1">New enrolments each week</div>
                        <div className="text-xs text-gray-500 mb-3">The dashed line is how many a week the CIFF ramp needs; bars below it put enrolment behind.</div>
                        <div style={{ height: '240px' }}><canvas ref={weekEnrolRef}></canvas></div>
                    </div>
                    <div className="bg-white rounded-xl border border-gray-200 p-4">
                        <div className="text-sm font-semibold text-gray-700 mb-1">Visits done on time each week</div>
                        <div className="text-xs text-gray-500 mb-3">
                            Of the visits FLWs scheduled for that week, the share done within {OVERDUE_DAYS} days of the date. Visits not yet due are left out.
                        </div>
                        <div style={{ height: '240px' }}><canvas ref={weekOnTimeRef}></canvas></div>
                    </div>
                    <div className="bg-white rounded-xl border border-gray-200 p-4">
                        <div className="text-sm font-semibold text-gray-700 mb-1">Screenings and follow-up visits each week</div>
                        <div className="text-xs text-gray-500 mb-3">How much fieldwork FLWs are doing.</div>
                        {sexOn && <div className="text-sm text-amber-700 mb-2">Can't be split by gender: most screenings don't record the child.</div>}
                        <div style={{ height: '240px', display: sexOn ? 'none' : 'block' }}><canvas ref={trendWeeklyRef}></canvas></div>
                    </div>
                    <div className="bg-white rounded-xl border border-gray-200 p-4">
                        <div className="text-sm font-semibold text-gray-700 mb-1">Share of screenings that found SAM, each week</div>
                        <div className="text-xs text-gray-500 mb-3">A falling share can mean FLWs are screening more children who are not malnourished.</div>
                        {sexOn && <div className="text-sm text-amber-700 mb-2">Can't be split by gender: most screenings don't record the child.</div>}
                        <div style={{ height: '240px', display: sexOn ? 'none' : 'block' }}><canvas ref={trendRateRef}></canvas></div>
                    </div>
                </div>
                <div className="text-xs text-gray-500 px-1">
                    Recovery, death and default by the week children finished treatment will be added once enough children have finished for weekly rates to mean something.
                </div>
            </div>

            {/* ---------------- Commodities: what was given, against the visits where the app offers it ---------------- */}
            <div style={{ display: activeTab === 'commodities' ? 'block' : 'none' }} className="space-y-4">
                {periodBar('The period changes every figure on this tab. The community and gender filters do not apply here.')}
                {!comm ? (
                    <div className="bg-white rounded-xl border border-gray-200 p-4 text-sm text-gray-500">Loading the commodities data…</div>
                ) : (function () {
                    var t = comm.t;
                    function pc(a, b) { return b ? Math.round(1000 * a / b) / 10 + '%' : '–'; }
                    function n(x) { return (x || 0).toLocaleString(); }
                    function bar(a, b, color) {
                        var p = b ? Math.min(100, 100 * a / b) : 0;
                        return (
                            <div className="flex items-center gap-2">
                                <div className="flex-1 bg-gray-100 rounded" style={{ height: 8, minWidth: 50 }}>
                                    <div className="rounded" style={{ height: 8, width: p + '%', background: color }}></div>
                                </div>
                                <span className="text-xs text-gray-600" style={{ width: 44, textAlign: 'right' }}>{pc(a, b)}</span>
                            </div>
                        );
                    }
                    var rows = [
                        ['Vitamin A', t.va, t.chc, 'screenings, child not enrolled', '#d97706',
                            'Caregiver refused at ' + pc(t.vaRef, t.chc) + '. An enrolling child gets vitamin A through RUTF instead' + (t.enrVa ? '; ' + n(t.enrVa) + ' enrolling children were given a dose anyway.' : '.')],
                        ['Deworming', t.dw, t.chc, 'screenings, child not enrolled', '#0d9488',
                            n(t.chc - t.dwElig) + ' not eligible (age, or a recent dose). An enrolling child is dewormed at Visit 2, which has not been recorded yet' + (t.enrDw ? '; ' + n(t.enrDw) + ' were given a dose at enrolment anyway.' : '.')],
                        ['ORS + zinc pack, at enrolment', t.ors, t.enr, 'enrolments', '#4f39f6', 'Take-home pack: 4 ORS sachets and 10 zinc tablets.'],
                        ['Amoxicillin (presumptive)', t.amox, t.enr, 'enrolments', '#db2777', 'Five-day course every SAM child starts at enrolment.'],
                        ['RUTF, first ration', t.rutfEnr, t.enr, 'enrolments', '#16a34a', n(t.sachEnr) + ' sachets.'],
                        ['RUTF, follow-up ration', t.rutfFu, t.fu, 'follow-up visits', '#16a34a', n(t.sachFu) + ' sachets.'],
                        ['ORS + zinc, during treatment', t.orsNew, t.diarr, 'follow-up visits with diarrhoea', '#4f39f6', 'A new supply when none was given for this episode, or it ran out.'],
                        ['AL for malaria', t.alYes, t.alAsked, 'positive tests at follow-ups, asked', '#7c3aed',
                            'Asked at follow-ups since early December.' + (t.alUnasked ? ' ' + n(t.alUnasked) + ' earlier positive tests were before the question, so not known.' : '') + (t.mrdtPosEnr ? ' ' + n(t.mrdtPosEnr) + ' positive at enrolment, where the app does not ask.' : '')],
                        ['Paracetamol', t.paraYes, t.paraAsked, 'visits with fever, asked', '#6b7280', 'Asked only when the child has a fever.'],
                    ];
                    return (
                        <div className="space-y-4">
                            <div className="bg-white rounded-xl border border-gray-200 p-4">
                                <h2 className="text-lg font-semibold text-gray-900">What was given, {range.label}</h2>
                                <p className="text-xs text-gray-500 mt-1">
                                    Each commodity is counted against the visits where the app offers it. Each submission counts once; rejected visits are left out.
                                    The full breakdown, week by week and by FLW, is on the Commodities Given page.
                                </p>
                                <div className="mt-3" style={{ overflowX: 'auto' }}>
                                    <table className="w-full text-sm">
                                        <thead>
                                            <tr className="text-left text-xs text-gray-500 border-b">
                                                <th className="py-2 pr-3">Commodity</th>
                                                <th className="py-2 pr-3 text-right">Given</th>
                                                <th className="py-2 pr-3 text-right">Out of</th>
                                                <th className="py-2 pr-3" style={{ minWidth: 150 }}>Share</th>
                                                <th className="py-2">Notes</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {rows.map(function (r) {
                                                return (
                                                    <tr key={r[0]} className="border-b border-gray-100 align-top">
                                                        <td className="py-2 pr-3 font-medium text-gray-900">{r[0]}</td>
                                                        <td className="py-2 pr-3 text-right">{n(r[1])}</td>
                                                        <td className="py-2 pr-3 text-right whitespace-nowrap">{n(r[2])} <span className="text-xs text-gray-500">{r[3]}</span></td>
                                                        <td className="py-2 pr-3">{r[2] ? bar(r[1], r[2], r[4]) : <span className="text-xs text-gray-400">–</span>}</td>
                                                        <td className="py-2 text-xs text-gray-500">{r[5]}</td>
                                                    </tr>
                                                );
                                            })}
                                        </tbody>
                                    </table>
                                </div>
                                <p className="text-xs text-gray-500 mt-2">
                                    Also: {n(t.fastBreath + t.pneuAmox)} visits with fast breathing, where the app shows amoxicillin treatment for pneumonia.
                                    Penicillin is not in the app or the clinical protocol.
                                </p>
                            </div>

                            <div className="bg-white rounded-xl border border-gray-200 p-4">
                                <h2 className="text-lg font-semibold text-gray-900">By FLW</h2>
                                <p className="text-xs text-gray-500 mt-1">Vitamin A and deworming are shares of each FLW's screenings where the child was not enrolled.</p>
                                <div className="mt-3" style={{ overflowX: 'auto' }}>
                                    <table className="w-full text-sm">
                                        <thead>
                                            <tr className="text-left text-xs text-gray-500 border-b">
                                                <th className="py-2 pr-3">FLW</th>
                                                <th className="py-2 pr-3 text-right">Screenings</th>
                                                <th className="py-2 pr-3" style={{ minWidth: 120 }}>Vitamin A</th>
                                                <th className="py-2 pr-3" style={{ minWidth: 120 }}>Deworming</th>
                                                <th className="py-2 pr-3 text-right">Enrolments</th>
                                                <th className="py-2 pr-3 text-right">ORS + zinc</th>
                                                <th className="py-2 pr-3 text-right">Amoxicillin</th>
                                                <th className="py-2 pr-3 text-right">Follow-ups</th>
                                                <th className="py-2 text-right">RUTF sachets</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {comm.flws.map(function (f) {
                                                var x = f.t;
                                                return (
                                                    <tr key={f.username} className="border-b border-gray-100">
                                                        <td className="py-2 pr-3">{f.name}</td>
                                                        <td className="py-2 pr-3 text-right">{n(x.scr)}</td>
                                                        <td className="py-2 pr-3">{x.chc ? bar(x.va, x.chc, '#d97706') : '–'}</td>
                                                        <td className="py-2 pr-3">{x.chc ? bar(x.dw, x.chc, '#0d9488') : '–'}</td>
                                                        <td className="py-2 pr-3 text-right">{n(x.enr)}</td>
                                                        <td className="py-2 pr-3 text-right">{x.enr ? n(x.ors) + ' of ' + n(x.enr) : '–'}</td>
                                                        <td className="py-2 pr-3 text-right">{x.enr ? n(x.amox) + ' of ' + n(x.enr) : '–'}</td>
                                                        <td className="py-2 pr-3 text-right">{n(x.fu)}</td>
                                                        <td className="py-2 text-right">{n(x.sachEnr + x.sachFu)}</td>
                                                    </tr>
                                                );
                                            })}
                                        </tbody>
                                    </table>
                                </div>
                            </div>
                        </div>
                    );
                })()}
            </div>

            {/* ---------------- Clinical: a child's path through treatment ---------------- */}
            <div style={{ display: activeTab === 'clinical' ? 'block' : 'none' }} className="space-y-4">
                <div className="bg-white rounded-xl border border-gray-200 p-4 text-sm text-gray-600">
                    How children are doing, in the order a child goes through treatment: at enrolment, during treatment, and when they leave.
                    Colours follow the M&amp;E framework's lines; grey means the framework sets no line, or too few children to judge yet (under {MIN_SAMPLE}).
                </div>

                <div className="bg-white rounded-xl border border-gray-200 p-4">
                    <h2 className="text-lg font-semibold text-gray-900 mb-1">1. Who comes into the programme</h2>
                    <p className="text-xs text-gray-500 mb-3">
                        Every child screened, and the smaller group of them who are enrolled for treatment. These describe the children, so they are not rated.
                    </p>
                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                        <div className="rounded-lg border border-gray-200 p-3 space-y-3">
                            <div>
                                <div className="text-base font-semibold text-gray-900">Children screened: {intake.screened.toLocaleString()}</div>
                                <div className="text-xs text-gray-500">Every Screening visit, enrolled or not.</div>
                            </div>
                            <table className="min-w-full text-xs">
                                <thead>
                                    <tr className="text-gray-500 uppercase">
                                        <th className="text-left py-1 pr-3">MUAC at screening</th>
                                        <th className="text-right py-1 px-2">Children</th>
                                        <th className="text-right py-1 px-2">Share</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {[['SAM (under 11.5 cm)', intake.sam], ['MAM (11.5–12.4 cm)', intake.mam], ['Not SAM or MAM (12.5 cm or more)', intake.normal], ['No MUAC recorded', intake.noMuac]].map(function (r) {
                                        return (
                                            <tr key={r[0]} className="border-t border-gray-100">
                                                <td className="py-1.5 pr-3 text-gray-700">{r[0]}</td>
                                                <td className="py-1.5 px-2 text-right">{r[1].toLocaleString()}</td>
                                                <td className="py-1.5 px-2 text-right">{intake.screened ? fmtPct((r[1] / intake.screened) * 100) : '—'}</td>
                                            </tr>
                                        );
                                    })}
                                </tbody>
                            </table>
                            <div style={grid(130)}>
                                <Kpi small={true} label={<DefLabel defKey="ind29">With a danger sign</DefLabel>} value={clinical.dsS.yes}
                                    subtitle={clinical.dsS.n ? (((clinical.dsS.yes / clinical.dsS.n) * 100).toFixed(1) + '% of screened'
                                        + (clinical.dsS.yes ? (screenRefs.danger >= clinical.dsS.yes ? ' · all referred urgently' : ' · ' + screenRefs.danger + ' referred urgently') : '')) : null} />
                                <Kpi small={true} label={<DefLabel defKey="referredAtScreening">Referred to a facility</DefLabel>} value={intake.referred}
                                    subtitle={intake.screened ? ((intake.referred / intake.screened) * 100).toFixed(1) + '% of screened'
                                        + (intake.referred ? ' · ' + screenRefs.danger + ' for a danger sign, ' + screenRefs.other + ' for another reason' : '') : null} />
                            </div>
                            {screenRefs.reasons.length > 0 && (
                                <table className="min-w-full text-xs">
                                    <thead>
                                        <tr className="text-gray-500 uppercase">
                                            <th className="text-left py-1 pr-3">Why they were referred</th>
                                            <th className="text-right py-1 px-2">Children</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {screenRefs.reasons.map(function (r) {
                                            return (
                                                <tr key={(r.danger ? 'd' : 'o') + r.reason} className="border-t border-gray-100">
                                                    <td className="py-1.5 pr-3 text-gray-700">
                                                        {r.reason}
                                                        <span className="text-gray-500">{r.danger ? ' (danger sign, referred urgently)' : ''}</span>
                                                    </td>
                                                    <td className="py-1.5 px-2 text-right">{r.n}</td>
                                                </tr>
                                            );
                                        })}
                                    </tbody>
                                </table>
                            )}
                            <div className="text-xs text-gray-500">
                                MUAC entered before 13 Oct 2026 may be affected by the app bug of not accepting full integers.
                            </div>
                        </div>

                        <div className="rounded-lg border border-green-200 p-3 space-y-3" style={{ background: '#f7fdf8' }}>
                            <div>
                                <div className="text-base font-semibold text-gray-900">Children enrolled: {intake.enrolled.toLocaleString()}</div>
                                <div className="text-xs text-gray-500">
                                    {intake.screened ? fmtPct((intake.enrolled / intake.screened) * 100) + ' of children screened. ' : ''}Children with uncomplicated SAM who started treatment at home.
                                </div>
                            </div>
                            <table className="min-w-full text-xs">
                                <thead>
                                    <tr className="text-gray-500 uppercase">
                                        <th className="text-left py-1 pr-3">MUAC at enrolment</th>
                                        <th className="text-right py-1 px-2">Children</th>
                                        <th className="text-right py-1 px-2">Share</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {[['Under 10 cm (most severe)', intake.muacUnder10], ['10 to 11.4 cm', intake.muac10to11], ['11.5 cm or more (enrolled for oedema)', intake.muac11plus], ['Not recorded', intake.muacUnknown]].map(function (r) {
                                        return (
                                            <tr key={r[0]} className="border-t border-gray-100">
                                                <td className="py-1.5 pr-3 text-gray-700">{r[0]}</td>
                                                <td className="py-1.5 px-2 text-right">{r[1]}</td>
                                                <td className="py-1.5 px-2 text-right">{intake.enrolled ? fmtPct((r[1] / intake.enrolled) * 100) : '—'}</td>
                                            </tr>
                                        );
                                    })}
                                </tbody>
                            </table>
                            <table className="min-w-full text-xs">
                                <thead>
                                    <tr className="text-gray-500 uppercase">
                                        <th className="text-left py-1 pr-3"><DefLabel defKey="ind28">Oedema at enrolment</DefLabel></th>
                                        <th className="text-right py-1 px-2">Children</th>
                                        <th className="text-right py-1 px-2">Share</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {[['None', clinical.oed.none], ['Grade 1', clinical.oed.grade_1], ['Grade 2', clinical.oed.grade_2], ['Not recorded', clinical.oed.unrecorded]].map(function (r) {
                                        return (
                                            <tr key={r[0]} className="border-t border-gray-100">
                                                <td className="py-1.5 pr-3 text-gray-700">{r[0]}</td>
                                                <td className="py-1.5 px-2 text-right">{r[1]}</td>
                                                <td className="py-1.5 px-2 text-right">{clinical.enrolled ? fmtPct((r[1] / clinical.enrolled) * 100) : '—'}</td>
                                            </tr>
                                        );
                                    })}
                                </tbody>
                            </table>
                            <div>
                                <div className="text-xs font-semibold text-gray-600 mb-1">Age at enrolment</div>
                                <div style={{ height: '180px' }}><canvas ref={caseLinkedAgeChartRef}></canvas></div>
                                <div className="text-xs text-amber-800 mt-1">
                                    Approximate: read from the age the FLW typed into the child's name.
                                </div>
                            </div>
                        </div>
                    </div>
                </div>

                <div className="bg-white rounded-xl border border-gray-200 p-4">
                    <h2 className="text-lg font-semibold text-gray-900 mb-1">Girls and boys</h2>
                    <p className="text-xs text-gray-500 mb-3">
                        Enrolled children by gender, where they are now, and the recovery rate of those who have finished treatment. Screened children who were not
                        enrolled can't be split by gender yet.
                    </p>
                    <div style={{ overflowX: 'auto' }}>
                        <table className="min-w-full text-sm">
                            <thead className="bg-gray-50"><tr>
                                {['', 'Enrolled', 'Share of enrolled', 'In treatment now', 'Referred, not yet back', 'Recovered', 'Other exits', 'Recovery rate'].map(function (h, i) {
                                    return <th key={i} className={'px-3 py-2 text-xs font-medium text-gray-500 uppercase ' + (i === 0 ? 'text-left' : 'text-right')}>{h}</th>;
                                })}
                            </tr></thead>
                            <tbody className="divide-y divide-gray-100">
                                {bySex.map(function (r) {
                                    var all = bySex.reduce(function (n, x) { return n + x.enrolled; }, 0);
                                    var finished = r.recovered + r.otherExit;
                                    return (
                                        <tr key={r.sex}>
                                            <td className="px-3 py-2 font-medium text-gray-900">{r.sex}</td>
                                            <td className="px-3 py-2 text-right">{r.enrolled}</td>
                                            <td className="px-3 py-2 text-right">{all ? Math.round((r.enrolled / all) * 100) + '%' : '—'}</td>
                                            <td className="px-3 py-2 text-right">{r.active}</td>
                                            <td className="px-3 py-2 text-right">{r.referred}</td>
                                            <td className="px-3 py-2 text-right">{r.recovered}</td>
                                            <td className="px-3 py-2 text-right">{r.otherExit}</td>
                                            <td className="px-3 py-2 text-right">{finished ? Math.round((r.recovered / finished) * 100) + '% of ' + finished : '—'}</td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>
                    <p className="text-xs text-gray-500 mt-2">
                        Sex is not on any form Connect receives: the app asks it only when the child is registered. It is read here from the end of the child's
                        Connect ID, which the app builds from the child's name, age and sex. An app change to save it on the Screening form is requested;
                        until then, check this split against CBI's registers before quoting it. Other exits are died, defaulted, lost to follow-up or non-response.
                    </p>
                </div>

                <div className="bg-white rounded-xl border border-gray-200 p-4">
                    <h2 className="text-lg font-semibold text-gray-900 mb-1">2. During treatment</h2>
                    <p className="text-xs text-gray-500 mb-3">Whether children are gaining, and how often FLWs find a danger sign at a follow-up visit.</p>
                    <div style={grid(170)}>
                        <Kpi label={<DefLabel defKey="ind25">Average MUAC gain (mm per week)</DefLabel>} value={fmtNum(clinical.muacGain, 1)}
                            color={refColor(clinical.muacGain, 2.5, clinical.muacGainN)}
                            subtitle={'Reference 2.5 or more · ' + clinical.muacGainN + ' children with 2+ readings · IND-25'} />
                        <Kpi label={<DefLabel defKey="ind26">Average weight gain (g/kg/day)</DefLabel>} value={fmtNum(clinical.weightGain, 1)}
                            color={refColor(clinical.weightGain, 5, clinical.weightGainN)}
                            subtitle={'Reference 5 or more · ' + clinical.weightGainN + ' children with 2+ weights · IND-26'} />
                        <Kpi label={<DefLabel defKey="ind29">Follow-up visits with a danger sign</DefLabel>} value={fmtPct(clinical.pctDsV)}
                            subtitle={clinical.dsV.n ? (clinical.dsV.yes + ' of ' + clinical.dsV.n + ' visits · IND-29') : 'No follow-up visits yet'} />
                    </div>
                    {(dataChecks.preFix > 0 || dataChecks.measure.weightGain + dataChecks.measure.weightLoss > 0) && (
                        <div className="mt-3 text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded px-3 py-2 space-y-1">
                            {dataChecks.preFix > 0 && (
                                <div>
                                    <b>MUAC gain:</b> {dataChecks.preFix} of {dataChecks.enrolled} children were enrolled before the MUAC entry fix on 13 Oct 2026,
                                    so their early MUAC readings may be wrong and this average should be read with care.
                                </div>
                            )}
                            {dataChecks.measure.weightGain + dataChecks.measure.weightLoss > 0 && (
                                <div>
                                    <b>Weight gain:</b> {dataChecks.measure.weightGain + dataChecks.measure.weightLoss} of {dataChecks.measure.weightChanges.toLocaleString()} weight changes between visits
                                    are unlikely (a gain over {MEASURE.weightGainGkgDay} g/kg/day or a loss over {Math.round(MEASURE.weightLossShare * 100)}%), so the average may be pulled up by weighing errors.
                                    See Data quality at the bottom of the Supervision tab.
                                </div>
                            )}
                        </div>
                    )}
                    <div className="mt-4 rounded-lg border p-3 bg-amber-50 border-amber-200">
                        <div className="text-sm font-semibold text-gray-900">Highest-risk children in treatment: {highRisk.list.length}</div>
                        <p className="text-xs text-gray-600 mt-1">
                            A watch list, a step below "Needs a nurse": children enrolled with MUAC under {HIGH_RISK.severeMuac} cm (the most severely wasted),
                            and children whose MUAC is still under {HIGH_RISK.slowMuac} cm three or more weeks after enrolment. Supervisors see the same list on their Highest risk tab. Only these children go on "Needs a nurse" for a MUAC or weight drop.
                        </p>
                        <div className="mt-2" style={grid(150)}>
                            <Kpi small={true} label={'Enrolled under ' + HIGH_RISK.severeMuac + ' cm'} value={highRisk.severe} color={highRisk.severe ? 'amber' : 'gray'} subtitle="still in treatment" />
                            <Kpi small={true} label={'Still under ' + HIGH_RISK.slowMuac + ' cm after 3+ weeks'} value={highRisk.slow} color={highRisk.slow ? 'amber' : 'gray'} subtitle="latest MUAC" />
                            <Kpi small={true} label="Of them, visit overdue" value={highRisk.overdue} color={highRisk.overdue ? 'red' : 'gray'} subtitle={OVERDUE_DAYS + '+ days late'} />
                        </div>
                        {highRisk.list.length > 0 && (
                            <div className="mt-2">
                                <button className="text-sm text-indigo-700 underline" onClick={function () { setShowHighRisk(!showHighRisk); }}>
                                    {showHighRisk ? 'Hide' : 'Show'} the {highRisk.list.length} children
                                </button>
                                {showHighRisk && (
                                    <div style={{ overflowX: 'auto' }}>
                                        <table className="min-w-full text-xs mt-2">
                                            <thead>
                                                <tr className="text-gray-500 uppercase">
                                                    <th className="text-left py-1 pr-3">Child</th>
                                                    <th className="text-left py-1 px-2">FLW</th>
                                                    <th className="text-left py-1 px-2">Community</th>
                                                    <th className="text-right py-1 px-2">MUAC enrolled → latest</th>
                                                    <th className="text-right py-1 px-2">Days in treatment</th>
                                                    <th className="text-left py-1 px-2">Why</th>
                                                    <th className="text-left py-1 px-2">Next visit</th>
                                                </tr>
                                            </thead>
                                            <tbody>
                                                {highRisk.list.map(function (x) {
                                                    return (
                                                        <tr key={x.entity} className="border-t border-amber-100">
                                                            <td className="py-1 pr-3 text-gray-800" style={{ wordBreak: 'break-word' }}>{x.entity}</td>
                                                            <td className="py-1 px-2">{x.flw}</td>
                                                            <td className="py-1 px-2">{x.community ? String(x.community).replace('_', ' ') : '—'}</td>
                                                            <td className="py-1 px-2 text-right">{fmtNum(x.m0, 1)} → {fmtNum(x.lm, 1)}</td>
                                                            <td className="py-1 px-2 text-right">{x.days}</td>
                                                            <td className="py-1 px-2">{[x.severe ? 'Enrolled under ' + HIGH_RISK.severeMuac + ' cm' : null, x.slow ? 'Still under ' + HIGH_RISK.slowMuac + ' cm' : null].filter(Boolean).join(' · ')}</td>
                                                            <td className="py-1 px-2" style={x.overdue ? { color: '#b91c1c', fontWeight: 600 } : null}>{(x.next || '—') + (x.overdue ? ' (overdue)' : '')}</td>
                                                        </tr>
                                                    );
                                                })}
                                            </tbody>
                                        </table>
                                    </div>
                                )}
                            </div>
                        )}
                    </div>
                    <div className="mt-4">
                        <div className="text-sm font-semibold text-gray-700 mb-1">Children reaching each visit</div>
                        <p className="text-xs text-gray-500 mb-2">
                            Each enrolled child's visits recorded in Connect: visit 1 is the enrolling Screening and each Visit Form adds one, so a child at visit 5 also counts at visits 1 to 4.
                            Numbers fall at later visits partly because children recover and leave, and partly because recently enrolled children have not got there yet, so this is not a drop-out rate.
                        </p>
                        <div className="space-y-1.5">
                            {visitCadence.map(function (v) {
                                return (
                                    <div key={v.visitNumber} className="flex items-center gap-2">
                                        <div className="text-xs text-gray-500" style={{ width: '3.5rem', flexShrink: 0 }}>Visit {v.visitNumber}</div>
                                        <div className="flex-1 bg-gray-100 rounded h-6 relative overflow-hidden">
                                            <div className="bg-indigo-400 h-6 rounded" style={{ width: v.barPct + '%' }}></div>
                                            <div className="absolute inset-0 flex items-center px-2 text-xs font-medium text-gray-800">
                                                {v.count} {v.count === 1 ? 'child' : 'children'}
                                            </div>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    </div>
                </div>

                <div className="bg-white rounded-xl border border-gray-200 p-4">
                    <h2 className="text-lg font-semibold text-gray-900 mb-1">3. Leaving treatment and after</h2>
                    <p className="text-xs text-gray-500 mb-3">
                        How long treatment takes, and whether recovered children stay well. Recovery, death and default rates are on the Overview.
                    </p>
                    <div style={grid(170)}>
                        {clinical.recoveredN > 0 && (
                            <Kpi label={<DefLabel defKey="ind27">Median days to recovery</DefLabel>} value={fmtNum(clinical.medianDaysToRecovery, 0)}
                                color={clinical.recoveredN >= MIN_SAMPLE && clinical.medianDaysToRecovery != null && clinical.medianDaysToRecovery < 12 ? 'red' : 'gray'}
                                subtitle={'Red below 12 days (too fast to be real) · ' + clinical.recoveredN + ' recovered · IND-27'} />
                        )}
                        {closedStats.n > 0 && (
                            <Kpi label={<DefLabel defKey="ind17">Average visits per finished case</DefLabel>} value={fmtNum(closedStats.mean, 1)}
                                subtitle={'Usually 3 to 12 · ' + closedStats.n + ' finished · IND-17'} />
                        )}
                        {afterRecovery.due > 0 && (
                            <Kpi label={<DefLabel defKey="ind22">3-month check-in done</DefLabel>} value={fmtPct(afterRecovery.pct)}
                                color={ragHigher(afterRecovery.pct, { green: 85, red: 70 }, afterRecovery.due)}
                                subtitle={'Green 85%+, red below 70% · ' + afterRecovery.done + ' of ' + afterRecovery.due + ' recovered 3+ months ago · IND-22'} />
                        )}
                        {relapse.identified > 0 && (
                            <Kpi label={<DefLabel defKey="ind24">Relapses re-enrolled</DefLabel>} value={fmtPct(relapse.pct)}
                                color={ragHigher(relapse.pct, { green: 95, red: 85 }, relapse.identified)}
                                subtitle={'Green 95%+, red below 85% · ' + relapse.reenrol + ' of ' + relapse.identified + ' relapses · IND-24'} />
                        )}
                    </div>
                    {(clinical.recoveredN === 0 || closedStats.n === 0 || afterRecovery.due === 0 || relapse.identified === 0) && (
                        <ul className="mt-3 text-xs text-gray-500 list-disc ml-5 space-y-0.5">
                            {clinical.recoveredN === 0 && <li>Days to recovery appears once children start recovering.</li>}
                            {closedStats.n === 0 && <li>Visits per finished case appears once children finish treatment.</li>}
                            {afterRecovery.due === 0 && <li>3-month check-ins appear once children have been recovered for 3 months{afterRecovery.firstDue ? ' (the first on ' + afterRecovery.firstDue + ')' : ''}.</li>}
                            {relapse.identified === 0 && <li>Relapses appear once a 3-month check-in finds one.</li>}
                        </ul>
                    )}
                    {clinical.recoveredN > 0 && dataChecks.preFix > 0 && (
                        <div className="mt-3 text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded px-3 py-2">
                            Recovery is decided partly on MUAC, and most children so far were enrolled before the MUAC entry fix, so days to recovery for this first group should be read with care.
                        </div>
                    )}
                </div>
            </div>

            {/* ---------------- Map ---------------- */}
            <div style={{ display: activeTab === 'map' ? 'block' : 'none' }} className="space-y-3">
                <div className="bg-white rounded-xl border border-gray-200 p-3 flex items-center justify-between flex-wrap gap-2">
                    <div className="text-sm text-gray-600">
                        Screening map: {screeningPoints.length} screening{screeningPoints.length === 1 ? '' : 's'} with a GPS location{sexOn ? ' (only children enrolled as ' + sexLabel + ')' : ''}
                    </div>
                    <div className="flex items-center gap-4 text-xs text-gray-600">
                        <span className="flex items-center gap-1"><span style={{ width: 10, height: 10, borderRadius: 999, background: '#16a34a', display: 'inline-block' }}></span> SAM found</span>
                        <span className="flex items-center gap-1"><span style={{ width: 10, height: 10, borderRadius: 999, background: '#6366f1', display: 'inline-block' }}></span> No SAM</span>
                    </div>
                </div>
                <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
                    <div ref={mapRef} style={{ height: isMobile ? '380px' : '520px', width: '100%' }}></div>
                </div>
            </div>

            {/* ---------------- Stock (from the stock dashboard) ---------------- */}
            {stockPane('manager')}

        </div>
    );
}

function Badge(props) {
    var color = props.color || 'gray';
    var cls = {
        gray: 'bg-gray-100 text-gray-700', blue: 'bg-indigo-100 text-indigo-700',
        green: 'bg-green-100 text-green-700', amber: 'bg-amber-100 text-amber-800',
        purple: 'bg-purple-100 text-purple-700', red: 'bg-red-100 text-red-700',
    }[color] || 'bg-gray-100 text-gray-700';
    return <span className={"inline-block px-2 py-0.5 rounded-full text-xs font-semibold " + cls}>{props.children}</span>;
}

function Kpi(props) {
    var color = props.color || 'gray';
    var bg = {
        gray: 'bg-white', red: 'bg-red-50 border-red-200', yellow: 'bg-yellow-50 border-yellow-200',
        green: 'bg-green-50 border-green-200', blue: 'bg-indigo-50 border-indigo-200', purple: 'bg-purple-50 border-purple-200',
        amber: 'bg-amber-50 border-amber-200',
    }[color] || 'bg-white';
    var valueSize = props.small ? 'text-xl' : 'text-2xl';
    return (
        <div className={"p-3 rounded-xl border " + bg} style={{ minWidth: 0 }}>
            <div className={valueSize + " font-bold text-gray-900"}>{props.value}</div>
            <div className="text-sm text-gray-600">{props.label}</div>
            {props.subtitle && <div className="text-xs text-gray-500 mt-0.5">{props.subtitle}</div>}
        </div>
    );
}

// The RUTF stock pages (from the stock dashboard, workflow 27107), drawn inside a host page.
// The host chooses the tab and the community filter and hands in the ledger rows.
function StockPanel(props) {
  var pipelines = props.pipelines || {};
  var workers = props.workers || [];
  var RATE_WINDOW = 14;
  var RED_DAYS = 3;
  var AMBER_DAYS = 7;
  var STALE_DAYS = 3; // a balance older than this is flagged: it only moves when the worker dispenses
  var START_STOCK = 75000; // sachets the programme started with
  var TARGET_CASES = 500; // children the programme is funded to treat
  var DOSE_PER_VISIT = 14; // weekly ration: 2 sachets a day for 7 days (the exit ration is also up to 14)
  var NON_RESPONSE_VISIT = 12; // Protocol 7.2: non-response at the 12-visit limit

  // The filter buttons, one per community.
  var COMMUNITY_FILTERS = [
    { id: 'Bulabulin', label: 'Bulabulin', communities: ['Bulabulin'] },
    { id: 'Dala', label: 'Dala', communities: ['Dala'] },
    { id: 'Gwange_1', label: 'Gwange 1', communities: ['Gwange_1'] },
    { id: 'Maimusari', label: 'Maimusari', communities: ['Maimusari'] },
  ];
  function communityLabel(x) {
    return x ? String(x).replace(/_/g, ' ') : '—';
  }
  var WEEK_KEYS = ['opening', 'received', 'givenScreening', 'givenFollowup', 'appGap', 'unaccounted', 'takenOffRecorded', 'closing', 'screenings', 'followups'];
  var PLAN_KEYS = ['open', 'referred', 'dueThisWeek', 'exitsThisWeek', 'dueNextWeek', 'exitsNextWeek', 'caseloadAfter', 'newNeeded', 'screeningsNeeded', 'appetiteTests', 'sachetsFollowups', 'sachetsEnrol', 'subtotal', 'buffer', 'need', 'balanceNow', 'stillToGive', 'balanceMonday', 'toIssue'];
  function sumRows(list, keys) {
    var out = {};
    keys.forEach(function (k) {
      out[k] = list.reduce(function (s, r) {
        return s + (r[k] || 0);
      }, 0);
    });
    return out;
  }
  // FLW -> community roster, as used by the Supervisor View (workflow 26390). Names must match
  // Connect's worker names exactly (usernames are hashed), so casing is not tidied.
  // Synthetic copy: each synthetic worker is placed in one of the four communities by its number.
  var FLW_COMMUNITY_ROSTER = synRoster(workers);
  var COMMUNITY_BY_NAME = {};
  FLW_COMMUNITY_ROSTER.forEach(function (r) {
    COMMUNITY_BY_NAME[r.name] = r.community;
  });

  var _tab = React.useState('programme');
  var tab = props.tab || _tab[0];
  var setTab = _tab[1];
  var _open = React.useState(null);
  var openWorker = _open[0];
  var setOpenWorker = _open[1];
  var _community = React.useState('all');
  var community = props.community || _community[0];
  var setCommunity = _community[1];
  var filterDef =
    COMMUNITY_FILTERS.filter(function (f) {
      return f.id === community;
    })[0] || null;
  var _week = React.useState(null);
  var weekPick = _week[0];
  var setWeekPick = _week[1];
  var _target = React.useState(15);
  var targetCaseload = _target[0];
  var setTargetCaseload = _target[1];
  var _buffer = React.useState(10);
  var bufferPct = _buffer[0];
  var _rate = React.useState(null);
  var enrolRatePct = _rate[0];
  var setEnrolRatePct = _rate[1];
  var setBufferPct = _buffer[1];

  var rawRows = (pipelines.ledger && pipelines.ledger.rows) || [];

  // The FLWs' own Stock Management entries, read from CommCare HQ (Connect does not receive this form).
  // The source is on demand, so a slow or failing HQ read never holds up the page: it is fetched once
  // the page has drawn, and until it arrives (or if it fails) restocks are worked out from balance changes.
  // It needs the viewer's HQ sign-in.
  var hasEntrySource = !!pipelines.stock_entries;
  var _entries = React.useState({ status: hasEntrySource ? 'loading' : 'none', rows: [], message: '' });
  var entries = _entries[0];
  var setEntries = _entries[1];
  React.useEffect(
    function () {
      if (!hasEntrySource || !props.actions || !props.actions.queryPipelineRows) {
        setEntries({ status: 'none', rows: [], message: '' });
        return;
      }
      var cancelled = false;
      (async function () {
        try {
          var all = [];
          for (var offset = 0; offset < 20000; offset += 500) {
            var res = await props.actions.queryPipelineRows('stock_entries', { limit: 500, offset: offset, order_by: ['time_end'] });
            var got = (res && res.rows) || [];
            all = all.concat(got);
            if (!got.length || all.length >= ((res && res.total) || 0)) break;
          }
          if (!cancelled) setEntries({ status: 'ok', rows: all, message: '' });
        } catch (err) {
          var msg = String((err && err.message) || err || '');
          if (!cancelled) setEntries({ status: /commcare|oauth|authori|sign in/i.test(msg) ? 'auth' : 'error', rows: [], message: msg });
        }
      })();
      return function () {
        cancelled = true;
      };
    },
    [hasEntrySource],
  );
  var hqStatus = entries.status;
  var entryMeta = { auth_authorize_url: '/labs/commcare/initiate/' };
  var entryRows = entries.rows;

  function num(v) {
    if (v === null || v === undefined || v === '') return null;
    var n = Number(v);
    return isNaN(n) ? null : n;
  }
  function dayOf(r) {
    return String(r.time_end || r.visit_date || '').slice(0, 10);
  }
  function addDays(iso, n) {
    var d = new Date(iso + 'T00:00:00Z');
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
  }
  function daysBetween(a, b) {
    return Math.round((new Date(b + 'T00:00:00Z') - new Date(a + 'T00:00:00Z')) / 86400000);
  }
  function fmt(n, dp) {
    if (n === null || n === undefined || isNaN(n)) return '—';
    return Number(n).toLocaleString(undefined, { maximumFractionDigits: dp || 0 });
  }
  function fmtDate(iso) {
    if (!iso) return '—';
    var d = new Date(iso + 'T00:00:00Z');
    return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', timeZone: 'UTC' });
  }
  function fmtPct(part, whole, dp) {
    if (!whole) return '—';
    return ((part / whole) * 100).toFixed(dp === undefined ? 1 : dp) + '%';
  }
  function mondayOf(iso) {
    var dow = (new Date(iso + 'T00:00:00Z').getUTCDay() + 6) % 7;
    return addDays(iso, -dow);
  }

  var nameOf = React.useMemo(
    function () {
      var m = {};
      workers.forEach(function (w) {
        m[w.username] = w.name || w.username;
      });
      return m;
    },
    [workers],
  );

  var model = React.useMemo(
    function () {
      // One event per submission: enrolling Screenings arrive as two rows with the same instance id.
      var seen = {};
      var events = [];
      rawRows.forEach(function (r) {
        var key = r.instance_id || r.id;
        if (seen[key]) return;
        seen[key] = true;
        events.push({
          username: r.username,
          day: dayOf(r),
          t: r.time_end || r.visit_date || '',
          form: String(r.form_name || '').trim(),
          status: r.status,
          before: num(r.stock_before),
          after: num(r.stock_after),
          dispensed: num(r.dispensed),
          appetite: num(r.appetite_deduction) || 0,
          protocol: num(r.protocol_amount),
          missing: num(r.sachets_missing),
          misused: num(r.sachets_misused),
          reasons: r.misuse_reasons || '',
          entity: r.entity_id || null,
          decision: r.enrollment_decision || null,
          samEligible: r.sam_eligible === 'yes',
          screeningAppetite: r.screening_appetite || null,
          outcome: r.outcome_value || null,
          defaultReason: r.default_reason || null,
          next: r.next_visit_date ? String(r.next_visit_date).slice(0, 10) : null,
          recoveryCount: num(r.recovery_count),
          visitNumber: num(r.visit_number),
          screeningDeduction: num(r.screening_deduction),
          empties: num(r.empty_sachets),
          leftover: num(r.leftover_sachets),
        });
      });
      // Each Stock Management entry joins the FLW's balance sequence as its own step.
      entryRows.forEach(function (r) {
        var key = 'sm:' + (r.instance_id || r.id);
        if (seen[key]) return;
        seen[key] = true;
        var after = num(r.balance_after);
        if (after === null) return;
        var received = num(r.sachets_received) || 0;
        var before = num(r.balance_before);
        events.push({
          username: r.username,
          day: dayOf(r),
          t: r.time_end || r.visit_date || '',
          form: 'Stock Management',
          status: 'recorded',
          before: before === null ? after - received : before,
          after: after,
          dispensed: null,
          appetite: 0,
          protocol: null,
          missing: null,
          misused: null,
          reasons: '',
          entity: null,
          stockEntry: received,
        });
      });
      events.sort(function (a, b) {
        return a.username < b.username ? -1 : a.username > b.username ? 1 : a.t < b.t ? -1 : a.t > b.t ? 1 : 0;
      });

      var asOf = '';
      events.forEach(function (e) {
        if (e.day > asOf) asOf = e.day;
      });
      var windowStart = asOf ? addDays(asOf, -(RATE_WINDOW - 1)) : '';

      var byWorker = {};
      var restocks = [];
      var drops = [];
      var dailyUse = {};
      var dailyIn = {};
      events.forEach(function (e) {
        var w = byWorker[e.username];
        if (!w) {
          w = byWorker[e.username] = {
            username: e.username,
            ledger: [],
            balance: null,
            lastUpdate: null,
            prevAfter: null,
            used14: 0,
            usedAll: 0,
            received: 0,
            restockCount: 0,
            lastRestock: null,
            dropTotal: 0,
            recordedIn: 0,
            inferredIn: 0,
            takenOffRecorded: 0,
            missing: 0,
            misused: 0,
            reasons: {},
            visitsWithDose: 0,
            overProtocol: 0,
            underProtocol: 0,
            protocolChecked: 0,
          };
        }
        var used = (e.dispensed || 0) + e.appetite;
        if (used > 0) {
          w.usedAll += used;
          dailyUse[e.day] = (dailyUse[e.day] || 0) + used;
          if (e.day >= windowStart) w.used14 += used;
        }
        if (e.dispensed) w.visitsWithDose += 1;
        if (e.missing) w.missing += e.missing;
        if (e.misused) w.misused += e.misused;
        if (e.reasons) {
          String(e.reasons)
            .split(' ')
            .forEach(function (x) {
              if (x && x !== 'none' && x !== 'no') w.reasons[x] = (w.reasons[x] || 0) + 1;
            });
        }
        if (e.protocol !== null && e.dispensed !== null && e.form === 'Visit Form') {
          w.protocolChecked += 1;
          if (e.dispensed > e.protocol) w.overProtocol += 1;
          if (e.dispensed < e.protocol) w.underProtocol += 1;
        }

        // Balance sequence. Only submissions that wrote a balance back take part.
        if (e.after === null) return;
        var before = e.before !== null ? e.before : e.after + (e.dispensed || 0);
        var entry = { day: e.day, t: e.t, form: e.form, status: e.status, before: before, dispensed: e.dispensed, after: e.after, change: null, recorded: null };
        // A change between two steps that no step explains: a rise is a restock worked out from the
        // balance, a fall is the balance lowered between visits with no record of it.
        if (w.prevAfter !== null && before !== w.prevAfter) {
          var gap = before - w.prevAfter;
          entry.change = gap;
          if (gap > 0) {
            w.received += gap;
            w.inferredIn += gap;
            w.restockCount += 1;
            w.lastRestock = { day: e.day, amount: gap };
            dailyIn[e.day] = (dailyIn[e.day] || 0) + gap;
            restocks.push({ username: e.username, day: e.day, amount: gap, from: w.prevAfter, to: before });
          } else {
            w.dropTotal += -gap;
            drops.push({ username: e.username, day: e.day, amount: -gap });
          }
        }
        // A Stock Management entry records its own change: stock received, or (negative) a reduction.
        if (e.form === 'Stock Management') {
          var rec = e.after - before;
          entry.recorded = rec;
          if (rec > 0) {
            w.received += rec;
            w.recordedIn += rec;
            w.restockCount += 1;
            w.lastRestock = { day: e.day, amount: rec, recorded: true };
            dailyIn[e.day] = (dailyIn[e.day] || 0) + rec;
            restocks.push({ username: e.username, day: e.day, amount: rec, from: before, to: e.after, recorded: true });
          } else if (rec < 0) {
            w.takenOffRecorded += -rec;
          }
        }
        w.ledger.push(entry);
        w.prevAfter = e.after;
        w.balance = e.after;
        w.lastUpdate = e.day;
      });

      var list = Object.keys(byWorker).map(function (u) {
        var w = byWorker[u];
        w.rate = w.used14 / RATE_WINDOW;
        w.cover = w.balance === null ? null : w.rate > 0 ? w.balance / w.rate : null;
        w.stockOut = w.cover !== null && w.lastUpdate ? addDays(w.lastUpdate, Math.floor(w.cover)) : null;
        w.staleDays = w.lastUpdate ? daysBetween(w.lastUpdate, asOf) : null;
        if (w.balance === null) w.level = 'unknown';
        else if (w.rate === 0) w.level = 'idle';
        else if (w.balance === 0 || w.cover < RED_DAYS) w.level = 'red';
        else if (w.cover < AMBER_DAYS) w.level = 'amber';
        else w.level = 'green';
        return w;
      });
      var levelOrder = { red: 0, amber: 1, green: 2, idle: 3, unknown: 4 };
      list.sort(function (a, b) {
        var d = levelOrder[a.level] - levelOrder[b.level];
        if (d) return d;
        return (a.cover === null ? 1e9 : a.cover) - (b.cover === null ? 1e9 : b.cover);
      });

      // Programme on-hand by day: each worker's last balance at or before the end of that day.
      var days = [];
      var firstDay = '';
      events.forEach(function (e) {
        if (e.after !== null && (!firstDay || e.day < firstDay)) firstDay = e.day;
      });
      if (firstDay && asOf) {
        for (var d = firstDay; d <= asOf; d = addDays(d, 1)) days.push(d);
      }
      var onHand = days.map(function (day) {
        var total = 0;
        list.forEach(function (w) {
          var bal = null;
          for (var i = 0; i < w.ledger.length; i++) {
            if (w.ledger[i].day <= day) bal = w.ledger[i].after;
            else break;
          }
          if (bal !== null) total += bal;
        });
        return total;
      });

      var totals = { balance: 0, rate: 0, used14: 0, usedAll: 0, received: 0, restocks: restocks.length, missing: 0, misused: 0, drops: 0, recordedIn: 0, inferredIn: 0, takenOffRecorded: 0, red: 0, amber: 0, green: 0, idle: 0, stale: 0 };
      list.forEach(function (w) {
        totals.recordedIn += w.recordedIn;
        totals.inferredIn += w.inferredIn;
        totals.takenOffRecorded += w.takenOffRecorded;
        totals.balance += w.balance || 0;
        totals.rate += w.rate;
        totals.used14 += w.used14;
        totals.usedAll += w.usedAll;
        totals.received += w.received;
        totals.missing += w.missing;
        totals.misused += w.misused;
        totals.drops += w.dropTotal;
        if (totals[w.level] !== undefined) totals[w.level] += 1;
        if (w.staleDays !== null && w.staleDays > STALE_DAYS) totals.stale += 1;
      });
      totals.cover = totals.rate > 0 ? totals.balance / totals.rate : null;

      restocks.sort(function (a, b) {
        return a.day < b.day ? 1 : a.day > b.day ? -1 : 0;
      });

      return {
        asOf: asOf,
        windowStart: windowStart,
        workers: list,
        restocks: restocks,
        drops: drops,
        totals: totals,
        days: days,
        onHand: onHand,
        dailyUse: days.map(function (d) {
          return dailyUse[d] || 0;
        }),
        dailyIn: days.map(function (d) {
          return dailyIn[d] || 0;
        }),
        events: events,
        eventCount: events.length,
        rowCount: rawRows.length,
        entryCount: entryRows.length,
      };
    },
    [rawRows, entryRows],
  );

  var communityOf = React.useMemo(
    function () {
      var m = {};
      workers.forEach(function (w) {
        m[w.username] = COMMUNITY_BY_NAME[w.name] || null;
      });
      return m;
    },
    [workers],
  );

  // Children, and where the programme's sachets went.
  var prog = React.useMemo(
    function () {
      var events = model.events;
      var children = {};
      events.forEach(function (e) {
        if (e.form === 'Screening' && e.decision === 'enrolled' && e.entity && !children[e.entity]) {
          children[e.entity] = { entity: e.entity, username: e.username, enrolledDay: e.day, enrolDose: e.dispensed || 0, used: 0, latest: null, latestVisit: null, rations: [] };
        }
      });
      // A child with follow-up visits is in treatment even when their enrolling Screening is missing from Connect's data.
      var noEnrolScreening = 0;
      events.forEach(function (e) {
        if (e.form === 'Visit Form' && e.entity && !children[e.entity]) {
          noEnrolScreening += 1;
          children[e.entity] = { entity: e.entity, username: e.username, enrolledDay: null, enrolDose: 0, used: 0, latest: null, latestVisit: null, rations: [], noScreening: true };
        }
      });
      var screenings = 0;
      var lastScreening = null;
      var samScreened = 0;
      var nonEnrolledTests = 0;
      var nonEnrolledAppDeducted = 0;
      var unlinkedUsed = 0;
      var screeningsByUser = {};
      var enrolledByUser = {};
      events.forEach(function (e) {
        var used = (e.dispensed || 0) + e.appetite;
        if (e.form === 'Screening') {
          screenings += 1;
          if (!lastScreening || e.day > lastScreening) lastScreening = e.day;
          screeningsByUser[e.username] = (screeningsByUser[e.username] || 0) + 1;
          if (e.samEligible) samScreened += 1;
          if (e.decision === 'enrolled') enrolledByUser[e.username] = (enrolledByUser[e.username] || 0) + 1;
          // An appetite test on a child who was not enrolled uses a sachet the ledger never sees.
          if (e.decision !== 'enrolled' && e.screeningAppetite) {
            nonEnrolledTests += 1;
            nonEnrolledAppDeducted += e.screeningDeduction || 0;
          }
        }
        var c = e.entity ? children[e.entity] : null;
        if (c) {
          c.used += used;
          if (e.dispensed) c.rations.push(e);
          if (!c.latest || e.t > c.latest.t) c.latest = e;
          if (e.form === 'Visit Form' && (!c.latestVisit || e.t > c.latestVisit.t)) c.latestVisit = e;
        } else if (used > 0) {
          unlinkedUsed += used;
        }
      });

      var EXIT_OUTCOMES = { recovered: 'Recovered', deceased: 'Died', non_response: 'Non-response', lost_for_follow_up: 'Lost to follow-up' };
      var counts = { enrolled: 0, enrolledAtScreening: 0, open: 0, referred: 0, exited: 0, byExit: {} };
      var usedExited = 0;
      var usedOpen = 0;
      var enrolDoseTotal = 0;
      var list = Object.keys(children).map(function (k) {
        var c = children[k];
        var v = c.latestVisit;
        c.status = 'open';
        if (v && v.defaultReason) c.status = 'Defaulted';
        else if (v && EXIT_OUTCOMES[v.outcome]) c.status = EXIT_OUTCOMES[v.outcome];
        else if (v && v.outcome === 'visit_referred') c.status = 'referred';
        c.exited = c.status !== 'open' && c.status !== 'referred';
        c.next = c.latest ? c.latest.next : null;
        c.recoveryCount = v && v.recoveryCount !== null ? v.recoveryCount : 0;
        c.visitNumber = v && v.visitNumber !== null ? v.visitNumber : 1;
        counts.enrolled += 1;
        if (!c.noScreening) {
          counts.enrolledAtScreening += 1;
          enrolDoseTotal += c.enrolDose;
        }
        if (c.exited) {
          counts.exited += 1;
          counts.byExit[c.status] = (counts.byExit[c.status] || 0) + 1;
          usedExited += c.used;
        } else {
          if (c.status === 'referred') counts.referred += 1;
          else counts.open += 1;
          usedOpen += c.used;
        }
        return c;
      });

      var t = model.totals;
      var issued = 0;
      model.workers.forEach(function (w) {
        if (w.ledger.length) issued += w.ledger[0].before + w.received;
      });
      // Sachets still needed = a course for each case not yet enrolled + the rest of the course for each
      // child in treatment. Two courses bound the estimate: the average of children who have finished (who recover fastest,
      // so a floor), and the protocol's longest course, 12 weekly visits of 14 sachets (a ceiling).
      var avgCourse = counts.exited ? usedExited / counts.exited : null;
      var maxCourse = NON_RESPONSE_VISIT * DOSE_PER_VISIT;
      var notYetEnrolled = Math.max(0, TARGET_CASES - counts.enrolled);
      function stillNeededFor(course) {
        var open = 0;
        list.forEach(function (c) {
          if (!c.exited) open += Math.max(0, course - c.used);
        });
        return { open: open, fresh: notYetEnrolled * course, total: open + notYetEnrolled * course };
      }
      var needLow = avgCourse === null ? null : stillNeededFor(avgCourse);
      var needHigh = stillNeededFor(maxCourse);
      var usedTotal = t.usedAll + nonEnrolledTests;

      // Chain of custody for the sachets given to households. Each ration is checked at the child's next
      // visit, where the FLW counts the empty sachets returned, the full ones left and any not returned;
      // those three should add up to the ration. A child's most recent ration has not been checked yet.
      var hh = { given: 0, latest: 0, earlier: 0, empties: 0, leftover: 0, missing: 0, reportedLost: 0, mismatch: 0, mismatchChecks: 0, checks: 0 };
      var hhByUser = {};
      list.forEach(function (c) {
        var r = c.rations.slice().sort(function (a, b) {
          return a.t < b.t ? -1 : a.t > b.t ? 1 : 0;
        });
        r.forEach(function (e, i) {
          hh.given += e.dispensed;
          if (i === r.length - 1) hh.latest += e.dispensed;
          if (i === 0) return;
          var prev = r[i - 1].dispensed;
          var accounted = (e.empties || 0) + (e.leftover || 0) + (e.missing || 0);
          hh.earlier += prev;
          hh.checks += 1;
          hh.empties += e.empties || 0;
          hh.leftover += e.leftover || 0;
          hh.missing += e.missing || 0;
          hh.reportedLost += e.misused || 0;
          hh.mismatch += prev - accounted;
          if (accounted !== prev) hh.mismatchChecks += 1;
          // The same check credited to the FLW who did it, for the FLW follow-up tab.
          var hu = hhByUser[e.username] || (hhByUser[e.username] = { checks: 0, mismatch: 0, mismatchChecks: 0 });
          hu.checks += 1;
          hu.mismatch += prev - accounted;
          if (accounted !== prev) hu.mismatchChecks += 1;
        });
      });
      var unaccountedFlw = issued - usedTotal - t.balance;
      var notARation = usedTotal - hh.given;
      var screenedNotEnrolled = screenings - counts.enrolledAtScreening;
      var withFlws = t.balance;
      var inStore = START_STOCK - issued;
      var left = inStore + withFlws;
      // Break-even: the longest average course (in visits) the sachets left cover for every remaining case --
      // the rest of the course for each child in treatment, and a whole course for each child still to enrol.
      var lo = 0, hi = maxCourse * 3;
      for (var it = 0; it < 40; it++) {
        var mid = (lo + hi) / 2;
        if (stillNeededFor(mid).total <= left) lo = mid;
        else hi = mid;
      }
      var affordableVisits = lo / DOSE_PER_VISIT;
      return {
        children: list,
        counts: counts,
        screenings: screenings,
        samScreened: samScreened,
        screeningsByUser: screeningsByUser,
        enrolledByUser: enrolledByUser,
        noEnrolScreening: noEnrolScreening,
        lastScreening: lastScreening,
        yieldRate: screenings ? counts.enrolledAtScreening / screenings : 0,
        appetitePerEnrolment: counts.enrolledAtScreening ? samScreened / counts.enrolledAtScreening : 1,
        avgEnrolDose: counts.enrolledAtScreening ? enrolDoseTotal / counts.enrolledAtScreening : DOSE_PER_VISIT,
        nonEnrolledTests: nonEnrolledTests,
        nonEnrolledAppDeducted: nonEnrolledAppDeducted,
        usedExited: usedExited,
        usedOpen: usedOpen,
        unlinkedUsed: unlinkedUsed,
        usedTotal: usedTotal,
        issued: issued,
        inStore: inStore,
        withFlws: withFlws,
        left: left,
        affordableVisits: affordableVisits,
        reconcileGap: START_STOCK - usedTotal - t.drops - left,
        hh: hh,
        hhByUser: hhByUser,
        unaccountedFlw: unaccountedFlw,
        notARation: notARation,
        screenedNotEnrolled: screenedNotEnrolled,
        avgCourse: avgCourse,
        maxCourse: maxCourse,
        notYetEnrolled: notYetEnrolled,
        avgUsedInTreatment: counts.open + counts.referred ? usedOpen / (counts.open + counts.referred) : 0,
        needLow: needLow,
        needHigh: needHigh,
      };
    },
    [model],
  );

  // The supervisor's week: what each FLW did, and what they need next week.
  var weekly = React.useMemo(
    function () {
      var asOf = model.asOf;
      if (!asOf) return null;
      var thisMon = mondayOf(asOf);
      var firstDay = '';
      model.events.forEach(function (e) {
        if (e.day && (!firstDay || e.day < firstDay)) firstDay = e.day;
      });
      var weeks = [];
      for (var m = mondayOf(firstDay); m <= thisMon; m = addDays(m, 7)) weeks.push(m);
      var mon = weekPick && weeks.indexOf(weekPick) >= 0 ? weekPick : thisMon;
      var sun = addDays(mon, 6);
      var fri = addDays(mon, 4);
      var fridayPassed = fri <= asOf;

      var inScope = function (u) {
        return community === 'all' || (filterDef && filterDef.communities.indexOf(communityOf[u]) >= 0);
      };
      // The week's stock account for each FLW, Monday to Friday (or to the latest data if Friday has not
      // come yet): held on Monday + received - given at screenings - given at follow-ups - app difference
      // - lowered between visits = held on Friday. App difference is where the phone took a different
      // number off its balance than the FLW entered as given; lowered between visits is whatever else
      // closes the account (a negative Stock Management entry, or a fall with no record at all).
      var cut = fridayPassed ? fri : asOf;
      var rows = {};
      function row(u) {
        if (!rows[u]) rows[u] = { username: u, opening: 0, received: 0, givenScreening: 0, givenFollowup: 0, appGap: 0, unaccounted: 0, takenOffRecorded: 0, closing: null, screenings: 0, followups: 0 };
        return rows[u];
      }
      model.workers.forEach(function (w) {
        if (!inScope(w.username)) return;
        var r = row(w.username);
        w.ledger.forEach(function (l, i) {
          if (l.day < mon) r.opening = l.after;
          if (l.day <= cut) r.closing = l.after;
          if (l.day < mon || l.day > cut) return;
          // The first entry's opening balance is the FLW's first issue of stock.
          if (i === 0) r.received += l.before;
          else if (l.change > 0) r.received += l.change;
          if (l.recorded > 0) r.received += l.recorded;
          if (l.recorded < 0) r.takenOffRecorded += -l.recorded;
        });
      });
      model.events.forEach(function (e) {
        if (!inScope(e.username) || e.day < mon || e.day > cut || e.form === 'Stock Management') return;
        var r = row(e.username);
        var given = (e.dispensed || 0) + e.appetite;
        if (e.form === 'Screening') {
          r.screenings += 1;
          r.givenScreening += given;
        }
        if (e.form === 'Visit Form') {
          r.followups += 1;
          r.givenFollowup += given;
        }
        if (e.after !== null && e.before !== null) r.appGap += e.before - given - e.after;
      });
      Object.keys(rows).forEach(function (u) {
        var r = rows[u];
        if (r.closing === null) return;
        r.unaccounted = r.opening + r.received - r.givenScreening - r.givenFollowup - r.appGap - r.closing;
      });

      // Next week's plan, from each open child's committed next-visit date and exit status.
      var thisSun = addDays(thisMon, 6);
      var nextMon = addDays(thisMon, 7);
      var nextSun = addDays(thisMon, 13);
      var plan = {};
      function p(u) {
        if (!plan[u]) {
          plan[u] = { username: u, open: 0, referred: 0, dueThisWeek: 0, exitsThisWeek: 0, dueNextWeek: 0, exitsNextWeek: 0 };
        }
        return plan[u];
      }
      model.workers.forEach(function (w) {
        if (inScope(w.username)) p(w.username);
      });
      prog.children.forEach(function (c) {
        if (c.exited || !inScope(c.username)) return;
        var x = p(c.username);
        if (c.status === 'referred') {
          x.referred += 1;
          return;
        }
        x.open += 1;
        var nextNo = c.visitNumber + 1;
        var exitsAtNext = c.recoveryCount >= 1 || nextNo >= NON_RESPONSE_VISIT;
        if (!c.next || c.next <= thisSun) {
          // Still to be seen this week (or overdue). Weekly visits mean they are due again next week unless they exit now.
          x.dueThisWeek += 1;
          if (exitsAtNext) x.exitsThisWeek += 1;
          else {
            x.dueNextWeek += 1;
            if (nextNo + 1 >= NON_RESPONSE_VISIT) x.exitsNextWeek += 1;
          }
        } else if (c.next <= nextSun) {
          x.dueNextWeek += 1;
          if (exitsAtNext) x.exitsNextWeek += 1;
        }
      });

      var balanceOf = {};
      model.workers.forEach(function (w) {
        balanceOf[w.username] = w.balance;
      });
      var planRows = Object.keys(plan).map(function (u) {
        var x = plan[u];
        x.yieldRate = enrolRatePct == null ? prog.yieldRate : enrolRatePct / 100;
        x.caseloadAfter = x.open - x.exitsThisWeek - x.exitsNextWeek;
        x.newNeeded = Math.max(0, targetCaseload - x.caseloadAfter);
        x.screeningsNeeded = x.newNeeded && x.yieldRate ? Math.ceil(x.newNeeded / x.yieldRate) : 0;
        x.appetiteTests = Math.ceil(x.newNeeded * prog.appetitePerEnrolment);
        x.sachetsFollowups = x.dueNextWeek * DOSE_PER_VISIT;
        x.sachetsEnrol = Math.ceil(x.newNeeded * prog.avgEnrolDose);
        x.subtotal = x.sachetsFollowups + x.sachetsEnrol + x.appetiteTests;
        x.buffer = Math.ceil((x.subtotal * bufferPct) / 100);
        x.need = x.subtotal + x.buffer;
        x.balanceNow = balanceOf[u] === undefined || balanceOf[u] === null ? 0 : balanceOf[u];
        x.stillToGive = x.dueThisWeek * DOSE_PER_VISIT;
        x.balanceMonday = Math.max(0, x.balanceNow - x.stillToGive);
        x.toIssue = Math.max(0, x.need - x.balanceMonday);
        return x;
      });

      function byName(a, b) {
        return String(nameOf[a.username] || a.username).localeCompare(String(nameOf[b.username] || b.username));
      }
      var weekRows = Object.keys(rows)
        .map(function (u) {
          return rows[u];
        })
        .sort(byName);
      planRows.sort(byName);
      var weekTotals = sumRows(weekRows, WEEK_KEYS);
      var planTotals = sumRows(planRows, PLAN_KEYS);
      return {
        weeks: weeks,
        mon: mon,
        sun: sun,
        fri: fri,
        cut: cut,
        fridayPassed: fridayPassed,
        thisMon: thisMon,
        thisSun: thisSun,
        nextMon: nextMon,
        nextSun: nextSun,
        weekRows: weekRows,
        weekTotals: weekTotals,
        planRows: planRows,
        planTotals: planTotals,
      };
    },
    [model, prog, community, communityOf, weekPick, targetCaseload, bufferPct, enrolRatePct, nameOf],
  );

  var chartRef = React.useRef(null);
  var chartInst = React.useRef(null);
  React.useEffect(
    function () {
      if (tab !== 'programme' || !chartRef.current || !window.Chart || !model.days.length) return;
      if (chartInst.current) chartInst.current.destroy();
      chartInst.current = new window.Chart(chartRef.current, {
        type: 'bar',
        data: {
          labels: model.days.map(fmtDate),
          datasets: [
            { type: 'line', label: 'Held by FLWs', data: model.onHand, borderColor: '#4338ca', backgroundColor: '#4338ca', yAxisID: 'y', tension: 0.2, pointRadius: 0, borderWidth: 2 },
            { label: 'Received', data: model.dailyIn, backgroundColor: '#86efac', yAxisID: 'y' },
            { label: 'Given out', data: model.dailyUse, backgroundColor: '#fca5a5', yAxisID: 'y' },
          ],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          interaction: { mode: 'index', intersect: false },
          plugins: { legend: { position: 'bottom' } },
          scales: { y: { beginAtZero: true, title: { display: true, text: 'Sachets' } } },
        },
      });
      return function () {
        if (chartInst.current) chartInst.current.destroy();
        chartInst.current = null;
      };
    },
    [model, tab],
  );

  function Tile(p) {
    return (
      <div className={'p-4 rounded-lg border ' + (p.tone || 'bg-white border-gray-200')}>
        <div className="text-2xl font-bold text-gray-900">{p.value}</div>
        <div className="text-sm text-gray-700">{p.label}</div>
        {p.sub ? <div className="text-xs text-gray-500 mt-1">{p.sub}</div> : null}
      </div>
    );
  }

  function TabButton(p) {
    var active = tab === p.id;
    return (
      <button
        onClick={function () {
          setTab(p.id);
        }}
        className={'px-4 py-2 text-sm font-medium border-b-2 ' + (active ? 'border-indigo-600 text-indigo-700' : 'border-transparent text-gray-600 hover:text-gray-900')}
      >
        {p.children}
      </button>
    );
  }

  if (!rawRows.length) {
    return (
      <div className="p-6 text-gray-600">
        Loading RUTF stock data… If this stays empty, the ledger pipeline returned no rows for this opportunity.
      </div>
    );
  }

  var t = model.totals;

  function Ledger(p) {
    var w = p.worker;
    var rows = w.ledger.slice().reverse();
    return (
      <div className="bg-gray-50 p-3">
        <div className="text-xs text-gray-600 mb-2">
          Every submission that changed stock, newest first. <b>Stock entry</b> is what the FLW entered on the Stock Management form{hqStatus === 'ok' ? '' : ' (not shown without CommCare HQ)'}.{' '}
          <b>Change with no record</b> is a change between two steps that nothing explains: a rise is stock received but not entered, a fall is the balance lowered with no record.
        </div>
        <div className="max-h-72 overflow-y-auto">
          <table className="min-w-full text-xs">
            <thead>
              <tr className="text-left text-gray-500">
                <th className="py-1 pr-3">Date</th>
                <th className="py-1 pr-3">Form</th>
                <th className="py-1 pr-3 text-right">Change with no record</th>
                <th className="py-1 pr-3 text-right">Before</th>
                <th className="py-1 pr-3 text-right">Stock entry</th>
                <th className="py-1 pr-3 text-right">Dispensed</th>
                <th className="py-1 pr-3 text-right">After</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(function (e, i) {
                return (
                  <tr key={i} className="border-t border-gray-200">
                    <td className="py-1 pr-3">{fmtDate(e.day)}</td>
                    <td className="py-1 pr-3">{e.form}{e.status && e.status !== 'approved' ? ' (' + e.status + ')' : ''}</td>
                    <td className={'py-1 pr-3 text-right ' + (e.change > 0 ? 'text-green-700 font-semibold' : e.change < 0 ? 'text-red-700 font-semibold' : 'text-gray-400')}>
                      {e.change === null ? '' : (e.change > 0 ? '+' : '') + e.change}
                    </td>
                    <td className="py-1 pr-3 text-right">{fmt(e.before)}</td>
                    <td className={'py-1 pr-3 text-right ' + (e.recorded < 0 ? 'text-orange-700 font-semibold' : '')}>
                      {e.recorded === null ? '' : (e.recorded > 0 ? '+' : '') + e.recorded}
                    </td>
                    <td className="py-1 pr-3 text-right">{fmt(e.dispensed)}</td>
                    <td className="py-1 pr-3 text-right font-medium">{fmt(e.after)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  // One bar split into parts that add up to the whole, with a key underneath.
  function StackBar(p) {
    return (
      <div>
        <div style={{ display: 'flex', background: '#e5e7eb', borderRadius: '9999px', height: '10px', overflow: 'hidden', marginTop: '12px' }}>
          {p.parts.map(function (s) {
            return <div key={s.label} title={s.label + ': ' + fmt(s.value)} style={{ width: Math.max(0, (s.value / p.total) * 100) + '%', background: s.color }}></div>;
          })}
        </div>
        <div className="gap-3 mt-3 text-sm" style={{ display: 'grid', gridTemplateColumns: 'repeat(' + p.parts.length + ', minmax(0, 1fr))' }}>
          {p.parts.map(function (s) {
            return (
              <div key={s.label}>
                <div className="font-semibold text-gray-900">
                  <span style={{ display: 'inline-block', width: '10px', height: '10px', borderRadius: '2px', background: s.color, marginRight: '6px' }}></span>
                  {fmt(s.value)}
                </div>
                <div className="text-xs text-gray-700">
                  {s.label} ({fmtPct(s.value, p.total, 1)})
                </div>
                {s.sub ? <div className="text-xs text-gray-500 mt-0.5">{s.sub}</div> : null}
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  function Section(p) {
    return (
      <div className="space-y-3">
        <div>
          <div className="text-lg font-semibold text-gray-900">{p.title}</div>
          <div className="text-sm text-gray-600">{p.intro}</div>
        </div>
        {p.children}
      </div>
    );
  }

  // One handoff in the chain of custody: where the sachets that reached this step went next.
  function Step(p) {
    return (
      <div className="bg-white p-4 rounded-xl border border-gray-200">
        <div className="flex items-baseline gap-2">
          <span className="text-xs font-semibold text-gray-500">STEP {p.n}</span>
          <span className="font-semibold text-gray-900">
            {p.title}: {fmt(p.total)}
          </span>
        </div>
        <StackBar total={p.total} parts={p.parts} />
        {p.note ? <div className="text-xs text-gray-500 mt-3">{p.note}</div> : null}
      </div>
    );
  }

  var COLOR = { path: '#14b8a6', held: '#a5b4fc', waiting: '#d1d5db', loss: '#f97316', query: '#f59e0b' };
  var c = prog.counts;
  var hh = prog.hh;
  var spareHigh = prog.left - prog.needHigh.total;
  var spareLow = prog.needLow ? prog.left - prog.needLow.total : null;
  // Break-even, in visits: what the sachets left cover per remaining case on average. Coloured against the pace
  // so far: green when it is at or above the visits finished children needed, red below, blue before any has finished.
  var affordV = Math.floor(prog.affordableVisits * 10) / 10;
  var affordText = affordV % 1 === 0 ? String(affordV) : affordV.toFixed(1);
  var finishedV = prog.avgCourse != null ? prog.avgCourse / DOSE_PER_VISIT : null;
  var affordClass =
    affordV >= NON_RESPONSE_VISIT || (finishedV !== null && affordV >= finishedV)
      ? 'bg-green-50 border-green-200 text-green-800'
      : finishedV === null
      ? 'bg-indigo-50 border-indigo-200 text-indigo-800'
      : 'bg-red-50 border-red-200 text-red-800';
  function spareText(n) {
    return n >= 0 ? fmt(n) + ' spare' : fmt(-n) + ' short';
  }
  var flwDrops = model.totals.drops;
  var flwAppGap = prog.unaccountedFlw - flwDrops - model.totals.takenOffRecorded;
  // Drops between visits are CBI's to explain (returned to the store? a recount?); the app difference is a known app problem.
  // Split them when the app difference is a net loss; otherwise one part keeps the bar adding up.
  var dropsToConfirm = flwAppGap >= 0 ? flwDrops + model.totals.takenOffRecorded : prog.unaccountedFlw;
  var issuedParts = [
    { label: 'Given out', value: prog.usedTotal, color: COLOR.path, sub: 'Rations to households, plus appetite tests' },
    { label: 'Held by FLWs now', value: prog.withFlws, color: COLOR.held, sub: 'Latest phone balances' },
    { label: 'Lowered between visits: CBI to confirm', value: dropsToConfirm, color: COLOR.query, sub: 'Balance went down with no Screening or Visit Form to explain it' },
  ];
  if (flwAppGap > 0) {
    issuedParts.push({ label: 'App difference', value: flwAppGap, color: COLOR.loss, sub: 'The app took more off at a visit than the FLW entered as given' });
  }
  var inTreatment = c.open + c.referred;

  var programmeTab = (
    <div className="space-y-8">
      <Section title="1. Will we have enough?" intro="How far the programme has got towards its 500 cases, and whether the stock left covers the rest.">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="bg-white p-4 rounded-xl border border-gray-200">
            <div className="text-sm font-semibold text-gray-900">Cases</div>
            <div className="mt-2 text-3xl font-bold text-gray-900">
              {fmt(c.enrolled)} <span className="text-base font-normal text-gray-600">of {fmt(TARGET_CASES)} cases reached</span>
            </div>
            <div className="text-sm text-gray-700">
              {fmtPct(c.enrolled, TARGET_CASES, 0)} of the target enrolled so far; {fmt(c.exited)} {c.exited === 1 ? 'has' : 'have'} finished treatment and {fmt(inTreatment)} {inTreatment === 1 ? 'is' : 'are'} mid-treatment.
            </div>
            <StackBar
              total={TARGET_CASES}
              parts={[
                { label: 'Finished treatment', value: c.exited, color: '#16a34a' },
                { label: 'In treatment now' + (c.referred ? ', plus ' + c.referred + ' referred' : ''), value: inTreatment, color: COLOR.held },
                { label: 'Not yet enrolled', value: prog.notYetEnrolled, color: COLOR.waiting },
              ]}
            />
            <div className="text-xs text-gray-500 mt-3">
              {Object.keys(c.byExit).length
                ? 'Finished: ' +
                  Object.keys(c.byExit)
                    .map(function (k) {
                      return c.byExit[k] + ' ' + k.toLowerCase();
                    })
                    .join(', ') +
                  '. '
                : ''}
              {prog.noEnrolScreening
                ? prog.noEnrolScreening + ' children in treatment have follow-up visits but no enrolling Screening in Connect’s data; they are counted from their visits.'
                : ''}
            </div>
          </div>
          <div className="bg-white p-4 rounded-xl border border-gray-200">
            <div className="text-sm font-semibold text-gray-900">RUTF sachets</div>
            <div className="mt-2 text-3xl font-bold text-gray-900">
              {fmt(prog.left)} <span className="text-base font-normal text-gray-600">of {fmt(START_STOCK)} left</span>
            </div>
            <div className="text-sm text-gray-700">
              {fmtPct(prog.left, START_STOCK, 0)} of the starting stock is still available: {fmt(prog.inStore)} not yet issued and {fmt(prog.withFlws)} held by FLWs.
            </div>
            <div
              className={
                'text-xs mt-3 rounded px-3 py-2 border ' +
                affordClass
              }
            >
              <div className="font-semibold mb-1">Is what&rsquo;s left enough to finish the {fmt(inTreatment)} in treatment and treat the {fmt(prog.notYetEnrolled)} not yet enrolled?</div>
              <div>
                {affordV >= NON_RESPONSE_VISIT
                  ? 'Yes, even if every child needs the full ' + NON_RESPONSE_VISIT + ' visits.'
                  : 'Yes, provided they need ' + affordText + ' visits or fewer on average (' + fmt(Math.floor(prog.affordableVisits * DOSE_PER_VISIT)) + ' sachets each).'}
              </div>
              {finishedV !== null ? (
                <div>
                  The {fmt(c.exited)} children who have finished needed {finishedV.toFixed(1)} visits on average ({fmt(prog.avgCourse)} sachets); at that pace about {fmt(prog.needLow.total)} sachets
                  are needed, {spareText(spareLow)}.
                </div>
              ) : (
                <div>No child has finished treatment yet, so there is no pace to compare with.</div>
              )}
              <div className="text-gray-600 mt-1">
                A remaining case is a child in treatment (counting the visits they have already had) or a child still to enrol; a visit uses up to {DOSE_PER_VISIT} sachets.
                Children in treatment have had {fmt(prog.avgUsedInTreatment)} sachets each so far. The children who finish first are the ones who recover fastest, so the average
                course is likely to rise as more finish.
              </div>
            </div>
          </div>
        </div>
      </Section>

      <Section
        title="2. Can we account for every sachet?"
        intro="Each step follows the sachets that reached it, so every step adds up to the one before. Losses show where they happened, in orange. Amber is for CBI to confirm."
      >
        <div className="bg-amber-50 border border-amber-200 rounded-lg p-4 text-sm text-amber-900">
          <b>For CBI to confirm:</b> {fmt(dropsToConfirm)} sachets came off FLWs&rsquo; phone balances between visits, {model.drops.length} times, with no
          Screening or Visit Form to explain them. This data cannot tell us what they were. Did FLWs hand these sachets back to the programme store, did they recount
          their stock, or was a receipt typed in as the new balance? If they went back to the store, the store holds that many more than &ldquo;Not yet issued&rdquo;
          shows below. Each FLW&rsquo;s figure is under FLW stock follow-up.
        </div>
        <Step
          n={1}
          title="Starting stock"
          total={START_STOCK}
          parts={[
            { label: 'Issued to FLWs', value: prog.issued, color: COLOR.path, sub: 'Opening balances plus every restock' },
            { label: 'Not yet issued', value: prog.inStore, color: COLOR.waiting, sub: 'Still in the programme store' },
          ]}
        />
        <Step
          n={2}
          title="Issued to FLWs"
          total={prog.issued}
          parts={issuedParts}
          note={
            'Lowered between visits: ' +
            fmt(dropsToConfirm) +
            ' sachets from the ' +
            model.drops.length +
            ' times an FLW’s phone balance went down between visits with no visit to explain it, most likely a Stock Management entry. ' +
            (flwAppGap > 0 ? 'App difference: ' + fmt(flwAppGap) + ' where the app took more off at a visit than the FLW entered as given, a known app problem. ' : '') +
            'Each FLW’s figures are on the FLW follow-up tab.'
          }
        />
        <Step
          n={3}
          title="Given out"
          total={prog.usedTotal}
          parts={[
            { label: 'Distributed at earlier visits', value: hh.earlier, color: COLOR.path, sub: 'Checked at the child’s next visit' },
            { label: 'Distributed at most recent visit', value: hh.latest, color: COLOR.waiting, sub: 'Checked at the next visit' },
            { label: 'Appetite tests and other', value: prog.notARation, color: COLOR.held, sub: 'Opened, not handed over as a ration' },
          ]}
          note={
            'A ration is checked at the child’s next visit, so each child’s most recent ration has not been checked yet. For the ' +
            fmt(c.exited) +
            ' children who have finished treatment that is their exit ration, which is never checked.'
          }
        />
        <Step
          n={4}
          title="Distributed at earlier visits"
          total={hh.earlier}
          parts={[
            { label: 'Empty sachets returned', value: hh.empties, color: COLOR.path, sub: 'Collected from the caregiver: eaten' },
            { label: 'Still in the home', value: hh.leftover, color: COLOR.held, sub: 'Full sachets left from the ration' },
            {
              label: 'Not returned by household',
              value: hh.missing,
              color: COLOR.loss,
              sub: 'No empty or full sachet shown' + (hh.reportedLost ? '; a reason was given for ' + fmt(hh.reportedLost) : ''),
            },
            {
              label: hh.mismatch >= 0 ? 'Count didn’t add up' : 'Counted more than given',
              value: Math.abs(hh.mismatch),
              color: COLOR.query,
              sub: 'In ' + fmt(hh.mismatchChecks) + ' of ' + fmt(hh.checks) + ' checks',
            },
          ]}
          note="At each follow-up visit the FLW collects the empty sachets, counts the full sachets left, and records how many sachets the household could not show at all (neither empty nor full), with a reason if the caregiver gives one (lost, shared, sold or spoiled). Together these should equal the ration given. Where they do not, including checks where the FLW recorded sachets as not returned although the empty and full sachets already made up the whole ration, the difference is shown on its own: a counting or entry slip at the check rather than RUTF going astray."
        />
        <div className="bg-white p-4 rounded-xl border border-gray-200">
          <div className="font-semibold text-gray-900">Day by day: stock held by FLWs, received and given out</div>
          <div className="text-xs text-gray-500 mb-2">
            The line is what all FLWs hold together at the end of each day; the bars are what they received and what they gave out that day.
          </div>
          <div style={{ height: '280px' }}>
            <canvas ref={chartRef}></canvas>
          </div>
        </div>
      </Section>

      <Section title="3. What did the RUTF achieve?" intro="The same sachets given out, split by who they were for.">
        <div className="bg-white rounded-xl border border-gray-200 overflow-x-auto">
          <table className="min-w-full text-sm">
            <thead className="bg-gray-50 text-left text-gray-600">
              <tr>
                <th className="px-3 py-2">For</th>
                <th className="px-3 py-2 text-right">Number</th>
                <th className="px-3 py-2 text-right">Sachets</th>
                <th className="px-3 py-2 text-right">Sachets each</th>
                <th className="px-3 py-2 text-right">Share of given out</th>
              </tr>
            </thead>
            <tbody>
              <tr className="border-t border-gray-100">
                <td className="px-3 py-2">
                  <div className="font-medium text-gray-900">Children who finished treatment</div>
                  <div className="text-xs text-gray-500">
                    {Object.keys(c.byExit)
                      .map(function (k) {
                        return c.byExit[k] + ' ' + k.toLowerCase();
                      })
                      .join(', ') || 'None yet'}
                  </div>
                </td>
                <td className="px-3 py-2 text-right">{fmt(c.exited)}</td>
                <td className="px-3 py-2 text-right">{fmt(prog.usedExited)}</td>
                <td className="px-3 py-2 text-right font-semibold">{c.exited ? fmt(prog.usedExited / c.exited) : '—'}</td>
                <td className="px-3 py-2 text-right">{fmtPct(prog.usedExited, prog.usedTotal)}</td>
              </tr>
              <tr className="border-t border-gray-100">
                <td className="px-3 py-2">
                  <div className="font-medium text-gray-900">Children still in treatment</div>
                  <div className="text-xs text-gray-500">Sachets so far; their courses are not finished</div>
                </td>
                <td className="px-3 py-2 text-right">{fmt(inTreatment)}</td>
                <td className="px-3 py-2 text-right">{fmt(prog.usedOpen)}</td>
                <td className="px-3 py-2 text-right font-semibold">{inTreatment ? fmt(prog.usedOpen / inTreatment) : '—'}</td>
                <td className="px-3 py-2 text-right">{fmtPct(prog.usedOpen, prog.usedTotal)}</td>
              </tr>
              <tr className="border-t border-gray-100">
                <td className="px-3 py-2">
                  <div className="font-medium text-gray-900">Screening children who did not enrol</div>
                  <div className="text-xs text-gray-500">Only children meeting the SAM criteria get an appetite test (1 sachet)</div>
                </td>
                <td className="px-3 py-2 text-right">{fmt(prog.screenedNotEnrolled)} screened</td>
                <td className="px-3 py-2 text-right">{fmt(prog.nonEnrolledTests)}</td>
                <td className="px-3 py-2 text-right font-semibold">{prog.screenedNotEnrolled ? fmt(prog.nonEnrolledTests / prog.screenedNotEnrolled, 3) : '—'}</td>
                <td className="px-3 py-2 text-right">{fmtPct(prog.nonEnrolledTests, prog.usedTotal)}</td>
              </tr>
              {prog.unlinkedUsed ? (
                <tr className="border-t border-gray-100">
                  <td className="px-3 py-2">
                    <div className="font-medium text-gray-900">Not linked to an enrolled child</div>
                  </td>
                  <td className="px-3 py-2 text-right"></td>
                  <td className="px-3 py-2 text-right">{fmt(prog.unlinkedUsed)}</td>
                  <td className="px-3 py-2 text-right"></td>
                  <td className="px-3 py-2 text-right">{fmtPct(prog.unlinkedUsed, prog.usedTotal)}</td>
                </tr>
              ) : null}
              <tr className="border-t border-gray-300 bg-gray-50 font-semibold">
                <td className="px-3 py-2">Total given out</td>
                <td className="px-3 py-2 text-right"></td>
                <td className="px-3 py-2 text-right">{fmt(prog.usedTotal)}</td>
                <td className="px-3 py-2 text-right"></td>
                <td className="px-3 py-2 text-right">100%</td>
              </tr>
            </tbody>
          </table>
          {prog.nonEnrolledAppDeducted > prog.nonEnrolledTests ? (
            <div className="px-4 py-3 text-xs text-gray-500">
              For the {fmt(prog.nonEnrolledTests)} appetite test{prog.nonEnrolledTests === 1 ? '' : 's'} on a child who did not enrol, the app took {fmt(prog.nonEnrolledAppDeducted)} sachets off the FLW&rsquo;s
              phone balance, as if the child had been enrolled, so that phone shows less stock than the FLW holds.
            </div>
          ) : null}
        </div>
      </Section>
    </div>
  );

  var w = weekly;
  function communityBtn(id, label) {
    var active = community === id;
    return (
      <button
        key={id}
        onClick={function () {
          setCommunity(id);
        }}
        className={'px-3 py-1.5 text-xs font-medium rounded-full border ' + (active ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-white text-gray-600 border-gray-300 hover:bg-gray-50')}
      >
        {label}
      </button>
    );
  }
  var unmatchedNames = (function () {
    if (!filterDef) return [];
    var present = {};
    workers.forEach(function (x) {
      present[x.name] = true;
    });
    return FLW_COMMUNITY_ROSTER.filter(function (r) {
      return filterDef.communities.indexOf(r.community) >= 0 && !present[r.name];
    }).map(function (r) {
      return r.name;
    });
  })();

  // A filter that covers more than one community shows each as its own group with a subtotal.
  var groupBy = filterDef && filterDef.communities.length > 1 ? filterDef.communities : null;
  function grouped(list) {
    if (!groupBy) return [{ community: null, rows: list }];
    return groupBy.map(function (cm) {
      return {
        community: cm,
        rows: list.filter(function (r) {
          return communityOf[r.username] === cm;
        }),
      };
    });
  }
  function GroupHeader(p) {
    return (
      <tr className="border-t border-gray-300 bg-indigo-50">
        <td colSpan={p.cols} className="px-3 py-2 font-semibold text-indigo-900">
          {communityLabel(p.community)}
          <span className="font-normal text-indigo-800">
            {' '}
            · {p.count} FLW{p.count === 1 ? '' : 's'}
          </span>
        </td>
      </tr>
    );
  }

  var Th = function (p) {
    return <th className={'px-3 py-2 ' + (p.left ? 'text-left' : 'text-right')}>{p.children}</th>;
  };
  var Td = function (p) {
    return <td className={'px-3 py-2 ' + (p.left ? 'text-left' : 'text-right') + (p.strong ? ' font-semibold' : '')}>{p.children}</td>;
  };

  // Shared by the Weekly plan and FLW follow-up tabs, so a supervisor stays in their group.
  var filterBar = props.embedded ? (unmatchedNames.length ? (
    <div className="text-xs text-yellow-800 bg-yellow-50 border border-yellow-200 rounded px-3 py-2">
      {unmatchedNames.length} FLW name{unmatchedNames.length === 1 ? '' : 's'} on the {filterDef ? filterDef.label : ''} list did not match a worker, so{' '}
      {unmatchedNames.length === 1 ? 'that FLW is' : 'those FLWs are'} missing: {unmatchedNames.join(', ')}.
    </div>
  ) : null) : (
    <div className="bg-white p-4 rounded-xl border border-gray-200 space-y-3">
      <div className="flex gap-2 flex-wrap">
        {communityBtn('all', 'All communities')}
        {COMMUNITY_FILTERS.map(function (f) {
          return communityBtn(f.id, f.label);
        })}
      </div>
      {unmatchedNames.length ? (
        <div className="text-xs text-yellow-800 bg-yellow-50 border border-yellow-200 rounded px-3 py-2">
          {unmatchedNames.length} FLW name{unmatchedNames.length === 1 ? '' : 's'} on the {filterDef ? filterDef.label : ''} list did not match a worker on this opportunity, so{' '}
          {unmatchedNames.length === 1 ? 'that FLW is' : 'those FLWs are'} missing: {unmatchedNames.join(', ')}.
        </div>
      ) : null}
    </div>
  );

  function HowTo(p) {
    return (
      <div className="p-4 space-y-2 border-b border-gray-100">
        <div className="font-semibold text-gray-900">{p.title}</div>
        <div className="text-sm text-gray-700">{p.children}</div>
      </div>
    );
  }

  var weekEnd = w ? (w.fridayPassed ? 'Friday ' + fmtDate(w.fri) : fmtDate(model.asOf) + ' (latest data)') : '';
  function signed(n) {
    return n > 0 ? '+' + fmt(n) : n < 0 ? '−' + fmt(-n) : '0';
  }
  function accountRow(r, key, label, strongName) {
    return (
      <tr key={key} className={label ? 'border-t border-gray-200 bg-gray-50 font-semibold' : 'border-t border-gray-100'}>
        <Td left strong={strongName}>
          {label || nameOf[r.username] || r.username}
        </Td>
        <Td left>{label ? '' : communityLabel(communityOf[r.username])}</Td>
        <Td>{fmt(r.opening)}</Td>
        <Td>{r.received ? '+' + fmt(r.received) : '0'}</Td>
        <Td>{r.givenScreening ? '−' + fmt(r.givenScreening) : '0'}</Td>
        <Td>{r.givenFollowup ? '−' + fmt(r.givenFollowup) : '0'}</Td>
        <td className="px-3 py-2 text-right text-gray-500">{signed(-r.appGap)}</td>
        <td className={'px-3 py-2 text-right ' + (r.unaccounted ? 'text-orange-700 font-semibold' : '')}>
          {signed(-r.unaccounted)}
          {r.takenOffRecorded ? <div className="text-xs font-normal text-gray-500">{fmt(r.takenOffRecorded)} recorded</div> : null}
        </td>
        <Td strong>{r.closing === null && !label ? '—' : fmt(r.closing)}</Td>
      </tr>
    );
  }

  var weeklyTab = !w ? null : (
    <div className="space-y-6">
      {filterBar}
      <div className="bg-white p-4 rounded-xl border border-gray-200 flex items-center gap-2 text-sm">
        <label className="text-gray-600">Week:</label>
        <select
          value={w.mon}
          onChange={function (e) {
            setWeekPick(e.target.value);
          }}
          className="border border-gray-300 rounded px-3 py-1.5 text-sm"
        >
          {w.weeks
            .slice()
            .reverse()
            .map(function (m) {
              return (
                <option key={m} value={m}>
                  {fmtDate(m)} – {fmtDate(addDays(m, 6))}
                  {m === w.thisMon ? ' (this week)' : ''}
                </option>
              );
            })}
        </select>
      </div>

      <div className="bg-white rounded-xl border border-gray-200 overflow-x-auto">
        <HowTo title={'1. Check each FLW’s stock for the week of ' + fmtDate(w.mon) + ': what they should be holding on ' + weekEnd}>
          Count each FLW&rsquo;s sachets and compare them with the last column. <b>Lowered between visits</b>: the phone balance went down with no visit to explain it, so ask the FLW
          why (CBI to confirm where those sachets went). <b>App difference</b>: a known app error, not the FLW&rsquo;s doing.
          {w.fridayPassed ? null : (
            <div className="text-xs text-gray-500 mt-1">Friday has not happened yet, so this week&rsquo;s figures run to the latest data ({fmtDate(model.asOf)}).</div>
          )}
        </HowTo>
        <table className="min-w-full text-sm">
          <thead className="bg-gray-50 text-gray-600">
            <tr className="text-xs">
              <th colSpan={2}></th>
              <th colSpan={7} className="px-3 pt-2 text-center font-semibold text-gray-700 border-b border-gray-200">
                Sachets
              </th>
            </tr>
            <tr>
              <Th left>FLW</Th>
              <Th left>Community</Th>
              <Th>Held on Monday</Th>
              <Th>+ Received</Th>
              <Th>− Given at screenings</Th>
              <Th>− Given at follow-ups</Th>
              <Th>± App difference</Th>
              <Th>− Lowered between visits</Th>
              <Th>= Held on {w.fridayPassed ? 'Friday' : fmtDate(model.asOf)}</Th>
            </tr>
          </thead>
          <tbody>
            {grouped(w.weekRows).map(function (g) {
              return (
                <React.Fragment key={g.community || 'all'}>
                  {g.community ? <GroupHeader cols={9} community={g.community} count={g.rows.length} /> : null}
                  {g.rows.map(function (r) {
                    return accountRow(r, r.username, null, true);
                  })}
                  {g.community ? accountRow(sumRows(g.rows, WEEK_KEYS), 'sub-' + g.community, communityLabel(g.community) + ' subtotal') : null}
                </React.Fragment>
              );
            })}
            {accountRow(w.weekTotals, 'total', groupBy ? 'Total, ' + filterDef.label : 'Total')}
          </tbody>
        </table>
      </div>

      <div className="bg-white rounded-xl border border-gray-200 overflow-x-auto">
        <HowTo title={'2. Decide how much to issue each FLW for next week, ' + fmtDate(w.nextMon) + ' – ' + fmtDate(w.nextSun)}>
          The <b>To issue</b> column is how many sachets to give each FLW on Monday. Reading left to right, it works out how many children each FLW will see next week, how many new children they
          need to enrol to get back to the target caseload, the sachets all of that needs, and then takes off what the FLW should still hold on Monday. Change the target caseload, enrolment rate or buffer
          below and every column updates. How each column is worked out is under the table.
          {prog.lastScreening && daysBetween(prog.lastScreening, model.asOf) >= 7 ? (
            <div className="text-xs text-yellow-800 bg-yellow-50 border border-yellow-200 rounded px-3 py-2 mt-2">
              No Screening has been submitted since {fmtDate(prog.lastScreening)} ({daysBetween(prog.lastScreening, model.asOf)} days), so caseloads only fall as children exit. The new enrolments
              below are what it would take to bring each FLW back to {targetCaseload}.
            </div>
          ) : null}
          <div className="flex flex-wrap items-center gap-4 text-sm mt-2">
            <label className="flex items-center gap-2 text-gray-700">
              Target caseload per FLW
              <input
                type="number"
                min="0"
                value={targetCaseload}
                onChange={function (e) {
                  setTargetCaseload(Math.max(0, Number(e.target.value) || 0));
                }}
                className="border border-gray-300 rounded px-2 py-1 w-20"
              />
            </label>
            <label className="flex items-center gap-2 text-gray-700">
              Enrolment rate %
              <input
                type="number"
                min="0"
                step="0.1"
                value={enrolRatePct == null ? Math.round(prog.yieldRate * 1000) / 10 : enrolRatePct}
                onChange={function (e) {
                  setEnrolRatePct(e.target.value === '' ? null : Math.max(0.1, Number(e.target.value) || 0.1));
                }}
                className="border border-gray-300 rounded px-2 py-1 w-20"
              />
              <span className="text-xs text-gray-500">of children screened who enrol (programme so far: {fmtPct(prog.yieldRate, 1)})</span>
            </label>
            <label className="flex items-center gap-2 text-gray-700">
              Buffer %
              <input
                type="number"
                min="0"
                value={bufferPct}
                onChange={function (e) {
                  setBufferPct(Math.max(0, Number(e.target.value) || 0));
                }}
                className="border border-gray-300 rounded px-2 py-1 w-20"
              />
            </label>
          </div>
        </HowTo>
        <table className="min-w-full text-sm">
          <thead className="bg-gray-50 text-gray-600">
            <tr className="text-xs">
              <th></th>
              <th colSpan={6} className="px-3 pt-2 text-center font-semibold text-gray-700 border-b border-gray-200">
                Children (cases)
              </th>
              <th colSpan={1} className="px-3 pt-2 text-center font-semibold text-gray-700 border-b border-gray-200 border-l">
                Screening
              </th>
              <th colSpan={5} className="px-3 pt-2 text-center font-semibold text-gray-700 border-b border-gray-200 border-l">
                Sachets needed next week
              </th>
              <th colSpan={2} className="px-3 pt-2 text-center font-semibold text-gray-700 border-b border-gray-200 border-l">
                Issue
              </th>
            </tr>
            <tr>
              <Th left>FLW</Th>
              <Th>Open cases now</Th>
              <Th>Still to visit this week</Th>
              <Th>Expected exits (this wk / next wk)</Th>
              <Th>Follow-ups due next week</Th>
              <Th>Caseload after exits</Th>
              <Th>New enrolments to reach {targetCaseload}</Th>
              <th className="px-3 py-2 text-right border-l border-gray-200">Screenings needed</th>
              <th className="px-3 py-2 text-right border-l border-gray-200">Follow-ups</th>
              <Th>New enrolments</Th>
              <Th>Appetite tests</Th>
              <Th>Buffer ({bufferPct}%)</Th>
              <Th>Total need</Th>
              <th className="px-3 py-2 text-right border-l border-gray-200">Expected Monday balance</th>
              <Th>To issue</Th>
            </tr>
          </thead>
          <tbody>
            {grouped(w.planRows).map(function (g) {
              var sub = sumRows(g.rows, PLAN_KEYS);
              return (
                <React.Fragment key={g.community || 'all'}>
                  {g.community ? <GroupHeader cols={15} community={g.community} count={g.rows.length} /> : null}
                  {g.rows.map(function (x) {
                    return planRow(x, x.username, null);
                  })}
                  {g.community ? planRow(sub, 'sub-' + g.community, communityLabel(g.community) + ' subtotal') : null}
                </React.Fragment>
              );
            })}
            {planRow(w.planTotals, 'total', groupBy ? 'Total, ' + filterDef.label : 'Total')}
          </tbody>
        </table>
        <div className="p-4 text-xs text-gray-600 space-y-2 border-t border-gray-100">
          <div className="font-semibold text-gray-800">How each column is worked out</div>
          <div>
            <b>Still to visit this week:</b> open children whose committed next visit is on or before Sunday {fmtDate(w.thisSun)}, including overdue ones. Each needs a {DOSE_PER_VISIT}-sachet ration before
            Monday.
          </div>
          <div>
            <b>Expected exits:</b> a child exits as recovered after two visits in a row that meet the Protocol 7.1 exit criteria (MUAC 125 mm or more, no oedema, passes the appetite test, no referral,
            weight rising). The app counts qualifying visits in a row; a child whose last visit was the first qualifying one is expected to exit at their next visit. A child whose next visit is their{' '}
            {NON_RESPONSE_VISIT}th is expected to exit as non-response. Exits only free a slot; the exit visit itself still gets a ration of up to {DOSE_PER_VISIT} sachets.
          </div>
          <div>
            <b>Follow-ups due next week:</b> children seen this week who are not exiting (visits are weekly, so they are due again), plus children whose committed next visit falls next week.
          </div>
          <div>
            <b>Caseload after exits</b> = open cases now − expected exits this week − expected exits next week. <b>New enrolments</b> = target caseload − caseload after exits (never below 0).
          </div>
          <div>
            <b>Screenings needed</b> = new enrolments ÷ the enrolment rate above, rounded up. The same rate is used for every FLW. It starts at the programme&rsquo;s rate so far
            ({fmtPct(prog.yieldRate, 1)}: {fmt(prog.counts.enrolledAtScreening)} enrolled of {fmt(prog.screenings)} screened); change it to plan with a different rate.
          </div>
          <div>
            <b>Sachets:</b> follow-ups × {DOSE_PER_VISIT}; new enrolments × {fmt(prog.avgEnrolDose, 1)} (the average first dose given at enrolment so far); one sachet per appetite test, at{' '}
            {fmt(prog.appetitePerEnrolment, 2)} tests per enrolment (only children meeting SAM criteria are tested: {fmt(prog.samScreened)} tested for {fmt(prog.counts.enrolledAtScreening)} enrolled). Buffer ={' '}
            {bufferPct}% of that subtotal, rounded up. <b>Total need</b> = the three sachet columns + buffer.
          </div>
          <div>
            <b>Expected Monday balance</b> = the FLW&rsquo;s phone balance now − {DOSE_PER_VISIT} sachets for each child still to visit this week (never below 0). <b>To issue</b> = total need − expected Monday
            balance (never below 0). The plan does not know about screenings or restocks still to come this week.
          </div>
        </div>
      </div>
    </div>
  );

  function planRow(x, key, label) {
    return (
      <tr key={key} className={label ? 'border-t border-gray-200 bg-gray-50 font-semibold' : 'border-t border-gray-100'}>
        <Td left strong>
          {label || nameOf[x.username] || x.username}
        </Td>
        <Td>
          {x.open}
          {x.referred ? <span className="text-xs text-gray-500"> (+{x.referred} referred)</span> : null}
        </Td>
        <Td>{x.dueThisWeek}</Td>
        <Td>
          {x.exitsThisWeek} / {x.exitsNextWeek}
        </Td>
        <Td>{x.dueNextWeek}</Td>
        <Td>{x.caseloadAfter}</Td>
        <Td strong>{x.newNeeded}</Td>
        <td className="px-3 py-2 text-right border-l border-gray-200 font-semibold">{x.screeningsNeeded}</td>
        <td className="px-3 py-2 text-right border-l border-gray-200">{fmt(x.sachetsFollowups)}</td>
        <Td>{fmt(x.sachetsEnrol)}</Td>
        <Td>{fmt(x.appetiteTests)}</Td>
        <Td>{fmt(x.buffer)}</Td>
        <Td strong>{fmt(x.need)}</Td>
        <td className="px-3 py-2 text-right border-l border-gray-200">{fmt(x.balanceMonday)}</td>
        <Td strong>{fmt(x.toIssue)}</Td>
      </tr>
    );
  }

  // FLW follow-up: one row per FLW with every sign that their stock needs a conversation.
  var flwRows = model.workers
    .filter(function (x) {
      return community === 'all' || (filterDef && filterDef.communities.indexOf(communityOf[x.username]) >= 0);
    })
    .map(function (x) {
      var hu = prog.hhByUser[x.username] || { checks: 0, mismatch: 0, mismatchChecks: 0 };
      var issuedTo = x.ledger.length ? x.ledger[0].before + x.received : 0;
      return {
        username: x.username,
        worker: x,
        balance: x.balance,
        lastUpdate: x.lastUpdate,
        staleDays: x.staleDays,
        issued: issuedTo,
        restocks: x.restockCount,
        lastRestock: x.lastRestock,
        given: x.usedAll,
        unaccounted: x.dropTotal + x.takenOffRecorded,
        takenOffRecorded: x.takenOffRecorded,
        notReturned: x.missing,
        reason: x.misused,
        reasons: x.reasons,
        mismatch: hu.mismatch,
        mismatchChecks: hu.mismatchChecks,
        checks: hu.checks,
        overProtocol: x.overProtocol,
        underProtocol: x.underProtocol,
        protocolChecked: x.protocolChecked,
      };
    })
    .sort(function (a, b) {
      var d = b.unaccounted + b.notReturned + Math.abs(b.mismatch) - (a.unaccounted + a.notReturned + Math.abs(a.mismatch));
      return d || String(nameOf[a.username] || a.username).localeCompare(String(nameOf[b.username] || b.username));
    });
  var flwTotals = sumRows(flwRows, ['issued', 'given', 'unaccounted', 'takenOffRecorded', 'notReturned', 'reason', 'mismatch', 'mismatchChecks', 'checks', 'balance']);
  var staleCount = flwRows.filter(function (r) {
    return r.staleDays !== null && r.staleDays > STALE_DAYS;
  }).length;

  var flwTab = (
    <div className="space-y-6">
      {filterBar}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <Tile
          value={fmt(flwTotals.unaccounted)}
          label="Lowered between visits"
          sub={
            hqStatus === 'ok'
              ? fmt(flwTotals.takenOffRecorded) + ' recorded on the Stock Management form; ' + fmt(flwTotals.unaccounted - flwTotals.takenOffRecorded) + ' with no record'
              : 'Came off the balance other than at a visit. CBI to confirm where it went'
          }
          tone={flwTotals.unaccounted ? 'bg-amber-50 border-amber-200' : 'bg-white border-gray-200'}
        />
        <Tile value={fmt(flwTotals.notReturned)} label="Not returned by household" sub="Neither an empty nor a full sachet shown at the next visit" tone={flwTotals.notReturned ? 'bg-orange-50 border-orange-200' : 'bg-white border-gray-200'} />
        <Tile value={fmt(Math.abs(flwTotals.mismatch))} label="Count didn’t add up" sub={'In ' + fmt(flwTotals.mismatchChecks) + ' of ' + fmt(flwTotals.checks) + ' household checks'} tone={flwTotals.mismatch ? 'bg-yellow-50 border-yellow-200' : 'bg-white border-gray-200'} />
        <Tile value={staleCount} label={'Balances older than ' + STALE_DAYS + ' days'} sub="No stock-changing visit since; the balance may be out of date" />
      </div>
      <div className="bg-white rounded-xl border border-gray-200 overflow-x-auto">
        <HowTo title="Which FLWs to follow up on stock, and why">
          FLWs with the most stock to explain are at the top. <b>Lowered between visits</b> is where the FLW&rsquo;s phone balance went down with no Screening or Visit Form to explain it
          {hqStatus === 'ok' ? ' (the part they recorded on the Stock Management form is shown under it)' : ''}; <b>Not returned by household</b>{' '}
          is sachets a household could not show at the next visit; <b>Count didn&rsquo;t add up</b> is checks where the empty, full and not-returned sachets did not equal the ration given, usually a
          counting slip. Click an FLW to see every visit and stock entry that changed their stock, newest first.
        </HowTo>
        <table className="min-w-full text-sm">
          <thead className="bg-gray-50 text-gray-600">
            <tr>
              <Th left>FLW</Th>
              <Th left>Community</Th>
              <Th>Held now</Th>
              <Th left>Balance as of</Th>
              <Th>Issued to date</Th>
              <Th left>Last restock</Th>
              <Th>Given out</Th>
              <Th>Lowered between visits</Th>
              <Th>Not returned by household</Th>
              <Th left>Reason given</Th>
              <Th>Count didn&rsquo;t add up</Th>
              <Th>Doses above / below protocol</Th>
            </tr>
          </thead>
          <tbody>
            {flwRows.map(function (r) {
              var isOpen = openWorker === r.username;
              var reasons = Object.keys(r.reasons)
                .map(function (k) {
                  return k.replace(/_/g, ' ') + ' (' + r.reasons[k] + ')';
                })
                .join(', ');
              return (
                <React.Fragment key={r.username}>
                  <tr
                    className={'border-t border-gray-100 cursor-pointer hover:bg-gray-50 ' + (isOpen ? 'bg-indigo-50' : '')}
                    onClick={function () {
                      setOpenWorker(isOpen ? null : r.username);
                    }}
                  >
                    <Td left strong>
                      <span className="text-gray-400 text-xs mr-2">{isOpen ? '▾' : '▸'}</span>
                      {nameOf[r.username] || r.username}
                    </Td>
                    <Td left>{communityLabel(communityOf[r.username])}</Td>
                    <Td strong>{fmt(r.balance)}</Td>
                    <td className={'px-3 py-2 ' + (r.staleDays > STALE_DAYS ? 'text-orange-700' : '')}>
                      {fmtDate(r.lastUpdate)}
                      {r.staleDays > STALE_DAYS ? ' (' + r.staleDays + 'd ago)' : ''}
                    </td>
                    <Td>{fmt(r.issued)}</Td>
                    <Td left>{r.lastRestock ? fmtDate(r.lastRestock.day) + ' (+' + fmt(r.lastRestock.amount) + ')' : '—'}</Td>
                    <Td>{fmt(r.given)}</Td>
                    <td className={'px-3 py-2 text-right ' + (r.unaccounted ? 'text-orange-700 font-semibold' : '')}>
                      {fmt(r.unaccounted)}
                      {r.takenOffRecorded ? <div className="text-xs font-normal text-gray-500">{fmt(r.takenOffRecorded)} recorded</div> : null}
                    </td>
                    <td className={'px-3 py-2 text-right ' + (r.notReturned ? 'text-orange-700 font-semibold' : '')}>{fmt(r.notReturned)}</td>
                    <td className="px-3 py-2 text-xs text-gray-600">{reasons || '—'}</td>
                    <td className={'px-3 py-2 text-right ' + (r.mismatch ? 'text-yellow-800 font-semibold' : '')}>
                      {r.mismatch ? fmt(Math.abs(r.mismatch)) + ' in ' + r.mismatchChecks + ' check' + (r.mismatchChecks === 1 ? '' : 's') : '0'}
                    </td>
                    <Td>{r.protocolChecked ? r.overProtocol + ' / ' + r.underProtocol + ' of ' + r.protocolChecked : '—'}</Td>
                  </tr>
                  {isOpen ? (
                    <tr>
                      <td colSpan={12}>
                        <Ledger worker={r.worker} />
                      </td>
                    </tr>
                  ) : null}
                </React.Fragment>
              );
            })}
            <tr className="border-t border-gray-300 bg-gray-50 font-semibold">
              <Td left>Total</Td>
              <Td left></Td>
              <Td>{fmt(flwTotals.balance)}</Td>
              <Td left></Td>
              <Td>{fmt(flwTotals.issued)}</Td>
              <Td left></Td>
              <Td>{fmt(flwTotals.given)}</Td>
              <Td>{fmt(flwTotals.unaccounted)}</Td>
              <Td>{fmt(flwTotals.notReturned)}</Td>
              <Td left>{flwTotals.reason ? fmt(flwTotals.reason) + ' with a reason' : ''}</Td>
              <Td>{fmt(Math.abs(flwTotals.mismatch))}</Td>
              <Td></Td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  );

  var notesTab = (
    <div className="bg-white p-6 rounded-lg border border-gray-200 text-sm text-gray-700 space-y-4 max-w-3xl">
      <div>
        <div className="font-semibold text-gray-900">Where all the numbers come from</div>
        <p className="mt-1">
          Each FLW&rsquo;s phone keeps a running RUTF balance. Every Visit Form and every enrolling Screening records that balance before and after the visit, so this page shows what each phone
          believes the FLW holds. All submissions count, including rejected and over-limit visits, because the sachets left the FLW&rsquo;s hands either way; this is why sachet totals here can differ
          from dashboards that count approved visits only. Enrolling Screenings appear twice in Connect&rsquo;s data (one form updates two cases), so each submission is counted once. Data runs to{' '}
          {fmtDate(model.asOf)} ({fmt(model.rowCount)} rows, {fmt(model.eventCount)} submissions).
        </p>
      </div>
      <div>
        <div className="font-semibold text-gray-900">Restocks and balances lowered between visits</div>
        <p className="mt-1">
          FLWs record sachets received from their supervisor on the Stock Management form. Connect does not receive that form, so this page reads it from CommCare HQ, which needs the viewer to be
          signed in to CommCare HQ. Its &ldquo;sachets received&rdquo; question has no minimum, so a negative entry takes stock off the balance: a recount correction or stock handed back.
          Where the balance changes between two steps and nothing explains it, the change is still counted: a rise as stock received, a fall as the balance lowered between visits with no record.
          Without CommCare HQ every restock is worked out this way, dated to the next visit rather than the day the stock arrived.
          {hqStatus === 'ok' ? ' Read from CommCare HQ now: ' + fmt(model.entryCount) + ' Stock Management entries.' : ''}
        </p>
      </div>
      {props.audience === 'supervisor' ? null : <div>
        <div className="font-semibold text-gray-900">Programme</div>
        <p className="mt-1">
          The programme started with {fmt(START_STOCK)} sachets to treat {fmt(TARGET_CASES)} children. Sachets left = not yet issued to FLWs ({fmt(START_STOCK)} − every FLW&rsquo;s opening balance and
          restocks) + what FLWs hold now. A child has finished treatment when their latest follow-up visit records recovered, died, non-response, lost to follow-up or default; a referred child still
          counts as in treatment. The chain of custody follows the sachets through four handoffs, and each step adds up to the one before.
        </p>
      </div>}
      <div>
        <div className="font-semibold text-gray-900">Weekly plan</div>
        <p className="mt-1">
          The stock check runs Monday to Friday. Held on Monday is the FLW&rsquo;s balance at the end of the previous week. App difference is, for each visit, the balance before − sachets given −
          the balance after: the amount the app took off beyond (or short of) what the FLW entered. Lowered between visits is whatever else closes the account, so every row adds up. The issue plan
          explains each of its columns under the table.
        </p>
      </div>
      <div>
        <div className="font-semibold text-gray-900">FLW follow-up</div>
        <p className="mt-1">
          Lowered between visits is where an FLW&rsquo;s balance went down other than at a Screening or Visit Form: a negative Stock Management entry (recorded), or a fall between two
          steps that nothing explains (no record). Every Screening and Visit Form that changes the balance is already counted, so the only other thing on the phone that lowers it is a Stock
          Management entry. What those entries were is for CBI to confirm: stock handed back to the programme store, a recount, or a receipt typed in as the
          new balance. Not returned by household is the number the FLW records when a household cannot show a sachet from the last ration as either empty or
          full; the reason column is the caregiver&rsquo;s explanation for some of those, not extra sachets. Doses above or below protocol compare each follow-up ration with the app&rsquo;s recommended
          amount (2 sachets a day until the next visit, minus any left over).
        </p>
      </div>
      <div>
        <div className="font-semibold text-gray-900">Communities</div>
        <p className="mt-1">
          Communities come from the FLW roster. Gwange 1 and Maimusari also have a shared filter because they collect RUTF from one place; the tables still show each as its own group.
          An FLW whose Connect name does not match the roster exactly shows no community and appears only under &ldquo;All communities&rdquo;.
        </p>
      </div>
    </div>
  );

  // A short answer for the manager's Overview: is the RUTF left enough to finish treatment and reach the target?
  var enoughText =
    affordV >= NON_RESPONSE_VISIT
      ? 'The RUTF left will be enough to reach the target, even if every child needs the full ' + NON_RESPONSE_VISIT + ' visits'
      : 'The RUTF left will be enough to reach the target, provided the ' + fmt(inTreatment) + ' children in treatment and the ' +
        fmt(prog.notYetEnrolled) + ' still to enrol need ' + affordText + ' visits or fewer on average';
  var enoughVerdict = [
    enoughText,
    affordV >= NON_RESPONSE_VISIT || (finishedV !== null && affordV >= finishedV)
      ? 'bg-green-50 border-green-200 text-green-800'
      : finishedV === null
      ? 'bg-indigo-50 border-indigo-200 text-indigo-800'
      : 'bg-red-50 border-red-200 text-red-800',
  ];
  var headline = (
    <div className="space-y-3">
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '0.75rem' }}>
        <div className="bg-white p-3 rounded-lg border border-gray-200">
          <div className="text-2xl font-bold text-gray-900">{fmt(prog.left)}</div>
          <div className="text-sm text-gray-600">of {fmt(START_STOCK)} sachets left</div>
          <div className="text-xs text-gray-500 mt-0.5">{fmt(prog.inStore)} not yet issued · {fmt(prog.withFlws)} held by FLWs</div>
        </div>
        <div className={'p-3 rounded-lg border ' + enoughVerdict[1]}>
          <div className="text-sm font-semibold">{enoughVerdict[0]}</div>
          <div className="text-xs mt-1">
            Target: {fmt(TARGET_CASES)} children.{' '}
            {finishedV !== null
              ? 'Children who have finished needed ' + finishedV.toFixed(1) + ' visits on average' + (affordV >= finishedV ? ', so at that pace there is enough.' : ', more than the RUTF left allows.')
              : 'No child has finished treatment yet to compare with.'}
          </div>
        </div>
      </div>
      <div className="text-xs text-gray-600 space-y-0.5">
        <div>
          A visit uses up to {DOSE_PER_VISIT} sachets. For children in treatment, the visits they have already had count towards their average.
        </div>
      </div>
    </div>
  );

  var body = tab === 'headline' ? headline : tab === 'programme' ? programmeTab : tab === 'weekly' ? weeklyTab : tab === 'flw' ? flwTab : notesTab;
  if (props.embedded) {
    return (
      <div className="space-y-4">
        <div className="text-xs text-gray-500">Stock data up to {fmtDate(model.asOf)}. Counts every visit, including rejected ones, because the sachets left the FLW either way.</div>
        {body}
      </div>
    );
  }
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-bold text-gray-900">RUTF stock</h1>
        <div className="text-sm text-gray-600">RUTF stock and cases for the programme, each FLW and each week. Data up to {fmtDate(model.asOf)}.</div>
        {hqStatus === 'loading' ? (
          <div className="text-xs text-gray-500 mt-1">
            Reading the FLWs&rsquo; Stock Management entries from CommCare HQ&hellip; until they arrive, restocks are worked out from changes in the phone balance.
          </div>
        ) : hqStatus === 'ok' ? (
          <div className="text-xs text-gray-500 mt-1">
            Restocks and reductions come from the FLWs&rsquo; own Stock Management entries in CommCare HQ ({fmt(model.entryCount)} entries).
          </div>
        ) : hqStatus === 'auth' || hqStatus === 'error' ? (
          <div className="text-xs text-yellow-800 bg-yellow-50 border border-yellow-200 rounded px-3 py-2 mt-2">
            {hqStatus === 'auth' ? (
              <span>
                <a href={entryMeta.auth_authorize_url || '/labs/commcare/initiate/'} className="underline font-semibold">
                  Sign in to CommCare HQ
                </a>{' '}
                to see the FLWs&rsquo; recorded Stock Management entries.
              </span>
            ) : (
              <span>
                The FLWs&rsquo; Stock Management entries could not be read from CommCare HQ{entries.message ? ' (' + entries.message.slice(0, 160) + ')' : ''}.
              </span>
            )}{' '}
            Until then, restocks are worked out from changes in the phone balance, and balances lowered between visits cannot be split into recorded and unrecorded.
          </div>
        ) : null}
      </div>
      <div className="flex border-b border-gray-200">
        <TabButton id="programme">Programme</TabButton>
        <TabButton id="weekly">Weekly plan</TabButton>
        <TabButton id="flw">FLW follow-up</TabButton>
        <TabButton id="notes">How this works</TabButton>
      </div>
      {tab === 'programme' ? programmeTab : tab === 'weekly' ? weeklyTab : tab === 'flw' ? flwTab : notesTab}
    </div>
  );
}

// Supervisor observations, from the Supervisor Observation Checklist on the Supervisor opportunity
// (2348, pipeline 27861). Shared by the manager and nurse supervisor pages.
// IND-12: share of active FLWs observed at least once in the month; green 67%+, red below 33%.
var OBS_BANDS = { green: 67, red: 33 };

function obsNorm(s) { return String(s || '').toLowerCase().replace(/[^a-z]+/g, ' ').trim(); }

function obsDistance(a, b) {
    var prev = [], i, j;
    for (j = 0; j <= b.length; j++) prev.push(j);
    for (i = 1; i <= a.length; i++) {
        var cur = [i];
        for (j = 1; j <= b.length; j++) {
            cur.push(Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)));
        }
        prev = cur;
    }
    return prev[b.length];
}

// What the supervisor saw the FLW get wrong at one observed visit.
function obsIssues(r) {
    var out = [];
    if (r.muac_matches === 'no') out.push('MUAC did not match');
    if (r.muac_technique === 'not_correct') out.push('MUAC technique');
    if (r.weight_matches === 'no') out.push('Weight did not match');
    if (r.weight_technique === 'not_correct') out.push('Weighing technique');
    if (r.oedema_matches === 'no') out.push('Oedema did not match');
    if (r.appetite_matches === 'no') out.push('Appetite test did not match');
    var ds = String(r.danger_signs || '');
    if (ds.indexOf('missed') >= 0) out.push('Missed a danger sign');
    if (ds.indexOf('flagged') >= 0) out.push('Flagged a danger sign that was not there');
    if (r.growth_progress === 'shortfall_missed') out.push('Missed slow growth');
    return out;
}

// The same words in any order ("Oche Job" and "JOB OCHE"), or a shorter name of two words or more whose words
// all appear in a longer one ("Lydia Maina" and "Yana Lydia Maina"). A word may differ by one letter.
function obsSameWords(a, b) {
    var ta = a.split(' '), tb = b.split(' ');
    var small = ta.length <= tb.length ? ta : tb, big = ta.length <= tb.length ? tb : ta;
    if (small.length < 2) return false;
    return small.every(function (w) {
        return big.some(function (x) { return x === w || (w.length >= 4 && x.length >= 4 && obsDistance(w, x) <= 1); });
    });
}

// flws: [{username, name, community}]. Each observation is matched to an FLW by name, ignoring case and
// spacing, then to the one FLW whose name is within 2 letters (the checklist's FLW list spells some names
// differently from Connect). Anything left is returned as unmatched rather than dropped.
function buildObservations(rows, flws, todayStr) {
    var monthStart = todayStr.slice(0, 8) + '01';
    var d = new Date(todayStr + 'T00:00:00Z');
    var weekStart = new Date(d.getTime() - ((d.getUTCDay() + 6) % 7) * 86400000).toISOString().slice(0, 10);
    var byNorm = {};
    flws.forEach(function (f) { byNorm[obsNorm(f.name)] = f; });
    function match(name) {
        var n = obsNorm(name);
        if (!n) return null;
        if (byNorm[n]) return byNorm[n];
        var best = null, bestD = 3, tie = false;
        flws.forEach(function (f) {
            var dist = obsDistance(n, obsNorm(f.name));
            if (dist < bestD) { best = f; bestD = dist; tie = false; } else if (dist === bestD) tie = true;
        });
        if (best && !tie) return best;
        // Not spelled alike: the same words in another order, or a name with a word left out. Only when exactly one FLW fits.
        var found = null, many = false;
        flws.forEach(function (f) {
            if (obsSameWords(n, obsNorm(f.name))) { if (found) many = true; found = f; }
        });
        return found && !many ? found : null;
    }
    var seen = {};
    var byUser = {};
    flws.forEach(function (f) {
        byUser[f.username] = { username: f.username, name: f.name, community: f.community, screening: 0, followup: 0, total: 0, thisMonth: 0, last: null, issues: 0 };
    });
    var list = [], unmatched = [];
    (rows || []).forEach(function (r) {
        var key = r.instance_id || r.id;
        if (seen[key]) return;
        seen[key] = true;
        var day = String(r.date_of_visit || r.visit_date || '').slice(0, 10);
        var type = String(r.visit_type || '').indexOf('screening') === 0 ? 'screening' : 'followup';
        var f = match(r.flw_observed);
        var o = { day: day, type: type, chc: r.visit_type === 'screening_with_chc', name: r.flw_observed, community: r.community,
            childAbsent: r.child_present === 'not_present', issues: obsIssues(r), flw: f };
        if (!f) { unmatched.push(o); return; }
        var u = byUser[f.username];
        u[type] += 1;
        u.total += 1;
        if (day >= monthStart) u.thisMonth += 1;
        if (!u.last || day > u.last) u.last = day;
        u.issues += o.issues.length ? 1 : 0;
        list.push(o);
    });
    list.sort(function (a, b) { return a.day < b.day ? 1 : a.day > b.day ? -1 : 0; });
    var users = Object.keys(byUser).map(function (k) { return byUser[k]; });
    return {
        byUser: byUser, users: users, list: list, unmatched: unmatched, monthStart: monthStart, weekStart: weekStart,
        total: list.length,
        thisMonth: list.filter(function (o) { return o.day >= monthStart; }),
        notObservedThisMonth: users.filter(function (u) { return u.thisMonth === 0; }).length,
        neverObserved: users.filter(function (u) { return u.total === 0; }).length,
    };
}

function ObservationsPanel(props) {
    var obs = props.obs;
    var active = props.activeUsers || {};
    var isManager = props.audience === 'manager';
    var users = obs.users.slice().sort(function (a, b) {
        if ((a.total === 0) !== (b.total === 0)) return a.total === 0 ? -1 : 1;
        if (a.thisMonth !== b.thisMonth) return a.thisMonth - b.thisMonth;
        return String(a.name).localeCompare(String(b.name));
    });
    var activeUsers = obs.users.filter(function (u) { return active[u.username]; });
    var observedActive = activeUsers.filter(function (u) { return u.thisMonth > 0; }).length;
    var pct = activeUsers.length ? Math.round((observedActive / activeUsers.length) * 100) : null;
    var pctColor = pct == null ? 'gray' : pct >= OBS_BANDS.green ? 'green' : pct < OBS_BANDS.red ? 'red' : 'amber';
    var monthScreening = obs.thisMonth.filter(function (o) { return o.type === 'screening'; }).length;
    var monthFollowup = obs.thisMonth.length - monthScreening;
    var withIssues = obs.thisMonth.filter(function (o) { return o.issues.length; });
    var monthName = new Date(obs.monthStart + 'T00:00:00Z').toLocaleDateString('en-GB', { month: 'long', timeZone: 'UTC' });
    var grid = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: '0.75rem' };
    var th = 'px-3 py-2 text-xs font-medium text-gray-500 uppercase';

    var communities = {};
    obs.users.forEach(function (u) {
        var c = u.community || 'other';
        if (!communities[c]) communities[c] = { community: c, flws: 0, observedMonth: 0, week: 0, month: 0, total: 0 };
        communities[c].flws += 1;
        if (u.thisMonth > 0) communities[c].observedMonth += 1;
    });
    obs.list.forEach(function (o) {
        var c = (o.flw && o.flw.community) || 'other';
        if (!communities[c]) return;
        communities[c].total += 1;
        if (o.day >= obs.monthStart) communities[c].month += 1;
        if (o.day >= obs.weekStart) communities[c].week += 1;
    });
    var commRows = Object.keys(communities).sort().map(function (k) { return communities[k]; });
    function label(c) { return c === 'other' ? 'No community' : String(c).replace(/_/g, ' '); }

    return (
        <div className="space-y-4">
            <div style={grid}>
                <Kpi label={'FLWs observed in ' + monthName} value={pct == null ? '—' : pct + '%'} color={pctColor}
                    subtitle={observedActive + ' of ' + activeUsers.length + ' FLWs working this month · green ' + OBS_BANDS.green + '%+, red below ' + OBS_BANDS.red + '%'} />
                <Kpi label={'Observations in ' + monthName} value={obs.thisMonth.length} color={obs.thisMonth.length ? 'blue' : 'red'}
                    subtitle={monthScreening + ' screening · ' + monthFollowup + ' follow-up'} />
                <Kpi label="FLWs never observed" value={obs.neverObserved} color={obs.neverObserved ? 'red' : 'green'}
                    subtitle={'of ' + obs.users.length + ' FLWs'} />
                <Kpi label={'Observations with something to coach, ' + monthName} value={withIssues.length} color={withIssues.length ? 'amber' : 'gray'}
                    subtitle="a reading that did not match, a technique, or a missed sign" />
            </div>

            {isManager && (
                <div className="bg-white rounded-xl border border-gray-200">
                    <div className="px-4 py-3 border-b border-gray-100">
                        <h3 className="text-base font-semibold text-gray-900">Observations by supervisor</h3>
                        <p className="text-xs text-gray-500 mt-1">Each nurse supervisor covers one community, so this is one row per supervisor.</p>
                    </div>
                    <div style={{ overflowX: 'auto' }}>
                        <table className="min-w-full text-sm">
                            <thead className="bg-gray-50"><tr>
                                <th className={th + ' text-left'}>Community</th>
                                <th className={th + ' text-right'}>This week</th>
                                <th className={th + ' text-right'}>{monthName}</th>
                                <th className={th + ' text-right'}>Since the start</th>
                                <th className={th + ' text-right'}>FLWs observed in {monthName}</th>
                            </tr></thead>
                            <tbody className="divide-y divide-gray-100">
                                {commRows.map(function (c) {
                                    return (
                                        <tr key={c.community} style={c.total === 0 ? { background: '#fef2f2' } : null}>
                                            <td className="px-3 py-2 font-medium text-gray-900">{label(c.community)}</td>
                                            <td className="px-3 py-2 text-right">{c.week}</td>
                                            <td className="px-3 py-2 text-right">{c.month}</td>
                                            <td className="px-3 py-2 text-right">{c.total === 0 ? <Badge color="red">0</Badge> : c.total}</td>
                                            <td className="px-3 py-2 text-right">{c.observedMonth} of {c.flws}</td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>
                </div>
            )}

            <div className="bg-white rounded-xl border border-gray-200">
                <div className="px-4 py-3 border-b border-gray-100">
                    <h3 className="text-base font-semibold text-gray-900">Observations per FLW</h3>
                    <p className="text-xs text-gray-500 mt-1">
                        How many of each FLW's visits a supervisor has watched, screening and follow-up visits separately. FLWs never observed are at the top, in red.
                    </p>
                </div>
                <div style={{ overflowX: 'auto' }}>
                    <table className="min-w-full text-sm">
                        <thead className="bg-gray-50"><tr>
                            <th className={th + ' text-left'}>FLW</th>
                            <th className={th + ' text-left'}>Community</th>
                            <th className={th + ' text-right'}>Screening</th>
                            <th className={th + ' text-right'}>Follow-up</th>
                            <th className={th + ' text-right'}>{monthName}</th>
                            <th className={th + ' text-left'}>Last observed</th>
                            <th className={th + ' text-right'}>To coach</th>
                        </tr></thead>
                        <tbody className="divide-y divide-gray-100">
                            {users.map(function (u) {
                                var tint = u.total === 0 ? { background: '#fef2f2' } : u.thisMonth === 0 ? { background: '#fffbeb' } : null;
                                return (
                                    <tr key={u.username} style={tint}>
                                        <td className="px-3 py-2 font-medium text-gray-900" style={{ wordBreak: 'break-word' }}>
                                            {u.name} {u.total === 0 && <Badge color="red">Not observed yet</Badge>}
                                        </td>
                                        <td className="px-3 py-2 text-gray-600">{label(u.community || 'other')}</td>
                                        <td className="px-3 py-2 text-right">{u.screening}</td>
                                        <td className="px-3 py-2 text-right">{u.followup}</td>
                                        <td className="px-3 py-2 text-right">{u.thisMonth === 0 && u.total > 0 ? <Badge color="amber">0</Badge> : u.thisMonth}</td>
                                        <td className="px-3 py-2 text-gray-600" style={{ whiteSpace: 'nowrap' }}>{u.last || '—'}</td>
                                        <td className="px-3 py-2 text-right">{u.issues ? <Badge color="amber">{u.issues}</Badge> : 0}</td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                </div>
            </div>

            <div className="bg-white rounded-xl border border-gray-200 p-4">
                <h3 className="text-base font-semibold text-gray-900">What to coach</h3>
                <p className="text-xs text-gray-500 mt-1 mb-2">
                    Observed visits where the supervisor's own reading did not match the FLW's, the technique was not right, or the FLW missed a danger sign or slow growth. Most recent first.
                </p>
                {obs.list.filter(function (o) { return o.issues.length; }).length === 0 ? (
                    <div className="text-sm text-gray-600">{obs.total ? 'Nothing so far: every observed reading matched and every technique was right.' : 'No observations yet.'}</div>
                ) : (
                    <div className="space-y-2">
                        {obs.list.filter(function (o) { return o.issues.length; }).slice(0, 40).map(function (o, i) {
                            return (
                                <div key={i} className="border border-amber-200 bg-amber-50 rounded px-3 py-2 text-sm">
                                    <div className="font-medium text-gray-900">{o.flw.name} · {o.type === 'screening' ? 'screening' : 'follow-up'} · {o.day}</div>
                                    <div className="mt-1 flex flex-wrap gap-1">{o.issues.map(function (x) { return <Badge key={x} color="amber">{x}</Badge>; })}</div>
                                </div>
                            );
                        })}
                    </div>
                )}
            </div>

            {obs.unmatched.length > 0 && (
                <div className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded px-3 py-2">
                    {obs.unmatched.length} observation{obs.unmatched.length === 1 ? '' : 's'} named an FLW we could not match to an FLW on this opportunity,
                    so {obs.unmatched.length === 1 ? 'it is' : 'they are'} not counted above: {obs.unmatched.map(function (o) { return o.name + ' (' + o.day + ')'; }).join(', ')}.
                    The checklist's FLW list may spell the name differently from Connect.
                </div>
            )}

            <div className="text-xs text-gray-500 px-1">
                From the Supervisor Observation Checklist that nurse supervisors fill in on the Supervisor opportunity. Counted by the date of the observed visit, whatever the submission's review status.
                Observations made in CommCare before the checklist moved to Connect (from 28 Sep) are included from CBI's export.
                FLWs working this month are those with at least one visit since {obs.monthStart}.
            </div>
        </div>
    );
}

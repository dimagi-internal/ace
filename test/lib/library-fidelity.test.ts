// lib/library-fidelity.ts: the check that what ACE built matches what was picked in the PovGrad
// library. Fixtures are the real build (dimagi-team/trickleup-povgrad run 20261214-1730); the
// library documents are generated from apps/povgrad-library/data, as the run's inputs were.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  isLibraryProgramJson,
  libraryExpectations,
  checkPddFidelity,
  checkAppFidelity,
  scoreFidelity,
  enrichProgramJson,
  expectedForms,
  fidelityQAOutcomes,
  parseStruck,
  parseOptionsNotUsed,
  parseLessonTables,
  parseCurriculum,
  parseHqOnlyForms,
  units,
  type AppSnapshot,
  type LibraryProgramJson,
} from '../../lib/library-fidelity';
import { loadGenerator, loadLib } from '../../scripts/povgrad/lib.js';
import { buildFromScratch } from '../apps/povgrad-library/build-from-scratch';

const FIX = join(__dirname, '..', 'fixtures', 'library-fidelity');
const gen = loadGenerator();
const cat = loadLib();
const pack = gen.buildInputPack(cat, 'smallholder-seasonal-v07', { libraryVersion: 'test' }) as Record<string, unknown>;
const docs = { pdd: String(pack.pdd), curriculum: String(pack.curriculum), common: String(pack.common) };
const pjNew = pack.program_json as unknown as LibraryProgramJson;
const pjOld = JSON.parse(readFileSync(join(FIX, 'program-2.2.1.json'), 'utf8')) as LibraryProgramJson;
const builtPdd = readFileSync(join(FIX, 'trickleup-povgrad-20261214-1730-idea-to-pdd.source.md'), 'utf8');

describe('detecting a library program.json', () => {
  it('accepts the 2.2.1 format and the 2.3.0 source marker; refuses anything else', () => {
    expect(isLibraryProgramJson(pjOld)).toBe(true);
    expect(isLibraryProgramJson(pjNew)).toBe(true);
    expect(pjNew.source).toBe('povgrad-library');
    expect(isLibraryProgramJson({ format: 'something-else/1', components: [] })).toBe(false);
    expect(isLibraryProgramJson(null)).toBe(false);
  });
});

describe('reading the library documents', () => {
  it('finds the not-used options, the lesson tables, the curriculum and the struck wording', () => {
    expect(parseOptionsNotUsed(docs.pdd)).toContain('Business group formation');
    const lessons = parseLessonTables(docs.pdd);
    expect(lessons.filter((l) => l.role === 'coach')).toHaveLength(19);
    expect(lessons.filter((l) => l.role === 'enum')).toHaveLength(6);
    const cur = parseCurriculum(docs.curriculum);
    expect(cur.sessions.filter((s) => s.kind === 'core')).toHaveLength(12);
    expect(parseStruck(docs.pdd).some((t) => t.startsWith('a Door not completed saved within 15 m'))).toBe(true);
  });

  it('matches within a sentence or a table cell, never across a paragraph', () => {
    expect(units('One. Two three; four\n| five | Six. Seven eight |')).toEqual(['One.', 'Two three', 'four', 'five', 'Six.', 'Seven eight']);
  });
});

describe('expectations', () => {
  it('cover every chosen option, set choice, criterion, lesson, session, display name, Standard range and struck passage', () => {
    const ex = libraryExpectations(pjNew, docs);
    const n = (c: string) => ex.filter((e) => e.category === c).length;
    expect(n('module_option')).toBe(16);
    expect(n('criterion')).toBe(7);
    expect(n('learn_lesson')).toBe(25);
    expect(n('display_name')).toBe(2);
    expect(n('curriculum')).toBe(16); // the title + 12 core + 3 financial education
    expect(n('standard')).toBe(1);
    expect(n('shared_section')).toBe(1);
    expect(n('struck_absent')).toBeGreaterThan(15);
    expect(n('setting_value') + n('placeholder_kept')).toBeGreaterThan(70);
    expect(ex.find((e) => e.id === 'shared:range')!.match.phrases).toEqual(['H1 to H8']);
  });

  it('read the same from the 2.2.1 program.json plus its documents as from the 2.3.0 one', () => {
    const ids = (pj: LibraryProgramJson) => libraryExpectations(pj, docs).map((e) => e.id).filter((i) => !i.startsWith('token:')).sort();
    expect(ids(pjOld)).toEqual(ids(pjNew));
  });
});

// Each expectation is judged on its own, and judging them all against a whole PDD takes seconds. So the
// built PDD is checked in full once, here, and a test about a few expectations passes only those.
const runExpectations = libraryExpectations(pjOld, docs);
const findings = checkPddFidelity(runExpectations, builtPdd);

describe('the PDD Phase 1 wrote (run 20261214-1730)', () => {
  const score = scoreFidelity(findings);

  it('carries or delegates everything, except the one struck rule it states as live (ace#3691)', () => {
    const drift = findings.filter((f) => f.status === 'conflict' || f.status === 'leaked');
    expect(drift.map((f) => f.id)).toEqual([expect.stringMatching(/^struck:door-completed-saved-within-15/)]);
    expect(drift[0].evidence[0]).toContain('and a Door not completed saved within 15 m of a survey saved the same day');
    expect(findings.filter((f) => f.status === 'missing')).toEqual([]);
    expect(score.score).toBeGreaterThan(9.5);
    expect(score.score).toBeLessThan(10);
  });

  it('finds every chosen option and both display names stated, not just pointed at', () => {
    for (const f of findings.filter((x) => x.category === 'module_option' || x.category === 'display_name')) expect(f.status, f.id).toBe('carried');
  });

  it('catches a changed value, a renamed group, and a not-used option built', () => {
    const edited = builtPdd
      .replace('15 to 25 members', '10 to 20 members')
      .replace(/farmer group/g, 'savings club')
      .replace('## 4. Entity Lifecycle', 'The coach also runs the Business group formation form each month.\n\n## 4. Entity Lifecycle');
    const ids = ['setting:savings.vsla#0/group-size', 'display:group', 'not-used:Business group formation'];
    const f = checkPddFidelity(runExpectations.filter((e) => ids.includes(e.id)), edited);
    const by = (id: string) => f.find((x) => x.id === id)!;
    expect(by('setting:savings.vsla#0/group-size').status).toBe('conflict');
    expect(by('display:group').status).toBe('missing');
    expect(by('not-used:Business group formation').status).toBe('leaked');
  });
});

describe('enriching a 2.2.1 program.json from the catalogue', () => {
  it('adds each option\'s forms and payments and the options not used, without touching what it states', () => {
    const { pj, filled } = enrichProgramJson(pjOld, cat);
    expect(filled).toEqual(['components[].variant.adds', 'components[].options_not_used']);
    const hh = pj.components.find((c) => c.key === 'household-id')!;
    expect(hh.variant!.adds!.forms).toEqual(['Household survey', 'Door not completed']);
    expect(hh.choices).toEqual(pjOld.components.find((c) => c.key === 'household-id')!.choices);
    expect(expectedForms(pj).map((f) => f.form)).toEqual(expectedForms(pjNew).map((f) => f.form));
  });
});

describe('the built apps', () => {
  const ex = libraryExpectations(pjNew, docs);
  const forms = expectedForms(pjNew);
  const session = { label: 'Which session', options: pjNew.curriculum!.sessions.filter((s) => s.kind === 'core').map((s) => s.title) };
  const lessonMods = (role: string) => pjNew.lessons!.filter((l) => l.role === role).map((l) => ({ name: l.title, forms: [] }));
  const full = (): AppSnapshot => ({
    apps: [
      { name: 'Smallholder Seasonal — Coach Learn app', kind: 'learn', role: 'coach', modules: lessonMods('coach') },
      { name: 'Smallholder Seasonal — Enumerator Learn app', kind: 'learn', role: 'enumerator', modules: lessonMods('enum') },
      {
        name: 'Smallholder Seasonal — Coach Deliver app',
        kind: 'deliver',
        role: 'coach',
        modules: [{ name: 'My farmer group', forms: forms.filter((f) => !f.section).map((f) => ({ name: f.form, fields: f.form === 'Group session' ? [session] : [{ label: 'Coach name' }] })) }],
      },
    ],
    payment_units: forms.filter((f) => f.paid && !f.section).map((f) => ({ name: f.form, amount: 2000 })),
  });

  it('a build with every form, lesson, session and payment unit is fully faithful', () => {
    const f = checkAppFidelity(pjNew, ex, full());
    const bad = f.filter((x) => !['carried', 'delegated'].includes(x.status));
    // section-only adds (the scorecard section) are searched among fields; the synthetic build has none
    expect(bad.map((x) => x.id).filter((id) => !/Scorecard/.test(id))).toEqual([]);
  });

  it('reports a missing form, lessons out of order, an extra payment unit, and pending apps as pending', () => {
    const s = full();
    s.apps[2].modules[0].forms = s.apps[2].modules[0].forms.filter((x) => x.name !== 'Harvest visit');
    const coachMods = s.apps[0].modules;
    [coachMods[4], coachMods[5]] = [coachMods[5], coachMods[4]];
    s.payment_units!.push({ name: 'Business visit', amount: 2000 });
    s.apps.splice(1, 1);
    s.pending = [{ kind: 'learn', role: 'enumerator' }];
    const f = checkAppFidelity(pjNew, ex, s);
    const by = (id: string) => f.find((x) => x.id === id)!;
    expect(by('form:monitoring:Harvest visit').status).toBe('missing');
    expect(f.filter((x) => x.category === 'learn_lesson' && x.status === 'conflict')).toHaveLength(1);
    expect(by('payment-extra:Business visit').status).toBe('leaked');
    expect(f.filter((x) => x.id.startsWith('lesson:enum:')).every((x) => x.status === 'pending')).toBe(true);
    expect(scoreFidelity(f).counts.pending).toBe(6);
  });
});

describe('forms the library makes a separate HQ-only app (§ 3.9 Menu builder)', () => {
  const ex = libraryExpectations(pjNew, docs);
  const forms = expectedForms(pjNew);
  const snap = (): AppSnapshot => ({
    apps: [{ name: 'Coach Deliver', kind: 'deliver', role: 'coach', modules: [{ name: 'Forms', forms: forms.filter((f) => !f.section && f.form !== 'Menu builder').map((f) => ({ name: f.form })) }] }],
  });
  const menu = (s: AppSnapshot, o = { libraryPdd: docs.pdd }) => checkAppFidelity(pjNew, ex, s, o).find((x) => x.id === 'form:livelihood:Menu builder')!;

  it('reads Menu builder as HQ-only from the v0.7 library PDD, and nothing else', () => {
    expect(parseHqOnlyForms(docs.pdd, forms.map((f) => f.form))).toEqual(['Menu builder']);
  });

  it('a build without it and without a residual is missing, and says to build it or record it', () => {
    const f = menu(snap());
    expect(f.status).toBe('missing');
    expect(f.note).toMatch(/HQ-only app.*residuals/);
    expect(f.expected).toMatch(/separate HQ-only app/);
  });

  it('a recorded Phase 3 residual reads as a known gap (delegated), quoting the residual', () => {
    const s = snap();
    s.residuals = ['Menu builder: the separate HQ-only staff app (SH-3.9-menu-builder) is not built; area menus are a placeholder table'];
    const f = menu(s);
    expect(f.status).toBe('delegated');
    expect(f.evidence[0]).toMatch(/SH-3.9-menu-builder/);
  });

  it('an HQ app that holds it is carried; it is never required in a Deliver app', () => {
    const s = snap();
    s.apps.push({ name: 'Smallholder Seasonal — Menu builder app', kind: 'hq', modules: [] });
    expect(menu(s).status).toBe('carried');
  });

  it('a residual also covers an ordinary form left out on purpose', () => {
    const s = snap();
    s.apps[0].modules[0].forms = s.apps[0].modules[0].forms.filter((x) => x.name !== 'Harvest visit');
    s.residuals = ['Harvest visit deferred to the next release'];
    expect(checkAppFidelity(pjNew, ex, s).find((x) => x.id === 'form:monitoring:Harvest visit')!.status).toBe('delegated');
  });
});

describe('curriculum sessions offered from a lookup table (ace#3707)', () => {
  const ex = libraryExpectations(pjNew, docs);
  const titles = pjNew.curriculum!.sessions.filter((s) => s.kind === 'core').map((s) => s.title);
  const snap = (field: AppSnapshot['apps'][number]['modules'][number]['forms'][number]['fields']): AppSnapshot => ({
    apps: [{ name: 'Coach Deliver', kind: 'deliver', role: 'coach', modules: [{ name: 'Group', forms: [{ name: 'Group session', fields: field }] }] }],
  });
  const cur = (s: AppSnapshot) => checkAppFidelity(pjNew, ex, s).filter((x) => x.id.startsWith('curriculum:core:'));

  it('an unread lookup-backed select makes the sessions unreadable (pending, not missing), naming the table', () => {
    const f = cur(snap([{ label: 'Which session', lookup: { table: 'ss07_1730_guides', label_column: 'title' } }]));
    expect(f.length).toBeGreaterThan(0);
    expect(f.every((x) => x.status === 'pending' && !x.judge)).toBe(true);
    expect(f[0].note).toMatch(/ss07_1730_guides/);
  });

  it('with the table rows passed as options, the sessions are carried, citing the table', () => {
    const f = cur(snap([{ label: 'Which session', lookup: { table: 'ss07_1730_guides' }, options: titles }]));
    expect(f.every((x) => x.status === 'carried')).toBe(true);
    expect(f[0].evidence[0]).toMatch(/lookup ss07_1730_guides/);
  });

  it('with no lookup and no matching options the sessions are still missing', () => {
    expect(cur(snap([{ label: 'Which session', options: ['Something else'] }])).every((x) => x.status === 'missing')).toBe(true);
  });
});

describe('the QA gate', () => {
  it('fails the run\'s PDD on the struck rule alone, and never judges what is pending', () => {
    const out = fidelityQAOutcomes(findings, 'pdd');
    expect(out.filter((o) => o.result && !o.result.pass).map((o) => o.check)).toEqual(['no_struck_wording_live']);
    const clean = checkPddFidelity(runExpectations.filter((e) => e.category === 'display_name'), builtPdd);
    expect(fidelityQAOutcomes(clean, 'pdd').every((o) => o.result?.pass !== false)).toBe(true);
    const apps = checkAppFidelity(pjNew, libraryExpectations(pjNew, docs), { apps: [], pending: [{ kind: 'learn', role: 'coach' }, { kind: 'learn', role: 'enumerator' }, { kind: 'deliver', role: 'coach' }, { kind: 'deliver', role: 'enumerator' }] });
    const appOut = fidelityQAOutcomes(apps, 'apps');
    expect(appOut.find((o) => o.check === 'lessons_in_order')!.not_judged).toMatch(/pending/);
    expect(appOut.find((o) => o.check === 'forms_present')!.not_judged).toMatch(/pending/);
  });
});

describe('settings the library leaves unset (ace#3720)', () => {
  // A program built from scratch with no values: the library PDD says of each unset setting "To decide"
  // (an imported program's says "No <program> value in the library. ACE: flag it; do not fill it in.").
  const { records, key } = buildFromScratch(cat, { values: false });
  const scratch = gen.buildInputPack(records, key, { libraryVersion: 'test' }) as Record<string, unknown>;
  const sDocs = { pdd: String(scratch.pdd), curriculum: String(scratch.curriculum), common: String(scratch.common) };
  const sPj = scratch.program_json as unknown as LibraryProgramJson;
  const ex = libraryExpectations(sPj, sDocs);
  const unsetChoices = sPj.components
    .filter((c) => c.enabled && c.variant && c.pdd_module !== false)
    .flatMap((c) => c.choices.filter((ch) => !ch.set));
  const unsetEx = ex.filter((e) => e.category === 'setting_unset');
  const ID = 'unset:household-id.enumeration#0/paid-surveys-per-coach-per-day';
  const ROW = '| Paid surveys per coach per day | A number | To decide |';

  it('expects every unset setting to be flagged, not filled in', () => {
    expect(unsetChoices.length).toBeGreaterThan(70);
    const unset = ex.filter((e) => e.category === 'setting_unset');
    expect(unset).toHaveLength(unsetChoices.length);
    expect(unset.find((e) => e.id === ID)!.expected).toBe(
      'Household identification / Paid surveys per coach per day: not set in the library; the build flags it and does not fill it in',
    );
    // the v0.7 program sets every choice, so it has none
    expect(libraryExpectations(pjNew, docs).filter((e) => e.category === 'setting_unset')).toEqual([]);
  });

  it('a PDD that flags each one carries them all, and passes the check', () => {
    expect(sDocs.pdd).toContain(ROW);
    const all = checkPddFidelity(unsetEx, sDocs.pdd);
    expect(all).toHaveLength(unsetChoices.length);
    expect(all.filter((x) => x.status !== 'carried').map((x) => x.id)).toEqual([]);
    expect(fidelityQAOutcomes(all, 'pdd').find((o) => o.check === 'unset_settings_flagged')!.result!.pass).toBe(true);
  });

  it('a PDD that fills one in is a conflict, fails the check, and costs the score', () => {
    const f = checkPddFidelity(unsetEx, sDocs.pdd.replace(ROW, '| Paid surveys per coach per day | A number | 25 surveys a day |'));
    const by = f.find((x) => x.id === ID)!;
    expect(by.status).toBe('conflict');
    expect(by.judge).toBe(true);
    expect(by.evidence[0]).toContain('25 surveys a day');
    const out = fidelityQAOutcomes(f, 'pdd').find((o) => o.check === 'unset_settings_flagged')!;
    expect(out.result!.pass).toBe(false);
    expect(out.result!.detail).toContain('paid-surveys-per-coach-per-day (conflict');
    expect(scoreFidelity(f).score).toBeLessThan(scoreFidelity(checkPddFidelity(unsetEx, sDocs.pdd)).score);
  });

  it('reads a prose statement too, and an on/off filled in without a number is left to the eval as missing', () => {
    const prose = (line: string) => checkPddFidelity(unsetEx, sDocs.pdd.replace(ROW, line)).find((x) => x.id === ID)!;
    expect(prose('- **Paid surveys per coach per day:** 25').status).toBe('conflict');
    expect(prose('Paid surveys per coach per day: not set in the library; to confirm with Trickle Up before launch.').status).toBe('carried');
    const yn = checkPddFidelity(unsetEx, sDocs.pdd.replace('| Compound count | On; off | To decide |', '| Compound count | On; off | On |'));
    const cc = yn.find((x) => x.id === 'unset:community-entry.walk#0/compound-count')!;
    expect(cc.status).toBe('missing');
    expect(cc.judge).toBe(true);
    expect(cc.evidence[0]).toContain('| On |');
  });

  it('a PDD that never mentions one has not flagged it: missing', () => {
    const f = checkPddFidelity(unsetEx, sDocs.pdd.replace(ROW, ''));
    expect(f.find((x) => x.id === ID)!.status).toBe('missing');
  });
});

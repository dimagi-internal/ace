/**
 * `lib/training-deck-frames.ts` — every screen slide gets a real frame, or
 * stops being a screen slide.
 *
 * Grounded on the deck the render eval failed: spark-facilitator/20260926-1800
 * (4.66 / fail, 2026-10-01). Fixtures in
 * `test/fixtures/training-deck/spark-20260926-1800/`, all read from Drive
 * read-only on 2026-10-01:
 *
 *   - `training-deck-spec.yaml` — the run's spec, verbatim (54 slides);
 *   - `app-screenshot-capture_manifest.yaml` — the run's capture manifest,
 *     verbatim. It is the FORK's copy: its `run_id` is 20260925-1536 and its
 *     114 frames live in that run's `screenshots/` folder, not the fork's;
 *   - `run_state.yaml` — the fork's run_state, verbatim (`forked_from`);
 *   - `source-run_state.yaml` — the header of 20260925-1536's run_state
 *     (`lineage.supersedes`, no fork);
 *   - `previews/apps-{learn,deliver}_previews.yaml` — the fork's
 *     `3-commcare/previews/*\/_previews.yaml`, verbatim;
 *   - `frame-stats.json` — `measureFrame` over the 101 full-size frames the
 *     binder considers, written by `scripts/bind-deck-frames.ts --stats-out`.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import yaml from 'yaml';
import {
  assessFrame,
  bindDeckFrames,
  buildFramePool,
  checkDeckScreenBacking,
  forkParentRunId,
  learnModuleBase,
  learnModuleNumber,
  PROGRAM_SPECIFIC_POOL_ALIASES,
  promisesScreen,
  screenPromise,
  walkForkLineage,
  type FrameSource,
  type PoolFrame,
} from '../../lib/training-deck-frames';
import {
  TrainingDeckSpecSchema,
  parseTrainingSpec,
  resolveManifest,
  imageRefsOnSlide,
  extractDriveFileId,
  type TrainingDeckSpec,
} from '../../lib/training-deck-spec';
import type { FrameStats } from '../../lib/frame-pixels';

const FIX = join(__dirname, '../fixtures/training-deck/spark-20260926-1800');
const read = (f: string) => readFileSync(join(FIX, f), 'utf8');

const SPEC: TrainingDeckSpec = TrainingDeckSpecSchema.parse(yaml.parse(readFileSync(join(FIX, 'training-deck-spec.yaml'), 'utf8')));
const MANIFEST = yaml.parse(readFileSync(join(FIX, 'app-screenshot-capture_manifest.yaml'), 'utf8')) as Record<string, unknown>;
const FORK_STATE = yaml.parse(read('run_state.yaml'));
const SOURCE_STATE = yaml.parse(read('source-run_state.yaml'));
const PREVIEWS = [yaml.parse(read('previews/apps-learn_previews.yaml')), yaml.parse(read('previews/apps-deliver_previews.yaml'))] as FrameSource['previews'];
const STATS = new Map(Object.entries(JSON.parse(readFileSync(join(FIX, 'frame-stats.json'), 'utf8')) as Record<string, FrameStats>));

const FORK = '20260926-1800';
const SOURCE = '20260925-1536';

const poolFor = (sources: FrameSource[]) => buildFramePool({ specManifest: SPEC.manifest, sources });
const POOL = poolFor([{ run_id: FORK, manifest: MANIFEST, previews: PREVIEWS }]);

const slides = (spec: TrainingDeckSpec) => spec.modules.flatMap((m) => m.slides);
const byId = (spec: TrainingDeckSpec, id: string) => slides(spec).find((s) => s.id === id);

describe('fork lineage', () => {
  it('reads the forker\'s top-level forked_from', () => {
    expect(forkParentRunId(FORK_STATE)).toBe(SOURCE);
  });

  it('does not follow `supersedes` — a superseded run is a different build', () => {
    // 20260925-1536 supersedes 20260910-1624; their Learn apps differ.
    expect(forkParentRunId(SOURCE_STATE)).toBeNull();
  });

  it('reads the run-record spelling, lineage.forked_from, too', () => {
    expect(forkParentRunId({ lineage: { forked_from: SOURCE, forked_at_phase: 'qa-and-training' } })).toBe(SOURCE);
  });

  it('walks fork -> source and stops where the chain does', async () => {
    const states: Record<string, unknown> = { [FORK]: FORK_STATE, [SOURCE]: SOURCE_STATE };
    expect(await walkForkLineage(FORK, async (id) => states[id] ?? null)).toEqual([FORK, SOURCE]);
  });

  it('stops on a cycle instead of looping', async () => {
    const states: Record<string, unknown> = { a: { forked_from: 'b' }, b: { forked_from: 'a' } };
    expect(await walkForkLineage('a', async (id) => states[id] ?? null)).toEqual(['a', 'b']);
  });

  it('a fork whose own manifest is missing binds the SAME frames through its source', () => {
    // The fork copies phase artifacts but not their screenshots (ace-web#758);
    // here the fork has no manifest at all and only the source does.
    const viaSource = poolFor([
      { run_id: FORK, manifest: null },
      { run_id: SOURCE, manifest: MANIFEST, previews: PREVIEWS },
    ]);
    const a = bindDeckFrames(SPEC, { pool: POOL, stats: STATS }).spec;
    const b = bindDeckFrames(SPEC, { pool: viaSource, stats: STATS }).spec;
    expect(b).toEqual(a);
    expect(viaSource.find((f) => f.step === 'learn-launch-suite-root')?.origin_run).toBe(SOURCE);
  });

  it('the fork\'s own row wins over the source\'s for the same step', () => {
    const own = { captures: [{ step: 'deliver-sync-success', file_id: 'FORK_OWN_FRAME_000000001', shows: 'fork capture' }] };
    const pool = poolFor([
      { run_id: FORK, manifest: own },
      { run_id: SOURCE, manifest: MANIFEST },
    ]);
    const f = pool.find((p) => p.step === 'deliver-sync-success')!;
    expect([f.file_id, f.origin_run]).toEqual(['FORK_OWN_FRAME_000000001', FORK]);
  });
});

describe('the pool', () => {
  it('reads every capture with a file id, the shared pool, and the previews indexes', () => {
    expect(POOL.filter((f) => f.kind === 'common').map((f) => f.alias)).toContain('commcare-welcome');
    expect(POOL.find((f) => f.step === 'form-summary')?.kind).toBe('preview');
    expect(POOL.filter((f) => f.kind === 'opp').length).toBeGreaterThan(100);
  });
});

describe('assessFrame', () => {
  const frame = (step: string) => POOL.find((f) => f.step === step) as PoolFrame;
  const d = (step: string) => assessFrame(frame(step), STATS.get(frame(step).file_id));

  it('a loading screen is near-empty', () => {
    expect(d('learn-install')).toContain('near-empty');
  });
  it('a module tap\'s before/intermediate frames are navigation; its after frame is the lesson (ace#3001)', () => {
    expect(assessFrame({ step: 'learn-tap-module-before-1. The program and your role' })).toContain('navigation');
    expect(assessFrame({ step: 'learn-tap-module-intermediate-1. The program and your role' })).toContain('navigation');
    expect(assessFrame({ step: 'learn-tap-module-after-1. The program and your role' })).toEqual([]);
    // An `after` frame that DOES land on a list is still caught by its shows line.
    expect(assessFrame({ step: 'learn-tap-module-after-X', shows: 'Module X form list with a single tile' })).toContain('navigation');
  });
  it('a lesson\'s "finished" landing is navigation (its shows says "No lesson content")', () => {
    expect(d('journey-learn-m2-register-finished')).toContain('navigation');
    expect(d('journey-learn-m3-record-finished')).toContain('navigation');
  });
  it('a keyboard-covered form is weak', () => {
    expect(d('journey-deliver-notes-last-item')).toContain('keyboard');
  });
  it('a quiz question and a filled form have no defect', () => {
    expect(d('journey-learn-m0-q1-answered')).toEqual([]);
    expect(d('journey-deliver-who-came')).toEqual([]);
  });
});

describe('checkDeckScreenBacking', () => {
  it('FAILS the deck that shipped — the ten screen slides the eval named, plus the unreadable three-up', () => {
    const r = checkDeckScreenBacking(SPEC, { pool: POOL, stats: STATS });
    expect(r.pass).toBe(false);
    const flagged = r.findings.map((f) => f.slide);
    // Slides 5, 7, 11, 16, 18, 19, 20, 21 (no frame at all) …
    for (const id of [
      'install-commcare',
      'personal-id-details',
      'syncing',
      'learn-your-role-in-this-pilot',
      'learn-recording-a-meeting',
      'learn-counting-attendance-and-participation',
      'learn-steps-and-savings',
      'learn-how-payment-works',
    ]) {
      expect(flagged, id).toContain(id);
    }
    // … slide 10 (loading screen), slide 17 (a form list on a lesson slide) …
    expect(r.findings.find((f) => f.slide === 'install-learn')?.reason).toBe('unusable-frame');
    expect(r.findings.find((f) => f.slide === 'learn-registering-yourself-and-your-community')?.reason).toBe('unusable-frame');
    // … and slide 6, the three phones at ~54% of the height.
    expect(r.findings.find((f) => f.slide === 'personal-id-start')?.reason).toBe('phones-too-small');
    expect(r.auto_fix_hint).toMatch(/bind-deck-frames/);
  });

  it('still sees the spec-only defects with no pool at all (the render-side gate)', () => {
    const r = checkDeckScreenBacking(SPEC);
    expect(r.pass).toBe(false);
    expect(r.findings.map((f) => f.slide)).toContain('learn-your-role-in-this-pilot');
  });

  it('PASSES the same deck once bound', () => {
    const { spec } = bindDeckFrames(SPEC, { pool: POOL, stats: STATS });
    expect(checkDeckScreenBacking(spec, { pool: POOL, stats: STATS }).pass).toBe(true);
    // …and passes the pool-less render-side gate too.
    expect(checkDeckScreenBacking(spec).pass).toBe(true);
  });
});

describe('bindDeckFrames on the real deck', () => {
  const { spec: BOUND, report } = bindDeckFrames(SPEC, { pool: POOL, stats: STATS });
  const aliasOf = (id: string) => (byId(BOUND, id) as { image?: string } | undefined)?.image;

  it('binds the frames the run HAD for slides that shipped empty', () => {
    expect(aliasOf('install-commcare')).toBe('@commcare-welcome'); // "you see its welcome screen"
    expect(aliasOf('syncing')).toBe('@deliver-launch-home'); // the Deliver home with its Sync with Server tile
  });

  it('replaces the loading screen with the installed Learn app', () => {
    expect(aliasOf('install-learn')).toBe('@learn-launch-home-tiles');
    expect(report.actions).toContainEqual(
      expect.objectContaining({ kind: 'replaced', slide: 'install-learn', from: 'learn-install', because: ['near-empty'] }),
    );
  });

  it('binds each Learn module slide to the screen its module tap lands on (ace#3001)', () => {
    // `learn-tap-module-after-<label>` is the lesson's first content screen —
    // committed frame `frames/learn-tap-module-after-Recording a meeting.png`
    // reads "When to fill in a record". Before ace#3001 every one of these was
    // classed navigation and the six slides were merged away.
    for (const [id, label] of [
      ['learn-your-role-in-this-pilot', 'Your role in this pilot'],
      ['learn-registering-yourself-and-your-community', 'Registering yourself and your community'],
      ['learn-recording-a-meeting', 'Recording a meeting'],
      ['learn-counting-attendance-and-participation', 'Counting attendance and participation'],
      ['learn-steps-and-savings', 'Steps and savings'],
      ['learn-how-payment-works', 'How payment works'],
    ]) {
      expect(aliasOf(id), id).toBe(`@learn-tap-module-after-${label}`);
    }
    // The form-list frame the spec shipped on slide 17 is still replaced.
    expect(report.actions).toContainEqual(
      expect.objectContaining({
        kind: 'replaced',
        slide: 'learn-registering-yourself-and-your-community',
        from: 'journey-learn-m2-register-finished',
        because: ['navigation'],
      }),
    );
    expect(byId(BOUND, 'learn-other-sections')).toBeUndefined();
    // This deck numbers its module frames 0-based (`m0`..`m7`); those keep binding.
    expect(aliasOf('learn-before-you-start')).toBe('@journey-learn-m0-q1-answered');
    expect(aliasOf('learn-final-assessment')).toBe('@journey-learn-m7-q12-last-item-result');
  });

  it('merges the Learn modules no frame can illustrate into one slide over the Learn home grid', () => {
    const afters = new Set(POOL.filter((f) => f.step.startsWith('learn-tap-module-after-')).map((f) => f.step));
    const { spec } = bindDeckFrames(SPEC, { pool: POOL, stats: STATS, reject: afters });
    const merged = byId(spec, 'learn-other-sections') as { layout: string; image: string; body: string; notes: string };
    expect(merged.layout).toBe('walkthrough');
    expect(merged.image).toBe('@learn-launch-suite-root');
    for (const label of ['Your role in this pilot', 'Registering yourself and your community', 'How payment works']) {
      expect(merged.body).toContain(`- ${label}`); // verbatim app labels (ace#1829)
    }
    // Nothing the six slides said is lost — it moves to the speaker notes.
    expect(merged.notes).toContain('Speakers can never be more than attendees.');
    for (const id of ['learn-your-role-in-this-pilot', 'learn-recording-a-meeting', 'learn-registering-yourself-and-your-community']) {
      expect(byId(spec, id)).toBeUndefined();
    }
    // The siblings that DO have frames keep them.
    expect((byId(spec, 'learn-before-you-start') as { image?: string }).image).toBe('@journey-learn-m0-q1-answered');
    expect((byId(spec, 'learn-final-assessment') as { image?: string }).image).toBe('@journey-learn-m7-q12-last-item-result');
  });

  it('folds a screen slide with no frame of its screen into its neighbour\'s notes', () => {
    expect(byId(BOUND, 'personal-id-details')).toBeUndefined();
    expect(byId(BOUND, 'personal-id-start-3')?.notes).toContain('Enter the code sent to your phone');
  });

  it('expands the three-up into one legible phone per slide', () => {
    expect(slides(BOUND).some((s) => s.layout === 'mobile_flow')).toBe(false);
    expect(['personal-id-start-1', 'personal-id-start-2', 'personal-id-start-3'].map(aliasOf)).toEqual([
      '@personal-id-start',
      '@personal-id-name',
      '@personal-id-phone',
    ]);
  });

  it('every expanded phone slide keeps the source slide\'s notes, not just the first (ace#3240)', () => {
    const src = 'Talk through this slide in plain words and check understanding before moving on.';
    for (const id of ['personal-id-start-1', 'personal-id-start-2', 'personal-id-start-3']) {
      expect(byId(BOUND, id)?.notes, id).toContain(src);
    }
  });

  it('keeps a keyboard frame when nothing else shows that screen, and says so', () => {
    expect(aliasOf('meeting-finish')).toBe('@journey-deliver-notes-last-item');
    expect(report.actions).toContainEqual({ kind: 'kept', slide: 'meeting-finish', alias: 'journey-deliver-notes-last-item', weak: ['keyboard'] });
  });

  it('places no frame twice, and every image resolves', () => {
    const resolver = resolveManifest(BOUND.manifest);
    const ids = slides(BOUND).flatMap(imageRefsOnSlide).map((r) => extractDriveFileId(resolver.resolveImageRef(r)));
    expect(ids.every(Boolean)).toBe(true);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('asks for a `shows:` on every newly placed frame nobody described', () => {
    expect(report.needs_shows).toEqual([
      'learn-launch-home-tiles',
      'learn-tap-module-after-Your role in this pilot',
      'learn-tap-module-after-Registering yourself and your community',
      'learn-tap-module-after-Recording a meeting',
      'learn-tap-module-after-Counting attendance and participation',
      'learn-tap-module-after-Steps and savings',
      'learn-tap-module-after-How payment works',
    ]);
  });

  it('round-trips as a valid spec, formatting budgets included', () => {
    expect(() => parseTrainingSpec(yaml.stringify(BOUND, { lineWidth: 0 }))).not.toThrow();
  });

  it('is deterministic and does not mutate its input', () => {
    const before = JSON.stringify(SPEC);
    expect(bindDeckFrames(SPEC, { pool: POOL, stats: STATS }).spec).toEqual(BOUND);
    expect(JSON.stringify(SPEC)).toBe(before);
  });

  it('a rejected frame is not used: the slide falls back to merge, never to empty', () => {
    const { spec } = bindDeckFrames(SPEC, { pool: POOL, stats: STATS, reject: new Set(['learn-launch-home-tiles']) });
    expect((byId(spec, 'install-learn') as { image?: string } | undefined)?.image).not.toBe('@learn-launch-home-tiles');
    expect(checkDeckScreenBacking(spec, { pool: POOL, stats: STATS }).pass).toBe(true);
  });
});

describe('a Learn-module slide binds a frame from the journey-learn recipe (ace#3001)', () => {
  // Real step names from smallholder-seasonal/20261015-1402's capture manifest:
  // the recipe numbers module frames 1-based and zero-padded (`m01`..`m12`),
  // and the module tap writes before / intermediate / after frames.
  const L1 = '1. The program and your role';
  const L2 = '2. Planning the season';
  const manifest = {
    captures: [
      { step: `learn-tap-module-before-${L1}`, file_id: 'SMALLHOLDER_FRAME_0000001' },
      { step: `learn-tap-module-intermediate-${L1}`, file_id: 'SMALLHOLDER_FRAME_0000002' },
      { step: `learn-tap-module-after-${L1}`, file_id: 'SMALLHOLDER_FRAME_0000003' },
      { step: 'journey-learn-m01-finished', file_id: 'SMALLHOLDER_FRAME_0000004' },
      { step: `learn-tap-module-before-${L2}`, file_id: 'SMALLHOLDER_FRAME_0000005' },
      { step: 'journey-learn-m02-q1-answered', file_id: 'SMALLHOLDER_FRAME_0000006' },
      { step: 'journey-learn-m02-finished', file_id: 'SMALLHOLDER_FRAME_0000007' },
    ],
  };
  const pool = buildFramePool({ specManifest: { common: {}, opp: {} }, sources: [{ run_id: '20261015-1402', manifest }] });
  const learnSlide = (id: string, title: string) => ({ id, layout: 'content' as const, title, body: 'What this lesson covers.' });
  const spec = {
    ...SPEC,
    manifest: { common: {}, opp: {} },
    modules: [
      {
        id: 'your-opportunity',
        title: 'Your Opportunity',
        slides: [{ id: 'learn-divider', layout: 'section', title: 'Learn' }, learnSlide('learn-m1', L1), learnSlide('learn-m2', L2)],
      },
    ],
  } as unknown as TrainingDeckSpec;
  const { spec: bound } = bindDeckFrames(spec, { pool });
  const image = (id: string) => (byId(bound, id) as { image?: string } | undefined)?.image;

  it("a slide titled with the exact module label gets the lesson's first content screen", () => {
    expect(image('learn-m1')).toBe(`@learn-tap-module-after-${L1}`);
  });

  it('module 2 owns the `m02` frames — 1-based, zero-padded', () => {
    expect(image('learn-m2')).toBe('@journey-learn-m02-q1-answered');
  });

  it('no module slide is merged away', () => {
    expect(byId(bound, 'learn-other-sections')).toBeUndefined();
    expect(checkDeckScreenBacking(bound, { pool }).pass).toBe(true);
  });
});

describe('a screen promise is the on-the-phone sense of the word (ace#3059)', () => {
  // `open`, `tap` and `screen` are also ordinary words. Each false positive
  // here used to route a rules slide into the screen-backing gate.
  it.each([
    'Meet at the open stalls by the market.',
    'Collect any open questions for the coordinator.',
    'Screen the household for eligible children.',
    'Screening takes about ten minutes.',
    'Wash your hands at the water tap first.',
    'Open by making clear this is not new work.',
  ])('not a promise: %s', (s) => {
    expect(promisesScreen(s)).toBe(false);
  });

  // The last five are verbatim from the spark-20260926-1800 fixture deck.
  it.each([
    'When the form opens, read the first question.',
    'tap Next to continue.',
    "Tap 'Sign Up'",
    'Open the Learn app and complete the first lesson.',
    'Search for "CommCare", tap Install, then tap Open. When CommCare opens you see its welcome screen.',
    'Explain that the Learn app opens right after they tap Start on the opportunity in Connect.',
    'The sections then appear on your screen as tiles.',
    'Point to the screen: there is only a TAKE PICTURE button.',
    'Add an optional note. The screen tells you whether this meeting counts.',
  ])('a promise: %s', (s) => {
    expect(promisesScreen(s)).toBe(true);
  });

  it('screenPromise leaves a rules slide that merely says "open stalls" alone', () => {
    const slide = { id: 'x', layout: 'content', title: 'Where to meet', body: 'Meet at the open stalls near the water tap.' } as never;
    expect(screenPromise(slide, 'deliver', [])).toBeNull();
    const promising = { id: 'y', layout: 'content', title: 'Recording', body: 'Tap Start, then the form opens.' } as never;
    expect(screenPromise(promising, 'deliver', [])).toBe('promise');
  });
});

describe('Learn-module frames bind under every step-name form Phase 3 emits (ace#3240)', () => {
  it('reads the module number off m<N>, m<NN>, l<N> (connect-fi) and the spelled-out forms', () => {
    expect(learnModuleNumber('journey-learn-m0-orientation-finished')).toBe(0);
    expect(learnModuleNumber('journey-learn-m02-q1-answered')).toBe(2);
    expect(learnModuleNumber('journey-learn-l3-q1-answered')).toBe(3);
    expect(learnModuleNumber('journey-learn-lesson2-intro')).toBe(2);
    expect(learnModuleNumber('journey-learn-module-4-intro')).toBe(4);
  });

  it('does not mistake other journey-learn steps for module frames', () => {
    for (const step of ['journey-learn-final', 'journey-learn-launch-home', 'journey-learn-lesson-list', 'journey-learn-pass']) {
      expect(learnModuleNumber(step), step).toBeNull();
    }
  });

  // connect-fi/20261018-1440's recipe named lesson frames `journey-learn-l<N>-`;
  // the binder found none and merged every Learn slide away.
  const L1 = 'Lesson 1: Why this program';
  const L2 = 'Lesson 2: Running a session';
  const manifest = {
    captures: [
      { step: `learn-tap-module-before-${L1}`, file_id: 'CONNECTFI_FRAME_00000001' },
      { step: 'journey-learn-l1-q1-answered', file_id: 'CONNECTFI_FRAME_00000002' },
      { step: 'journey-learn-l1-finished', file_id: 'CONNECTFI_FRAME_00000003' },
      { step: `learn-tap-module-before-${L2}`, file_id: 'CONNECTFI_FRAME_00000004' },
      { step: 'journey-learn-l2-q1-answered', file_id: 'CONNECTFI_FRAME_00000005' },
      { step: 'journey-learn-l2-finished', file_id: 'CONNECTFI_FRAME_00000006' },
    ],
  };
  const pool = buildFramePool({ specManifest: { common: {}, opp: {} }, sources: [{ run_id: '20261018-1440', manifest }] });
  const learnSlide = (id: string, title: string) => ({ id, layout: 'content' as const, title, body: 'What this lesson covers.' });
  const spec = {
    ...SPEC,
    manifest: { common: {}, opp: {} },
    modules: [
      {
        id: 'your-opportunity',
        title: 'Your Opportunity',
        slides: [{ id: 'learn-divider', layout: 'section', title: 'Learn' }, learnSlide('learn-l1', L1), learnSlide('learn-l2', L2)],
      },
    ],
  } as unknown as TrainingDeckSpec;
  const { spec: bound } = bindDeckFrames(spec, { pool });
  const image = (id: string) => (byId(bound, id) as { image?: string } | undefined)?.image;

  it('numbers from 1 when no l0 frame exists', () => {
    expect(learnModuleBase(pool)).toBe(1);
  });

  it('each lesson slide gets its own l<N> content frame', () => {
    expect(image('learn-l1')).toBe('@journey-learn-l1-q1-answered');
    expect(image('learn-l2')).toBe('@journey-learn-l2-q1-answered');
  });

  it('no lesson slide is merged away', () => {
    expect(byId(bound, 'learn-other-sections')).toBeUndefined();
    expect(checkDeckScreenBacking(bound, { pool }).pass).toBe(true);
  });
});

describe('a frameless Form N slide is kept, never folded into notes (ace#3385)', () => {
  // Verbatim spec bodies from kaduna-graduation/20261105-1840: both promise a
  // screen by wording alone ("You see only", "on the screen"), no frame binds,
  // and step 4b used to fold both away — Onboarding is a PAID form.
  const pool = buildFramePool({ specManifest: { common: {}, opp: {} }, sources: [] });
  const content = (id: string, title: string, body: string) => ({ id, layout: 'content' as const, title, body });
  const spec = {
    ...SPEC,
    manifest: { common: {}, opp: {} },
    modules: [
      {
        id: 'your-opportunity',
        title: 'Your Opportunity',
        slides: [
          { id: 'deliver-divider', layout: 'section', title: 'Deliver' },
          content('form-4', 'Form 4: Enrollment visit', 'Record the household and the woman you enrol.'),
          content('form-5', 'Form 5: Onboarding', 'Confirm the bank account is in her own name and the name matches. You see only the bank and the last four digits.'),
          content('form-14', 'Form 14: Follow-up visit', 'Record what changed since the last visit.'),
          content('form-15', 'Form 15: Concern or referral', 'Choose escalate or refer. For safeguarding, follow the steps on the screen in order.'),
          content('recap', 'Saving the record', 'When you finish, the screen tells you the record was saved.'),
        ],
      },
    ],
  } as unknown as TrainingDeckSpec;
  const { spec: bound, report } = bindDeckFrames(spec, { pool });

  it('keeps both form slides as content slides, so Form N has no gap', () => {
    for (const id of ['form-5', 'form-15']) expect(byId(bound, id)?.layout, id).toBe('content');
    const titles = slides(bound).map((s) => s.title).filter((t) => /^Form \d+:/.test(t));
    expect(titles).toEqual(['Form 4: Enrollment visit', 'Form 5: Onboarding', 'Form 14: Follow-up visit', 'Form 15: Concern or referral']);
  });

  it('reports them as text-only, not merged-into-notes', () => {
    expect(report.actions).toContainEqual({ kind: 'text-only', slide: 'form-5' });
    expect(report.actions).toContainEqual({ kind: 'text-only', slide: 'form-15' });
    const merged = report.actions.filter((a) => a.kind === 'merged-into-notes').map((a) => a.slide);
    expect(merged).not.toContain('form-5');
    expect(merged).not.toContain('form-15');
  });

  it('the gate still names each one, rather than the deck losing it silently', () => {
    const named = checkDeckScreenBacking(bound, { pool }).findings.map((f) => f.slide);
    expect(named).toEqual(expect.arrayContaining(['form-5', 'form-15']));
  });

  it('a frameless screen slide that is not a form slide still folds', () => {
    expect(byId(bound, 'recap')).toBeUndefined();
    expect(report.actions).toContainEqual({ kind: 'merged-into-notes', slide: 'recap', into: 'form-15' });
  });
});

describe("a fork binds its OWN frames before its source run's (ace#3351)", () => {
  // connect-fi/20261030-0315 forked from 20261018-1440 and rebuilt its apps.
  // The binder pooled both runs' frames on equal footing and bound the
  // earlier build's `journey-deliver-enrol-adult-photo-taken` onto form-5 and
  // `journey-deliver-enrol-wallet-answered` onto form-6 (bind-report.json
  // `crops[].origin_run: 20261018-1440`). The fork-source step names are the
  // ones the issue quotes; the own-run steps stand for this run's rebuilt forms.
  const OWN = '20261030-0315';
  const SRC = '20261018-1440';
  const own = {
    captures: [
      { step: 'journey-deliver-enrol-adult-start', file_id: 'CONNECTFI_OWN_000000001', shows: 'Adult Enrollment form, first question' },
      { step: 'journey-deliver-sync-confirm', file_id: 'CONNECTFI_OWN_000000002', shows: 'Sync confirmation' },
    ],
  };
  const src = {
    captures: [
      { step: 'journey-deliver-enrol-adult-photo-taken', file_id: 'CONNECTFI_SRC_000000001', shows: 'Adult Enrollment photo of the ID taken' },
      { step: 'journey-deliver-enrol-wallet-answered', file_id: 'CONNECTFI_SRC_000000002', shows: 'Wallet confirmation answered' },
      { step: 'journey-deliver-sync-confirm-success', file_id: 'CONNECTFI_SRC_000000003', shows: 'Sync confirmation success' },
    ],
  };
  const pool = buildFramePool({
    specManifest: { common: {}, opp: {} },
    sources: [{ run_id: OWN, manifest: own }, { run_id: SRC, manifest: src }],
  });
  const content = (id: string, title: string, body: string) => ({ id, layout: 'content' as const, title, body });
  const spec = {
    ...SPEC,
    manifest: { common: {}, opp: {} },
    modules: [
      {
        id: 'your-opportunity',
        title: 'Your Opportunity',
        slides: [
          { id: 'deliver-divider', layout: 'section', title: 'Deliver' },
          content('form-5', 'Form 5: ID Confirmation', 'Take a photo of the ID. You see the photo on the screen.'),
          content('form-6', 'Form 6: Completion Confirmation', 'Confirm the wallet. You see the wallet answer on the screen.'),
          content('sync', 'Sync confirmation', 'Tap Sync. You see the sync confirmation success screen.'),
        ],
      },
    ],
  } as unknown as TrainingDeckSpec;
  const { spec: bound, report } = bindDeckFrames(spec, { pool });
  const image = (id: string) => (byId(bound, id) as { image?: string } | undefined)?.image;

  it('marks which frames came from up the fork chain', () => {
    expect(pool.find((f) => f.step === 'journey-deliver-enrol-wallet-answered')?.fork_source).toBe(true);
    expect(pool.find((f) => f.step === 'journey-deliver-sync-confirm')?.fork_source).toBeUndefined();
  });

  it('never binds a fork-source frame onto a Form slide when the run captured its own Deliver forms', () => {
    expect(image('form-5')).toBeUndefined();
    expect(image('form-6')).toBeUndefined();
    expect(report.actions).toContainEqual({ kind: 'text-only', slide: 'form-5' });
    expect(report.actions).toContainEqual({ kind: 'text-only', slide: 'form-6' });
  });

  it("prefers the run's own frame over a better-named fork-source frame", () => {
    // The source's `-success` frame hits one more slide word; the own frame still wins.
    expect(image('sync')).toBe('@journey-deliver-sync-confirm');
  });

  it('names the origin run on any fork-source frame it does bind', () => {
    const onlySource = buildFramePool({
      specManifest: { common: {}, opp: {} },
      sources: [{ run_id: OWN, manifest: { captures: [] } }, { run_id: SRC, manifest: src }],
    });
    const { report: r } = bindDeckFrames(spec, { pool: onlySource });
    const boundActions = r.actions.filter((a) => a.kind === 'bound');
    expect(boundActions.length).toBeGreaterThan(0);
    for (const a of boundActions) expect(a).toMatchObject({ origin_run: SRC });
  });

  it('the own run is the deck run even when its folder yielded no source row', () => {
    const p = buildFramePool({ specManifest: { common: {}, opp: {} }, ownRun: OWN, sources: [{ run_id: SRC, manifest: src }] });
    expect(p.every((f) => f.fork_source === true)).toBe(true);
  });
});

describe('install-learn does not bind the CommCare install-method page on a generic "start" hit (ace#3237)', () => {
  // bednet-check-2-visit/20261018-0554: the stock template slide
  // (_common/platform-setup.yaml) cited `learn-install`, a download progress
  // page (near-empty). The binder replaced it with `connect-login-first-start`
  // ("Welcome to CommCare!", the install-method page) on the word "start"
  // from 'After you tap "Start"'. A person rebound it to
  // `claim-opp-handoff-learn-home`. Frame names verbatim from the issue, in
  // recipe order; the replacements carried no `shows:`.
  const manifest = {
    captures: [
      { step: 'connect-login-first-start', file_id: 'BEDNET_FRAME_0000000001' },
      { step: 'claim-opp-handoff-learn-home', file_id: 'BEDNET_FRAME_0000000002' },
      { step: 'learn-install', file_id: 'BEDNET_FRAME_0000000003', shows: 'Downloading the Learn app' },
      { step: 'learn-launch-home-tiles', file_id: 'BEDNET_FRAME_0000000004' },
      { step: 'deliver-launch-download-gate', file_id: 'BEDNET_FRAME_0000000005' },
    ],
  };
  const pool = buildFramePool({ specManifest: { common: {}, opp: {} }, sources: [{ run_id: '20261018-0554', manifest }] });
  const stock = yaml.parse(
    readFileSync(join(__dirname, '../../templates/training-deck/_common/platform-setup.yaml'), 'utf8'),
  ) as { slides: Array<{ id: string }> };
  const installLearn = stock.slides.find((s) => s.id === 'install-learn');
  const spec = {
    ...SPEC,
    manifest: { common: {}, opp: {} },
    modules: [{ id: 'platform-setup', title: 'Platform setup', slides: [installLearn] }],
  } as unknown as TrainingDeckSpec;
  const { spec: bound, report } = bindDeckFrames(spec, { pool });
  const image = (byId(bound, 'install-learn') as { image?: string } | undefined)?.image;

  it('the fixture is the stock template slide', () => {
    expect(installLearn).toMatchObject({ title: 'Installing the Learn App', image: '@learn-install' });
  });

  it('replaces the download page with a Learn home frame, not connect-login-first-start', () => {
    expect(image).not.toBe('@connect-login-first-start');
    expect(['@claim-opp-handoff-learn-home', '@learn-launch-home-tiles']).toContain(image);
    expect(report.needs_shows).not.toContain('connect-login-first-start');
  });
});

describe("a shared-pool frame that shows one program's terms is never bound to another program's deck (ace#3236)", () => {
  // bednet-check-2-visit/20261018-0554: the 2.64.0 composited `claim-opp` pool
  // frame (Drive 1_ySIjXQJUyjeBhUHo7AF9PjDYYH1Jxet) replaces only the title,
  // description and Learn list; its "Complete Project by Nov 7, 2026",
  // "400 maximum Visits", "23 Days to complete" and "Maximum visits per day 25"
  // are the source opportunity's pixels. That run's Pay slide said 6 per day
  // and 90 in total. The run rebound the slide to its own `claim-opp-detail`.
  const POOL_ID = '1_ySIjXQJUyjeBhUHo7AF9PjDYYH1Jxet';
  const common = { 'claim-opp': `https://drive.google.com/uc?export=view&id=${POOL_ID}` };
  const stock = yaml.parse(
    readFileSync(join(__dirname, '../../templates/training-deck/_common/platform-setup.yaml'), 'utf8'),
  ) as { slides: Array<{ id: string }> };
  const claimSlide = stock.slides.find((s) => s.id === 'claim-opportunity');
  const neighbour = stock.slides.find((s) => s.id === 'connect-home');
  const deck = (manifestCommon: Record<string, string>) =>
    ({
      ...SPEC,
      manifest: { common: manifestCommon, opp: {} },
      modules: [{ id: 'platform-setup', title: 'Platform setup', slides: [neighbour, claimSlide] }],
    }) as unknown as TrainingDeckSpec;

  it('the fixture is the stock template slide citing the pool alias', () => {
    expect(claimSlide).toMatchObject({ image: '@claim-opp' });
    expect(PROGRAM_SPECIFIC_POOL_ALIASES.has('claim-opp')).toBe(true);
  });

  it("marks the pool frame program-specific, and the run's own capture of the same step displaces it", () => {
    const onlyPool = buildFramePool({ specManifest: { common, opp: {} }, sources: [] });
    expect(onlyPool.find((f) => f.alias === 'claim-opp')).toMatchObject({ kind: 'common', program_specific: true });
    const withOwn = buildFramePool({
      specManifest: { common, opp: {} },
      sources: [{ run_id: '20261018-0554', manifest: { captures: [{ step: 'claim-opp', file_id: 'BEDNET_OWN_CLAIM_OPP_01' }] } }],
    });
    const f = withOwn.find((x) => x.alias === 'claim-opp')!;
    expect(f).toMatchObject({ kind: 'opp', file_id: 'BEDNET_OWN_CLAIM_OPP_01' });
    expect(f.program_specific).toBeUndefined();
  });

  it("binds the run's own opportunity-detail frame instead of the pool frame", () => {
    const pool = buildFramePool({
      specManifest: { common, opp: {} },
      sources: [{ run_id: '20261018-0554', manifest: { captures: [{ step: 'claim-opp-detail', file_id: 'BEDNET_OWN_DETAIL_0001' }] } }],
    });
    const { spec: bound, report } = bindDeckFrames(deck(common), { pool });
    expect((byId(bound, 'claim-opportunity') as { image?: string }).image).toBe('@claim-opp-detail');
    expect(report.actions).toContainEqual(expect.objectContaining({ kind: 'replaced', slide: 'claim-opportunity', from: 'claim-opp' }));
  });

  it('with no frame of its own, the deck never shows the pool frame', () => {
    const pool = buildFramePool({ specManifest: { common, opp: {} }, sources: [] });
    const { spec: bound } = bindDeckFrames(deck(common), { pool });
    const cites = slides(bound).flatMap((s) => imageRefsOnSlide(s));
    expect(cites).not.toContain('@claim-opp');
  });

  it('the screen-backing gate refuses a slide that still cites it', () => {
    const r = checkDeckScreenBacking(deck(common));
    expect(r.pass).toBe(false);
    expect(r.findings).toContainEqual(expect.objectContaining({ slide: 'claim-opportunity', reason: 'unusable-frame' }));
  });
});

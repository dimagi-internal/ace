#!/usr/bin/env npx tsx
/**
 * Build the PovGrad library app from its sources:
 *
 *   apps/povgrad-library/bundle/            = the bundle pages (web/src + src/generator.js, scripts/povgrad/bundle.ts)
 *   apps/povgrad-library/manifest.json      = the manifest (bundle pages: programs, program, library)
 *   apps/povgrad-library/fixtures.json, scenarios.json
 *
 *   npx tsx scripts/povgrad-build.ts                    # write the files above
 *   npx tsx scripts/povgrad-build.ts --install out.json # also write the manifest install_workspace_app takes (fixtures and
 *                                                       # scenarios inline) and out.files.json, its `files` (the bundle, base64)
 */
import { isMain } from '../lib/is-main.js';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { APP_DIR, type Lib, type Rec, loadLib } from './povgrad/lib.js';
import { BUNDLE_PAGES, uploadList, writeBundle } from './povgrad/bundle.js';
import { COLLECTIONS, START_RUN_EVENT, LINK_PROGRAM_EVENT } from './povgrad/manifest-spec.js';

export const APP_VERSION = '2.9.1';

const FIXTURE_PROGRAM = 'smallholder-seasonal';
const FIXTURE_COMPONENTS = ['community-entry', 'household-id', 'eligibility', 'graduation'];

/** A small, real slice of the catalogue for a draft's test copy. */
export function buildFixtures(lib: Lib): Record<string, Rec[]> {
  const comps = (lib.components || []).filter((c) => FIXTURE_COMPONENTS.includes(String(c.key)));
  const variants = (lib.variants || []).filter((v) => FIXTURE_COMPONENTS.includes(String(v.component)));
  const vKeys = new Set(variants.map((v) => v.key));
  const formKeys = new Set(variants.flatMap((v) => (v.sections as Rec[]).map((s) => s.block).filter(Boolean)));
  const prog = (c: string) => (lib[c] || []).filter((r) => r.program === FIXTURE_PROGRAM);
  return {
    phases: (lib.phases || []).map((p) => ({ ...p })),
    components: comps.map((c) => ({ _as: `comp_${c.key}`, ...c })),
    variants: variants.map((v, i) => ({ _as: `var_${i}`, ...v })),
    choices: (lib.choices || []).filter((c) => vKeys.has(c.variant)),
    blocks: [
      ...(lib.blocks || []).filter((b) => b.type === 'standard' && !b.revision_of).slice(0, 2).map((b, i) => ({ _as: `blk_${i}`, ...b })),
      ...(lib.blocks || []).filter((b) => formKeys.has(b.key)),
    ],
    doc_texts: (lib.doc_texts || []).filter((t) => String(t.key).startsWith('pdd.')),
    programs: (lib.programs || []).filter((p) => p.key === FIXTURE_PROGRAM).map((p) => ({ _as: 'prog_sh', ...p })),
    program_components: prog('program_components').filter((c) => FIXTURE_COMPONENTS.includes(String(c.component)))
      .map((c) => ({ _as: `pc_${c.component}`, ...c })),
    program_overrides: prog('program_overrides').filter((t) => !String(t.key).startsWith('option:')),
    criteria: prog('criteria'),
    specifics: prog('specifics').slice(0, 4),
    open_questions: (lib.open_questions || []).slice(0, 2).map((q, i) => ({ _as: `q_${i}`, ...q })),
    import_flags: (lib.import_flags || []).slice(0, 2).map((f, i) => ({ _as: `flag_${i}`, ...f })),
  };
}

export function buildScenarios(): Rec[] {
  return [
    {
      name: 'An editor switches a component to another variant, and a program keeps one configuration per component',
      steps: [
        { act: 'update_program_components', as: 'editor', record: '@pc_household-id', input: { variant: 'household-id.registry', values: {} } },
        { expect: { collection: 'program_components', where: { program: FIXTURE_PROGRAM, component: 'household-id', variant: 'household-id.registry' }, count: 1 } },
        { expect: { collection: 'program_components', where: { program: FIXTURE_PROGRAM, component: 'household-id' }, count: 1 } },
      ],
    },
    {
      name: 'An editor switches a component off',
      steps: [
        { act: 'update_program_components', as: 'editor', record: '@pc_community-entry', input: { enabled: false } },
        { expect: { collection: 'program_components', where: { program: FIXTURE_PROGRAM, component: 'community-entry', enabled: false }, count: 1 } },
        { expect: { collection: 'program_components', where: { program: FIXTURE_PROGRAM, enabled: true }, count: FIXTURE_COMPONENTS.length - 1 } },
      ],
    },
    {
      name: 'An editor creates a program copied from another, with its first component',
      steps: [
        { act: 'create_programs', as: 'editor', save: 'newprog', input: { key: 'check-copy', name: 'Check copy', short_name: 'Check', version: 'v0.1', status: 'draft', copied_from: FIXTURE_PROGRAM, curriculum: FIXTURE_PROGRAM } },
        { act: 'create_program_components', as: 'editor', input: { program: 'check-copy', component: 'community-entry', enabled: true, variant: 'community-entry.walk', values: { 'community-entry.walk#0/focus': { value: 'farming', text: 'farming' } } } },
        { expect: { collection: 'programs', where: { key: 'check-copy', status: 'draft' }, count: 1 } },
        { expect: { collection: 'program_components', where: { program: 'check-copy' }, count: 1 } },
      ],
    },
    {
      name: 'An editor rewords a building block',
      steps: [
        { act: 'update_blocks', as: 'editor', record: '@blk_0', input: { body: 'Edited in a check.' } },
        { expect: { collection: 'blocks', where: { body: 'Edited in a check.' }, count: 1 } },
      ],
    },
    {
      name: 'An editor settles an open question and an import flag',
      steps: [
        { act: 'update_open_questions', as: 'editor', record: '@q_0', input: { status: 'settled' } },
        { expect: { collection: 'open_questions', where: { status: 'settled' }, count: 1 } },
        { act: 'update_import_flags', as: 'editor', record: '@flag_0', input: { status: 'settled' } },
        { expect: { collection: 'import_flags', where: { status: 'settled' }, count: 1 } },
      ],
    },
    {
      name: 'A viewer reads the library but cannot change it',
      steps: [
        { expect: { collection: 'components', count: FIXTURE_COMPONENTS.length } },
        { act: 'update_program_components', as: 'viewer', record: '@pc_household-id', input: { enabled: false }, expect_error: true },
        { act: 'create_programs', as: 'viewer', input: { key: 'nope', name: 'Nope' }, expect_error: true },
        { act: 'update_blocks', as: 'viewer', record: '@blk_0', input: { body: 'nope' }, expect_error: true },
        { expect: { collection: 'programs', count: 1 } },
      ],
    },
  ];
}

export function buildManifest(): Rec {
  const collections: Rec = {};
  const actions: Rec = {};
  for (const [name, spec] of Object.entries(COLLECTIONS)) {
    collections[name] = { label: spec.label, title_field: spec.title_field, read: 'viewer', fields: spec.fields };
    const inputs = Object.keys(spec.fields);
    actions[`create_${name}`] = { label: `Add to ${spec.label}`, role: 'editor', op: 'create', collection: name, input: inputs };
    actions[`update_${name}`] = { label: `Change ${spec.label}`, role: 'editor', op: 'update', collection: name, input: inputs };
  }
  // Every collection can lose a record: an editor removes a program, a lesson or a wrong flag, and a
  // reload (`povgrad-load.ts --replace`) clears what an earlier version left behind.
  for (const name of Object.keys(COLLECTIONS)) {
    actions[`delete_${name}`] = { label: `Remove from ${COLLECTIONS[name].label}`, role: 'editor', op: 'delete', collection: name };
  }
  return {
    key: 'povgrad-library',
    name: 'PovGrad content library',
    version: APP_VERSION,
    description: 'The PovGrad (poverty graduation) component library: the components a graduation program is built from, grouped in plain phases, each with its variants and typed choices; the reusable building blocks (forms, Learn lessons, scripts, coaching sessions, instruments, Standards, shared sections); and the programs saved as configurations of them. A program page switches components on and off, picks variants and choices, previews the generated PDD, summary and program.json, and starts an ACE build run when framed in ace-web.',
    changelog: '2.5.0: for a program designer, in ace-web\'s Program design tab: Use This Program on each program card (a new link-program host event; ace-web links the opp and names the program), and a new program offers to become the opp\'s; framed, the app moves between its pages without reloading the frame; a note when the frame shows a program the opp does not build; Review and Build says what is still to decide (settings left open, open questions, wording to confirm) and lists the open settings; the rail\'s Still to decide counts open settings. A program made in the builder prints an open setting as "To decide" and a chosen value in the documents\' own case ("farming", not "Farming"). Instruments name their published file (blocks.meta.source_file; the Nigeria 2018 PPI workbook): program.json and the start-run payload carry source_files, and ace-web copies each into the opp\'s inputs/ (ACE\'s build checks a [FIXED] instrument against it). A library_owner setting names whose modules the library holds. 2.4.0: a program built from scratch gets the same build pack, structurally, as Smallholder Seasonal v0.7: library rules (library_rules) give it the Learn lessons and scripts of the variants it switches on, its graduation option\'s criteria, the current wording of Standards, shared sections and variant sections (Sophie\'s 10 Dec changes, marked not yet confirmed by her) and a curriculum, with section numbers from its own modules; where Smallholder and Kaduna-adjacent differ, the walk\'s focus picks which. The builder gains Program Settings (coach role and savings group names, focus, coaching curriculum), Graduation Criteria (which apply, required, thresholds) and Program Specifics (design doc section 5). Components are named as in Sophie\'s 15 Dec module list (Group sessions, Individual coaching, Livelihood check, Outcome surveys, Productive asset transfer; the PDD keeps its module names), plus Escalation and referral and Learn (always on, no PDD module of their own). 2.3.3: one download action; New Program writes overlapped; tidy value words; uncut payment summaries. 2.3.2: the library version a build records defaults to the app version (it was a fixed v2+2026-12-10); a new view (Review and Build) opens at its top, framed or not, so Start Build Run is in sight. 2.3.1: framed in ace-web, moving between Design and Documents (and Review and Build) no longer redraws the frame, so Start Build Run is reachable there; a copied program says which program it was started from (not that program\'s baseline) and a new one says it was started from scratch; the library version shows by name; How builds start links to ace-web; the New Program dialog shows no internal key. 2.3.0: the build pack is checkable: program.json carries source povgrad-library, what each chosen option adds (forms, roles, payments, lessons), the options not used, the Learn lessons per role in order, the curriculum sessions, the Standards (locked) and shared sections, and each {brace word} with the record that supplies it (null = flag it, never fill it); struck wording prints as [Removed: ~~…~~] so a plain-text read cannot take it for a live rule (ace#3691); the PDD header names the shared sections the program uses (H1 to H8). 2.2.1: a setting\'s printed words show on hover or focus only (always when they say more than its value); programs.changed_on (a new date field: the source document\'s date, then an editor\'s last save) drives "Last changed". 2.2.0: plainer and calmer after the first live look: on canopy the primary build action is Download Build Pack (Start Build Run only when ace-web frames the page) and the builder\'s button is Review and Build; each component card leads with its settings, with open questions, wording to confirm and changes as small chips that open a drawer; no second top bar inside canopy; no internal codes or keys on cards and lists (References in drawers); plain names (How it runs, Settings, Shared Standards, For ACE); the one-page summary leads with what the program is; a dark theme that follows canopy\'s; a compact phone header and a scrolling phase list. 2.1.1: delete actions for every collection (a reload can replace a version\'s records). 2.1.0: the app is a designed product in bundle pages (Programs, Program builder, Library): component cards with on/off switches, variant cards and typed choice controls, changes since the baseline and what is still to decide inline, a live "Your Program" rail, typeset document previews with downloads and a zipped build pack, and a searchable building-block library editors can edit in place. 2.0.0: the component catalogue (phases, components, variants, typed choices, building blocks, programs as configurations), Smallholder Seasonal v0.7 and Kaduna-adjacent v0.5 (Sophie\'s latest changes), open questions, program.json in the start-run payload. 1.0.0: first version, imported from the PovGrad option spec library v2 (Smallholder Seasonal v0.6, Kaduna-adjacent v0.4).',
    roles: {
      editor: { capability: 'content.write', description: 'Changes the library and programs: options, settings, wording, new programs. Workspace editors hold it; grant it to others by name.' },
      viewer: { capability: 'read', description: 'Reads the library and every program, previews and downloads documents, and starts a run from ace-web.' },
    },
    settings: {
      library_version: { type: 'text', label: 'Library version', default: APP_VERSION, help: 'Sent with every start-run as library_version and written into program.json. Defaults to the app version, so a build records the version it was made with.' },
      library_owner: { type: 'text', label: 'Whose library this is', default: '', help: 'Shown as "<owner> graduation library" and "<owner>\'s tested modules" on the Programs page. Empty: "Graduation program library".' },
      ace_web_url: { type: 'text', label: 'ace-web address', default: 'https://labs.connect.dimagi.com/ace/', help: 'Where "How builds start" sends a person to start a build run.' },
      run_from_hint: { type: 'longtext', label: 'What "Start a build run" says on canopy', default: 'A build run starts from the opportunity\'s Program design tab in ace-web, where this page opens framed. Open the opportunity there and press Start a build run.' },
    },
    host_events: [START_RUN_EVENT, LINK_PROGRAM_EVENT],
    collections,
    actions,
    menu: { primary: BUNDLE_PAGES.filter((p) => p.nav).map((p) => p.slug) },
    pages: BUNDLE_PAGES.map((p) => ({
      slug: p.slug, title: p.title, audience: 'member', role: 'viewer', kind: 'bundle', entry: p.entry, nav: p.nav,
    })),
  };
}

function main() {
  const lib = loadLib();
  const files = writeBundle();
  const manifest = buildManifest();
  const fixtures = buildFixtures(lib);
  const scenarios = buildScenarios();
  writeFileSync(join(APP_DIR, 'manifest.json'), `${JSON.stringify(manifest, null, 1)}\n`);
  writeFileSync(join(APP_DIR, 'fixtures.json'), `${JSON.stringify(fixtures, null, 1)}\n`);
  writeFileSync(join(APP_DIR, 'scenarios.json'), `${JSON.stringify(scenarios, null, 1)}\n`);
  const size = files.reduce((n, f) => n + f.bytes.length, 0);
  console.log(`built the bundle (${files.length} files, ${(size / 1024).toFixed(0)} kB), manifest.json, fixtures.json, scenarios.json`);
  const i = process.argv.indexOf('--install');
  if (i >= 0) {
    const out = process.argv[i + 1];
    writeFileSync(out, JSON.stringify({ ...manifest, fixtures, scenarios }));
    const filesOut = out.replace(/\.json$/, '') + '.files.json';
    writeFileSync(filesOut, JSON.stringify(uploadList(files)));
    console.log(`wrote the install manifest to ${out} and its files to ${filesOut}`);
  }
}

if (isMain(import.meta.url)) main();

/**
 * The PovGrad library app's data model (the COMPONENT CATALOGUE), declared once.
 * `scripts/povgrad-build.ts` turns it into apps/povgrad-library/manifest.json (collections, one
 * create and one update action per collection, roles, settings, host events, pages, fixtures,
 * scenarios). apps/povgrad-library/DATA.md documents every collection and field.
 *
 * References between records are natural keys held in text fields (program.key, component.key,
 * variant.key, choice.key, block.key), not `ref` fields: the library's records then load into any
 * workspace in any order without remapping ids, and the generator reads the same keys offline.
 */
type F = Record<string, unknown>;
const t = (label: string, extra: F = {}): F => ({ type: 'text', label, ...extra });
const req = (label: string, extra: F = {}): F => ({ type: 'text', label, required: true, ...extra });
const long = (label: string, max = 20000, extra: F = {}): F => ({ type: 'longtext', label, max, ...extra });
const num = (label: string): F => ({ type: 'number', label });
const bool = (label: string): F => ({ type: 'bool', label });
const json = (label: string, kb = 32, extra: F = {}): F => ({ type: 'json', label, max_kb: kb, ...extra });
const program = req('Program (key)', { help: 'The program record\'s key, e.g. smallholder-seasonal-v07.' });

export interface CollectionSpec { label: string; title_field: string; fields: Record<string, F> }

export const BLOCK_TYPES = ['standard', 'shared_section', 'form', 'script', 'lesson', 'coaching_session', 'curriculum_intro', 'instrument'];
export const CHOICE_KINDS = ['single_select', 'multi_select', 'number', 'yes_no', 'text', 'money'];

export const COLLECTIONS: Record<string, CollectionSpec> = {
  phases: { label: 'Phases', title_field: 'name', fields: {
    key: req('Key'), name: req('Name'), description: long('What happens in this phase', 2000), order: num('Order'), icon: t('Icon key') } },
  components: { label: 'Components', title_field: 'name', fields: {
    key: req('Key', { help: 'e.g. household-id; never changes' }), code: t('Library code (b01 … b17; empty = no module of its own in the PDD)'), name: req('Name'),
    pdd_name: t('Name of its module in the PDD (if not its name)'),
    phase: req('Phase (key)'), order: num('Order within its phase'), library_order: num('Order in the PDD (b01 … b17)'),
    icon: t('Icon key'), purpose: t('Purpose (one line)'), description: long('Description (2–3 plain sentences)', 2000),
    required: bool('Always on (cannot be switched off)'), required_basis: long('Why it is (or is not) always on', 2000),
    required_confirmed: bool('That answer is confirmed by a source'),
    intro: long('Intro shown under the module heading in the PDD ({{tokens}})', 5000) } },
  variants: { label: 'Variants', title_field: 'name', fields: {
    key: req('Key', { help: 'The option ID, e.g. household-id.registry' }), component: req('Component (key)'), name: req('Name'),
    order: num('Order'), when_to_choose: t('When to choose this (one line)'), summary: t('What it does (one line)'),
    adds: json('What it adds: {forms, roles, payments, lessons}', 16),
    sections: json('PDD sections, in order: [{key, label, text} | {key, label, block}]', 128,
      { help: 'What it does, Who and when, Records, Gates, Payment and verification, Settings ({{settings:N}} marks a choices table), Shared sections included, Form content (a form block), Off-platform, Learn, Indicators, Open questions.' }),
    id_note: t('Note after the ID'), not_used_label: t('Name in an "Options not used" list (if not its name)'), status: t('Status') } },
  choices: { label: 'Choices', title_field: 'label', fields: {
    key: req('Key', { help: '<variant>#<table>/<slug>' }), variant: req('Variant (key)'), table: num('Choices table (0 = first)'),
    order: num('Order'), label: req('Label'), kind: { type: 'enum', label: 'Kind', options: CHOICE_KINDS, required: true },
    options: json('Options: [{value, label}] (select and yes/no kinds)', 16), unit: t('Unit (number kind)'),
    min: num('Minimum'), max: num('Maximum'), range: bool('A range (min and max)'), currency: t('Currency (money kind)'),
    default: json('Default value (null = none)', 4), help: long('Help', 2000), allowed_values: long('Allowed values, as the library words them', 2000),
    typing_note: long('Why it is free text (text kind)', 2000), only_if_set: bool('Shown only where a program sets it'),
    explain: long('What it controls and why a designer would change it, in plain words', 2000),
    explain_source: t('Where the explanation comes from (e.g. PDD v0.7 §3.8 Settings row)') } },
  blocks: { label: 'Building blocks', title_field: 'title', fields: {
    key: req('Key', { help: 'type.name[@program or @revision]' }), type: { type: 'enum', label: 'Type', options: BLOCK_TYPES, required: true },
    title: req('Title'), summary: long('Summary (one line)', 2000), body: long('Body (markdown, {{tokens}})', 50000),
    used_by: json('Used by: component and variant keys', 8), program: t('Program (key; empty = the library\'s)'),
    revision_of: t('Revision of (block key; empty = a baseline block)'), status: t('Status'), source: long('Source', 2000),
    order: num('Order'), meta: json('Type-specific fields', 16) } },
  doc_texts: { label: 'Document texts', title_field: 'title', fields: {
    key: req('Key'), title: t('Title'), text: long('Text (markdown, {{tokens}})', 50000) } },
  programs: { label: 'Programs', title_field: 'name', fields: {
    key: req('Key', { help: 'Lowercase letters, digits and hyphens; never changes.' }), name: req('Name'),
    display_name: t('Full name (header line)'), short_name: t('Short name (as in "<short> value")'),
    version: t('Version'), generated: t('Generated on'), replaces: t('Replaces'), prior_version: t('Prior build version'),
    prior_apps: t('Prior build apps'),
    changed_on: { type: 'date', label: 'Last changed on', help: 'The date of the program\'s newest change (its source document, or an editor\'s save in the app).' },
    status: { type: 'enum', label: 'Status', options: ['draft', 'published', 'archived'], default: 'draft' },
    published: bool('Published'), coach_display_name: t('Coach role shown as'), group_display_name: t('Savings group shown as'),
    curriculum_title: t('Curriculum title'), curriculum: t('Curriculum (program key whose sessions it uses)'),
    copied_from: t('Copied from (program key)'), based_on: t('Based on (the baseline program key)'),
    block_revisions: json('Block revisions picked: {block key: revision key}', 16), summary: long('Summary', 2000),
    notes: long('Notes', 5000) } },
  program_components: { label: 'Program components', title_field: 'component', fields: {
    program, component: req('Component (key)'), enabled: bool('Switched on'), variant: t('Variant (key)'),
    values: json('Choice values: {choice key: {value, text}}', 64), table_label: t('Wording in the module table, if not the variant key'),
    intro: long('This program\'s module intro (empty = the component\'s)', 5000), note: long('Note', 2000) } },
  program_overrides: { label: 'Program wording', title_field: 'key', fields: {
    program, key: req('Key', { help: 'A document text key, option:<variant>:<section key>, or scripts.order (a JSON list of script keys)' }),
    text: long('Text (markdown)', 50000), source: long('Source', 2000) } },
  script_uses: { label: 'Script status rows', title_field: 'label', fields: {
    program, order: num('Order'), label: long('Script or text', 2000), used_in: long('Used in', 2000),
    status: long('Status', 2000), script: t('Script key') } },
  criteria: { label: 'Graduation criteria', title_field: 'criterion', fields: {
    program, number: num('#'), criterion: long('Criterion', 2000), question: long('Question read to her', 5000),
    evidence: long('Evidence used instead', 2000), required: bool('Required'), alone_only: bool('Only alone') } },
  program_lessons: { label: 'Program lessons', title_field: 'title', fields: {
    program, role: { type: 'enum', label: 'Role', options: ['coach', 'enum'], required: true }, order: num('Order'),
    title: req('Lesson'), lesson: t('Lesson ID'), included_because: t('Included because the program uses'),
    source: t('Source in the prior build') } },
  specifics: { label: 'Program specifics (section 5)', title_field: 'item', fields: {
    program, order: num('Order'), item: req('Item'), value: long('Value', 5000) } },
  program_changes: { label: 'Changes since the baseline', title_field: 'delta_id', fields: {
    program, delta_id: req('Change id'), order: num('Order'), doc: t('Document'), target: long('Where (as the source says)', 2000),
    change: { type: 'enum', label: 'Change', options: ['replace', 'add', 'remove'] }, before: long('Before (baseline wording)', 5000),
    after: long('After (her ruling)', 5000), source: long('Source', 2000), live_status: long('In the live apps', 2000),
    note: long('Note', 2000), result: { type: 'enum', label: 'Result', options: ['applied', 'reconstructed', 'skipped'] },
    applied_as: t('Applied as'), location: long('Where it landed', 2000), reason: long('Why it was not applied', 2000) } },
  open_questions: { label: 'Open questions', title_field: 'title', fields: {
    key: req('Key (Q1 …)'), title: req('Question'), group: t('Group'), body: long('Detail (markdown)', 10000), order: num('Order'),
    components: json('Components (keys)', 4), blocks: json('Blocks (keys)', 4), programs: json('Programs (keys)', 4),
    status: { type: 'enum', label: 'Status', options: ['open', 'settled'], default: 'open' }, source: t('Source') } },
  library_rules: { label: 'Library rules', title_field: 'key', fields: {
    key: req('Key'), kind: { type: 'enum', label: 'Kind', required: true,
      options: ['lesson', 'script_use', 'criterion', 'specific', 'wording', 'block', 'intro', 'table_label', 'curriculum', 'family'] },
    when: json('Applies when the program uses (variant keys; [] = always)', 4), match: t('any or all of them'),
    focus: t('Only for this focus (empty = every program)'), order: num('Order'), role: t('Role (lessons)'),
    target: t('What it sets (lesson id, script key, document key, block key, …)'), label: long('Label', 2000),
    text: long('Text (markdown, {{tokens}})', 50000), extra: json('Kind-specific fields', 16), status: t('Status'),
    source: long('Source', 2000) } },
  import_flags: { label: 'Import flags', title_field: 'issue', fields: {
    source: t('Source document'), location: t('Where'), issue: long('Issue', 2000), text: long('Detail', 5000),
    status: { type: 'enum', label: 'Status', options: ['open', 'settled'], default: 'open' } } },
};

// The pages are bundle pages: scripts/povgrad/bundle.ts BUNDLE_PAGES.

/** Library-wide collections every page reads up front (program-scoped ones are queried by program). */
export const LIBRARY_SOURCES = ['phases', 'components', 'variants', 'choices', 'blocks', 'doc_texts', 'programs', 'open_questions', 'library_rules'];
export const PROGRAM_COLLECTIONS = ['program_components', 'program_overrides', 'criteria', 'script_uses', 'program_lessons',
  'specifics', 'program_changes'];

export const START_RUN_EVENT = {
  name: 'start-run',
  label: 'Start a build run',
  description: 'Asks the host (ace-web\'s Program design tab) to start an ACE build run from this program. The payload carries every generated document (PDD, common build document, summary, Learn text, curriculum, and program.json: the components, variants, typed choice values and blocks), so the host needs no read access to the app; the host re-checks who may run.',
  payload_schema: {
    type: 'object',
    required: ['program_id', 'program_name', 'program_version', 'library_version', 'documents'],
    properties: {
      program_id: { type: 'string' }, program_name: { type: 'string' }, program_version: { type: 'string' },
      library_version: { type: 'string' },
      documents: { type: 'array', items: { type: 'object', required: ['kind', 'title', 'markdown'], properties: {
        kind: { type: 'string', enum: ['pdd', 'common', 'summary', 'learn', 'curriculum', 'program-json'] },
        title: { type: 'string' }, markdown: { type: 'string' } } } },
      // The published file behind each instrument the program uses (a Drive file id); the host copies each into
      // the opp's inputs/, where the build checks a [FIXED] instrument against it (library 2.5.0).
      source_files: { type: 'array', items: { type: 'object', required: ['block', 'drive_file_id', 'name'], properties: {
        block: { type: 'string' }, title: { type: 'string' }, drive_file_id: { type: 'string' }, name: { type: 'string' } } } },
    },
  },
};

export const LINK_PROGRAM_EVENT = {
  name: 'link-program',
  label: 'Use this program for the opportunity',
  description: 'Asks the host (ace-web\'s Program design tab) to link the opportunity to this program, by its key, and to show it by its name and version. Sent from Use This Program on the Programs page or a program the opp is not linked to. The host re-checks who may change the link.',
  payload_schema: {
    type: 'object',
    required: ['program_id', 'program_name', 'program_version'],
    properties: { program_id: { type: 'string' }, program_name: { type: 'string' }, program_version: { type: 'string' } },
  },
};

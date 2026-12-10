/**
 * The PovGrad library app's data model, declared once. `scripts/povgrad-build.ts` turns it into
 * apps/povgrad-library/manifest.json (collections, one create and one update action per
 * collection, roles, settings, host events, pages, fixtures, scenarios).
 *
 * References between records are natural keys held in text fields (program.key, module.code,
 * option.option_id, setting_def.key, lesson.lesson_id), not `ref` fields: the library's records
 * then load into any workspace in any order without remapping ids, and the generator reads the
 * same keys offline.
 */
type F = Record<string, unknown>;
const t = (label: string, extra: F = {}): F => ({ type: 'text', label, ...extra });
const req = (label: string, extra: F = {}): F => ({ type: 'text', label, required: true, ...extra });
const long = (label: string, max = 20000, extra: F = {}): F => ({ type: 'longtext', label, max, ...extra });
const num = (label: string): F => ({ type: 'number', label });
const bool = (label: string): F => ({ type: 'bool', label });
const program = req('Program (key)', { help: 'The program record\'s key, e.g. smallholder-seasonal.' });

export interface CollectionSpec { label: string; title_field: string; fields: Record<string, F> }

export const COLLECTIONS: Record<string, CollectionSpec> = {
  standards: { label: 'Standards (S1–S12)', title_field: 'title', fields: {
    code: req('Code'), title: req('Title'), text: long('Text (markdown)'), order: num('Order'),
    locked: bool('Has fixed text ([FIXED])'), decided: bool('Decided (not "to confirm" / "proposed")') } },
  shared_sections: { label: 'Shared sections (H1–H7)', title_field: 'title', fields: {
    code: req('Code'), title: req('Title'), included_in: long('Included in', 2000), text: long('Text (markdown)'),
    settings_text: long('Settings', 2000), ace_items: long('[ACE] items', 5000), order: num('Order') } },
  modules: { label: 'Modules', title_field: 'name', fields: {
    code: req('Code', { help: 'b01 … b17' }), name: req('Name'), order: num('Order'),
    intro: long('Intro shown under the module heading', 5000) } },
  options: { label: 'Options', title_field: 'name', fields: {
    option_id: req('Option ID', { help: 'e.g. household-id.registry' }), module: req('Module (code)'), name: req('Name'),
    id_note: t('Note after the ID'), not_used_label: t('Name in an "Options not used" list (if not its name)'),
    segments: { type: 'json', label: 'Sections, in order: [{key, label, text}]', max_kb: 128,
      help: 'What it does, Who and when, Records, Gates, Payment and verification, Settings ({{settings:N}} marks a settings table), Shared sections included, Form content, Form: …, Off-platform, Learn, Indicators, Open questions.' },
    order: num('Order') } },
  setting_defs: { label: 'Setting definitions', title_field: 'name', fields: {
    key: req('Key', { help: '<option id>#<form>/<slug>' }), option: req('Option ID'), form: num('Settings table (0 = first)'),
    name: req('Setting'), allowed_values: long('Allowed values', 2000), order: num('Order') } },
  programs: { label: 'Programs', title_field: 'name', fields: {
    key: req('Key', { help: 'Lowercase letters, digits and hyphens; never changes.' }), name: req('Name'),
    display_name: t('Full name (header line)'), short_name: t('Short name (as in "<short> value")'),
    version: t('Version'), generated: t('Generated on'), replaces: t('Replaces'), prior_version: t('Prior build version'),
    prior_apps: t('Prior build apps'),
    status: { type: 'enum', label: 'Status', options: ['draft', 'published', 'archived'], default: 'draft' },
    published: bool('Published'), coach_display_name: t('Coach role shown as'), group_display_name: t('Savings group shown as'),
    curriculum_title: t('Curriculum title'), copied_from: t('Copied from (program key)'), notes: long('Notes', 5000) } },
  program_choices: { label: 'Program choices', title_field: 'module', fields: {
    program, module: req('Module (code)'), option: t('Option ID (empty = not used)'),
    table_label: t('Wording in the module table, if not the option ID'),
    intro: long('This program\'s module intro (empty = the module\'s)', 5000) } },
  program_settings: { label: 'Program settings', title_field: 'setting', fields: {
    program, setting: req('Setting (key)'), value: long('Value', 5000) } },
  program_texts: { label: 'Program texts', title_field: 'key', fields: {
    program, key: req('Key', { help: 'A library text key, option:<id>:<section key>, or scripts.order (a JSON list of script keys)' }),
    text: long('Text (markdown)', 50000) } },
  library_texts: { label: 'Library texts', title_field: 'title', fields: {
    key: req('Key'), title: t('Title'), text: long('Text (markdown, {{tokens}})', 50000) } },
  scripts: { label: 'Scripts (S12)', title_field: 'heading', fields: {
    key: req('Key'), program: t('Program (empty = every program that lists it)'), heading: req('Heading'),
    text: long('Text (markdown)', 50000), programs: t('Programs (as the script says)') } },
  script_uses: { label: 'Script status rows', title_field: 'label', fields: {
    program, order: num('Order'), label: long('Script or text', 2000), used_in: long('Used in', 2000),
    status: long('Status', 2000), script: t('Script key') } },
  criteria: { label: 'Graduation criteria', title_field: 'criterion', fields: {
    program, number: num('#'), criterion: long('Criterion', 2000), question: long('Question read to her', 5000),
    evidence: long('Evidence used instead', 2000), required: bool('Required'), alone_only: bool('Only alone') } },
  lessons: { label: 'Learn lessons', title_field: 'title', fields: {
    lesson_id: req('Lesson ID'), program: t('Program (only for a program\'s own first lesson)'),
    role: { type: 'enum', label: 'Role', options: ['coach', 'enum'], required: true }, role_label: t('Role as written'),
    title: req('Title'), tags: t('Included when (tags)'), text: long('Text (markdown)', 50000),
    preface: long('Text before the lesson heading', 5000), order: num('Order') } },
  program_lessons: { label: 'Program lessons', title_field: 'title', fields: {
    program, role: { type: 'enum', label: 'Role', options: ['coach', 'enum'], required: true }, order: num('Order'),
    title: req('Lesson'), lesson: t('Lesson ID'), included_because: t('Included because the program uses'),
    source: t('Source in the prior build') } },
  sessions: { label: 'Curriculum sessions', title_field: 'title', fields: {
    program, order: num('Order'), kind: { type: 'enum', label: 'Kind', options: ['front', 'core', 'financial-education'] },
    number: num('Number'), title: t('Heading'), text: long('Text (markdown)', 50000) } },
  specifics: { label: 'Program specifics (section 5)', title_field: 'item', fields: {
    program, order: num('Order'), item: req('Item'), value: long('Value', 5000) } },
  import_flags: { label: 'Import flags', title_field: 'issue', fields: {
    source: t('Source document'), location: t('Where'), issue: long('Issue', 2000), text: long('Detail', 5000),
    status: { type: 'enum', label: 'Status', options: ['open', 'settled'], default: 'open' } } },
};

export const PAGES = [
  { slug: 'library', title: 'Library', role: 'viewer' },
  { slug: 'programs', title: 'Programs', role: 'viewer' },
  { slug: 'program', title: 'Program design', role: 'viewer' },
];

/** Library-wide collections every page reads up front (program-scoped ones are queried by program). */
export const LIBRARY_SOURCES = ['modules', 'options', 'setting_defs', 'library_texts', 'scripts', 'lessons', 'standards',
  'shared_sections', 'programs'];
export const PROGRAM_COLLECTIONS = ['program_choices', 'program_settings', 'program_texts', 'criteria', 'script_uses',
  'program_lessons', 'sessions', 'specifics'];

export const START_RUN_EVENT = {
  name: 'start-run',
  label: 'Start a build run',
  description: 'Asks the host (ace-web\'s Program design tab) to start an ACE build run from this program. The payload carries every generated document, so the host needs no read access to the app; the host re-checks who may run.',
  payload_schema: {
    type: 'object',
    required: ['program_id', 'program_name', 'program_version', 'library_version', 'documents'],
    properties: {
      program_id: { type: 'string' }, program_name: { type: 'string' }, program_version: { type: 'string' },
      library_version: { type: 'string' },
      documents: { type: 'array', items: { type: 'object', required: ['kind', 'title', 'markdown'], properties: {
        kind: { type: 'string', enum: ['pdd', 'common', 'summary', 'learn', 'curriculum'] },
        title: { type: 'string' }, markdown: { type: 'string' } } } },
    },
  },
};

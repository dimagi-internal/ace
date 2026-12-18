/**
 * The PovGrad component catalogue: record types (one per collection, as app.query returns them
 * and as apps/povgrad-library/data/*.json holds them) and the in-memory shape the pages use
 * (`pgLibrary(records)` in generator.js; DATA.md § In memory). Types only: the pages are plain JSX
 * and the generator plain JS; this file is the contract a UI or a script codes against.
 *
 * References are natural keys in text fields, never record ids. JSON fields arrive parsed from
 * app.query but may be strings in hand-made records; `pgJson` in generator.js accepts both.
 */

/** Fields canopy adds to every record. Absent in data/*.json. */
export interface RecordMeta { id?: number | string; created_at?: string; updated_at?: string }

export type PhaseKey = 'find' | 'support' | 'track' | 'oversee';

export interface Phase extends RecordMeta {
  key: PhaseKey | string; name: string; description: string; order: number; icon: string;
}

export interface Component extends RecordMeta {
  key: string;               // e.g. "household-id"
  code: string;              // Sophie's module code, "b01" … "b17"
  name: string;              // "Household identification"
  phase: string;             // Phase.key
  order: number;             // order within its phase
  library_order: number;     // order in the PDD (b01 = 1)
  icon: string;              // icon key (lucide-style names: "map", "users", …)
  purpose: string;           // one line
  description: string;       // 2–3 plain sentences, from the source text
  required: boolean;         // true = cannot be switched off
  required_basis: string;    // why (a quote or "Unclear: … to confirm")
  required_confirmed: boolean; // false = the on/off answer is still to confirm with Sophie
  intro: string;             // the PDD's module intro ({{tokens}})
}

export interface VariantSection { key: string; label: string; text?: string; block?: string }

export interface Variant extends RecordMeta {
  key: string;               // the option ID, e.g. "household-id.registry"
  component: string;         // Component.key
  name: string;
  order: number;
  when_to_choose: string;    // one line
  summary: string;           // "What it does", first sentence
  adds: { forms: string[]; roles: string[]; payments: string[]; lessons: string[] };
  sections: VariantSection[]; // the PDD option sections, in order; a form section points at its block
  id_note: string;
  not_used_label: string;
  status: string;            // "specified" | "named only (no PDD specifies it)"
}

export type ChoiceKind = 'single_select' | 'multi_select' | 'number' | 'yes_no' | 'text' | 'money';
export interface ChoiceOption { value: string | boolean; label: string }

export interface Choice extends RecordMeta {
  key: string;               // "<variant>#<table>/<slug>", e.g. "savings.vsla#0/group-size"
  variant: string;           // Variant.key
  table: number;             // which choices table of the variant ({{settings:N}} in its sections)
  order: number;
  label: string;
  kind: ChoiceKind;
  options: ChoiceOption[];   // single_select, multi_select, yes_no ([{value: true, label}, {value: false, label}])
  unit: string;              // number
  min: number | null;
  max: number | null;
  range: boolean;            // number: the value is {min, max}
  currency: string;          // money: "NGN", "" = not stated
  default: unknown;          // null: the library states no default
  help: string;
  allowed_values: string;    // the library's own words (kept for the PDD)
  typing_note: string;       // why a text-kind choice is free text
  only_if_set: boolean;      // listed in a program's PDD only where the program sets it (choices added after the baseline)
  explain: string;           // plain words: what it controls and why a designer would change it (the (i) popover leads with it)
  explain_source: string;    // where `explain` comes from, e.g. "PDD v0.7 §3.8 Settings row"
}

/** A program's value for a choice: the typed value, and the words the PDD prints. */
export interface ChoiceValue {
  value: unknown;            // by kind: string (single_select), string[] (multi_select), boolean (yes_no), number | {min, max} (number), {amount, currency} (money), string (text); null = not read from the words
  text: string;              // what the PDD prints; when empty, the generator formats `value`
}

export type BlockType = 'standard' | 'shared_section' | 'form' | 'script' | 'lesson' | 'coaching_session' | 'curriculum_intro' | 'instrument';

export interface Block extends RecordMeta {
  key: string;               // "<type>.<name>", "@<program>" for a program's own copy, "@<date>[-<program>]" for a revision
  type: BlockType;
  title: string;
  summary: string;           // one line
  body: string;              // markdown with {{tokens}}
  used_by: string[];         // component and variant keys ([] = every program, e.g. "Always" lessons)
  program: string;           // "" = the library's; a program key = that program's own (scripts, program first lessons)
  revision_of: string;       // "" = a baseline block; else the block key it revises (picked via Program.block_revisions)
  status: string;            // "baseline" | "revised" | "reconstructed — confirm with Sophie"
  source: string;
  order: number;
  meta: Record<string, unknown>; // by type: standard {code, title, locked, decided}; shared_section {code, title, included_in, settings_text, ace_items};
                                 // script {script_key, programs}; lesson {lesson_id, role, role_label, tags, preface};
                                 // coaching_session / curriculum_intro {curriculum, kind, number}; form {variant, section}
}

export interface DocText extends RecordMeta { key: string; title: string; text: string }

export interface Program extends RecordMeta {
  key: string; name: string; display_name: string; short_name: string; version: string;
  generated: string; replaces: string; prior_version: string; prior_apps: string;
  status: 'draft' | 'published' | 'archived'; published: boolean;
  coach_display_name: string; group_display_name: string; curriculum_title: string;
  curriculum: string;        // program key whose curriculum sessions it uses
  copied_from: string;       // program key; scripts resolve along this chain
  based_on: string;          // the baseline program ("" for a baseline)
  block_revisions: Record<string, string>; // {block key: revision block key}
  summary: string; notes: string;
}

export interface ProgramComponent extends RecordMeta {
  program: string; component: string;
  enabled: boolean;          // switched on
  variant: string;           // Variant.key ("" when off; kept when switched off so it can be switched back)
  values: Record<string, ChoiceValue>; // {Choice.key: value}
  table_label: string;       // the PDD module table's wording, if not the variant key
  intro: string;             // this program's module intro ("" = the component's)
  note: string;
}

export interface ProgramOverride extends RecordMeta {
  program: string;
  key: string;               // a DocText key, "option:<variant>:<section key>", "option:<variant>:__segments", or "scripts.order"
  text: string; source: string;
}

export interface Criterion extends RecordMeta { program: string; number: number; criterion: string; question: string; evidence: string; required: boolean; alone_only: boolean }
export interface ScriptUse extends RecordMeta { program: string; order: number; label: string; used_in: string; status: string; script: string }
export interface ProgramLesson extends RecordMeta { program: string; role: 'coach' | 'enum'; order: number; title: string; lesson: string; included_because: string; source: string }
export interface Specific extends RecordMeta { program: string; order: number; item: string; value: string }

export interface ProgramChange extends RecordMeta {
  program: string; delta_id: string; order: number; doc: string; target: string;
  change: 'replace' | 'add' | 'remove'; before: string; after: string; source: string; live_status: string; note: string;
  result: 'applied' | 'reconstructed' | 'skipped'; applied_as: string; location: string; reason: string;
}

export interface OpenQuestion extends RecordMeta {
  key: string; title: string; group: string; body: string; order: number;
  components: string[]; blocks: string[]; programs: string[]; status: 'open' | 'settled'; source: string;
}

export interface ImportFlag extends RecordMeta { source: string; location: string; issue: string; text: string; status: 'open' | 'settled' }

/** Every collection, as loaded (data/*.json or app.query). */
export interface CatalogueRecords {
  phases: Phase[]; components: Component[]; variants: Variant[]; choices: Choice[]; blocks: Block[]; doc_texts: DocText[];
  programs: Program[]; program_components: ProgramComponent[]; program_overrides: ProgramOverride[];
  criteria: Criterion[]; script_uses: ScriptUse[]; program_lessons: ProgramLesson[]; specifics: Specific[];
  program_changes: ProgramChange[]; open_questions: OpenQuestion[]; import_flags: ImportFlag[];
}

// ---- In memory: pgLibrary(records) ------------------------------------------------------------------
export interface Library {
  phases: (Phase & { components: string[] })[];
  components: (Component & { variants: string[] })[];      // sorted by library_order
  variants: (Variant & { choices: string[] })[];
  choices: Choice[];
  blocks: Block[];
  programs: (Program & { components: Record<string, ProgramComponent> })[];
  openQuestions: OpenQuestion[];
  byKey: {
    phases: Record<string, Library['phases'][number]>; components: Record<string, Library['components'][number]>;
    variants: Record<string, Library['variants'][number]>; choices: Record<string, Choice>; blocks: Record<string, Block>;
    programs: Record<string, Library['programs'][number]>; openQuestions: Record<string, OpenQuestion>;
  };
}

// ---- Build output: buildInputPack(records, programKey, {libraryVersion}) --------------------------------
export interface UndecidedItem { kind: 'open-question' | 'reconstructed' | 'placeholder' | 'not-applied'; key: string; title: string; detail?: string; components?: string[]; blocks?: string[] }

export interface ProgramJson {
  format: 'povgrad-program/1';
  source: 'povgrad-library';  // how ACE recognises a library program.json among a run's inputs
  library_version: string;
  program: { key: string; name: string; version: string; status: string; based_on: string; generated: string; replaces: string;
    coach_role: string; savings_group_name: string; block_revisions: Record<string, string> };
  components: { key: string; name: string; phase: string; enabled: boolean;
    variant: { key: string; name: string; adds: { forms: string[]; roles: string[]; payments: string[]; lessons: string[] } } | null;
    options_not_used: { key: string; name: string; forms: string[] }[];  // the component's other variants (all of them when it is off)
    choices: { key: string; label: string; kind: ChoiceKind; unit: string; value: unknown; text: string; set: boolean }[] }[];
  blocks: string[];          // every block key the program's documents use
  criteria: { number: number; criterion: string; required: boolean; alone_only: boolean }[];
  changes: { id: string; result: string; change: string; target: string; location: string; source: string }[];
  undecided: UndecidedItem[];
  // Added in 2.3.0 so a build can be checked against program.json alone (ACE's library-fidelity-qa):
  lessons: { role: 'coach' | 'enum'; order: number; title: string; lesson: string }[];   // PDD section 4, in order per role
  curriculum: { title: string; sessions: { kind: string; number: number; title: string }[] };
  standards: { code: string; title: string; locked: boolean; decided: boolean }[];
  shared_sections: { code: string; title: string }[];
  // {words} the PDD leaves to the Settings table, with the record that supplies each; null = no record names it (flag, never fill)
  brace_words: { word: string; source: string | null }[];
}

export interface InputDocument { kind: 'pdd' | 'common' | 'summary' | 'learn' | 'curriculum' | 'program-json'; title: string; markdown: string }

export interface InputPack {
  program_summary: string;   // one plain page (markdown)
  pdd: string;               // Sophie's PDD skeleton (markdown)
  common: string;            // the common build document, with the program's block revisions
  learn: string;             // the Learn lesson text, with the program's lesson revisions
  curriculum: string;        // the program's curriculum
  program_json: ProgramJson;
  undecided: UndecidedItem[];
  documents: InputDocument[]; // what the start-run payload carries
}

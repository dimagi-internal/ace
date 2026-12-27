// PovGrad library app: the logic the screens run, kept apart from the view so it can be tested.
// Plain ES module, no DOM. Functions that need the shared generator (src/generator.js) take it as
// `G` (the object of its functions), so the bundle and the tests pass the same code.

export const QUERY_LIMIT = 2000 // canopy-web services.MAX_QUERY_LIMIT: one query returns at most this many rows

/** The library-wide collections, and the ones that hold a program's own records. */
export const LIBRARY_COLLECTIONS = ['phases', 'components', 'variants', 'choices', 'blocks', 'doc_texts', 'programs', 'open_questions', 'import_flags', 'library_rules']
export const PROGRAM_COLLECTIONS = ['program_components', 'program_overrides', 'criteria', 'script_uses', 'program_lessons', 'specifics', 'program_changes']
export const RULE_KINDS = ['lesson', 'script_use', 'criterion', 'specific', 'wording', 'block', 'intro', 'table_label', 'curriculum', 'family']
export const BLOCK_TYPES = ['form', 'lesson', 'script', 'coaching_session', 'curriculum_intro', 'instrument', 'standard', 'shared_section']

function dedupe(rows) {
  const seen = new Set()
  const out = []
  for (const r of rows) {
    const k = r && r.id != null ? 'id:' + r.id : JSON.stringify(r)
    if (seen.has(k)) continue
    seen.add(k)
    out.push(r)
  }
  return out
}

/**
 * Every record of a collection, though one query returns at most QUERY_LIMIT rows and canopy has no
 * offset. A full page is split: by `splitBy.values` of `splitBy.field` (equality filters), else read
 * from both ends (oldest first, newest first) and merged by id; more than that is an error, never a
 * silent truncation.
 */
export async function queryAll(app, collection, opts = {}) {
  const limit = opts.limit || QUERY_LIMIT
  const where = opts.where || undefined
  const ask = (w, order) => app.query(collection, w ? { where: w, limit, order } : { limit, order })
  const first = await ask(where, 'created_at')
  if (!Array.isArray(first)) throw new Error('Reading "' + collection + '" returned no list.')
  if (first.length < limit) return first
  const split = opts.splitBy
  if (split && split.values && split.values.length && !(where && split.field in where)) {
    const parts = []
    for (const v of split.values) {
      parts.push(...await queryAll(app, collection, { limit, where: Object.assign({}, where, { [split.field]: v }) }))
    }
    return dedupe(parts)
  }
  const last = await ask(where, '-created_at')
  const merged = dedupe(first.concat(last))
  if (merged.length >= 2 * limit) {
    throw new Error('"' + collection + '" holds more than ' + (2 * limit) + ' records, more than this page can read. Archive old records or ask for the page to read it in parts.')
  }
  return merged
}

/** Load the whole catalogue through app.query: the library, then every program's records split by program. */
export async function loadRecords(app, onProgress, limit = QUERY_LIMIT) {
  const records = {}
  let done = 0
  const total = LIBRARY_COLLECTIONS.length + PROGRAM_COLLECTIONS.length
  const tick = () => { done++; if (onProgress) onProgress(done / total) }
  await Promise.all(LIBRARY_COLLECTIONS.map(async (c) => {
    const split = c === 'blocks' ? { field: 'type', values: BLOCK_TYPES } : c === 'library_rules' ? { field: 'kind', values: RULE_KINDS } : null
    records[c] = await queryAll(app, c, split ? { limit, splitBy: split } : { limit })
    tick()
  }))
  const programKeys = (records.programs || []).map((p) => p.key)
  await Promise.all(PROGRAM_COLLECTIONS.map(async (c) => {
    records[c] = await queryAll(app, c, { limit, splitBy: { field: 'program', values: programKeys } })
    tick()
  }))
  return records
}

// ---- Choices ------------------------------------------------------------------------------------

/** Is a typed value empty (nothing chosen)? */
export function isEmptyValue(value) {
  if (value == null || value === '') return true
  if (Array.isArray(value)) return value.length === 0
  if (typeof value === 'object') {
    if ('amount' in value) return value.amount == null || value.amount === ''
    if ('min' in value || 'max' in value) return (value.min == null || value.min === '') && (value.max == null || value.max === '')
  }
  if (typeof value === 'number') return Number.isNaN(value)
  return false
}

/**
 * A program component's values with one choice set to a typed value. The words the PDD prints are
 * rewritten from the value (`text = pgFormatValue(choice, value)`, DATA.md § program_components);
 * an empty value unsets the choice.
 */
export function setChoiceValue(G, values, choice, value) {
  const out = Object.assign({}, values || {})
  if (isEmptyValue(value)) { delete out[choice.key]; return out }
  out[choice.key] = { value, text: G.pgFormatValue(choice, value) }
  return out
}

/** Change only the words a choice prints, keeping its typed value. */
export function setChoiceText(values, choice, text) {
  const out = Object.assign({}, values || {})
  const prev = out[choice.key] || { value: null, text: '' }
  out[choice.key] = { value: prev.value === undefined ? null : prev.value, text: String(text) }
  return out
}

/** The words a choice prints for a program (its own words, else its formatted value), as the PDD prints them. */
export function choiceText(G, choice, entry, program) {
  return entry ? G.pgValueText(choice, entry, program) : ''
}

/** Do a setting's printed words say something its typed value does not (ignoring case, spacing and punctuation)? */
export function wordsDiffer(text, formatted) {
  const norm = (x) => String(x == null ? '' : x).toLowerCase().replace(/[^a-z0-9]+/g, '')
  return norm(text) !== norm(formatted)
}

/** True when the words read as a placeholder still to be set. */
export function isPlaceholder(text) { return /placeholder|to be set|set before launch|tbd/i.test(String(text || '')) }

// ---- Program components ------------------------------------------------------------------------

/** Switch a component on or off. Off keeps its variant and values so it can be switched back. */
export function toggleComponent(pc, enabled, component) {
  if (component && component.required && !enabled) return pc
  const out = Object.assign({}, pc, { enabled: !!enabled })
  if (enabled && !out.variant && component && component.variants && component.variants.length) out.variant = component.variants[0]
  return out
}

/** Pick a variant: values of another variant's choices are dropped (they would print nowhere). */
export function selectVariant(pc, variantKey) {
  const vals = {}
  Object.keys(pc.values || {}).forEach((k) => { if (k.indexOf(variantKey + '#') === 0) vals[k] = pc.values[k] })
  return Object.assign({}, pc, { variant: variantKey, values: vals })
}

/** Replace a program component row in the records (immutably), matching by program and component. */
export function replaceProgramComponent(records, pc) {
  const rows = (records.program_components || []).slice()
  const i = rows.findIndex((r) => r.program === pc.program && r.component === pc.component)
  if (i >= 0) rows[i] = pc
  else rows.push(pc)
  return Object.assign({}, records, { program_components: rows })
}

/** The input an update/create of a program component sends (only declared fields). */
export function programComponentInput(pc) {
  return {
    program: pc.program, component: pc.component, enabled: !!pc.enabled, variant: pc.variant || '',
    values: pc.values || {}, table_label: pc.table_label || '', intro: pc.intro || '', note: pc.note || '',
  }
}

// ---- What a program is, in numbers ---------------------------------------------------------------

function uniq(list) {
  const seen = new Map()
  for (const x of list) {
    const k = String(x).trim().toLowerCase()
    if (k && !seen.has(k)) seen.set(k, String(x).trim())
  }
  return Array.from(seen.values())
}

/** The program's components switched on (with a variant), in library order. */
export function enabledComponents(lib, programKey) {
  const p = lib.byKey.programs[programKey]
  if (!p) return []
  return lib.components.filter((c) => p.components[c.key] && p.components[c.key].enabled && p.components[c.key].variant)
}

/** Counts and lists for the "Your Program" rail. */
export function programStats(G, lib, records, programKey) {
  const on = enabledComponents(lib, programKey)
  const p = lib.byKey.programs[programKey]
  const variants = on.map((c) => lib.byKey.variants[p.components[c.key].variant]).filter(Boolean)
  const adds = (k) => variants.flatMap((v) => (v.adds && v.adds[k]) || [])
  let undecided = []
  try { undecided = G.pgUndecided(records, programKey) } catch (e) { undecided = [] }
  const unset = on.reduce((n, c) => {
    const pc = p.components[c.key]
    const v = lib.byKey.variants[pc.variant]
    return n + (v ? v.choices.filter((k) => !lib.byKey.choices[k].only_if_set && !pc.values[k]).length : 0)
  }, 0)
  return {
    componentsOn: on.length,
    componentsTotal: lib.components.length,
    roles: uniq(adds('roles')),
    forms: uniq(adds('forms')),
    payments: adds('payments').length,
    paymentNotes: adds('payments'),
    // the lessons the documents list (its own, else the library's rules for the variants it uses)
    lessons: (() => { try { return derivedRows(G, records, programKey, 'program_lessons').map((l) => l.role + ':' + (l.lesson || l.title)) } catch (e) { return uniq(adds('lessons')) } })(),
    undecided,
    unsetChoices: unset,
    variants,
  }
}

/** Which component a `program_changes.location` lands in (null = library-wide or program-wide). */
export function changeComponents(lib, change) {
  const loc = String(change.location || '')
  const m = loc.match(/^(option|choice):([^:#]+)/)
  if (m) {
    const variantKey = m[2]
    const v = lib.byKey.variants[variantKey]
    return [v ? v.component : variantKey.split('.')[0]]
  }
  const b = loc.match(/^block:(.+)$/)
  if (b) {
    const block = lib.byKey.blocks[b[1]]
    if (!block) return []
    const used = (block.used_by || []).map((k) => (lib.byKey.variants[k] ? lib.byKey.variants[k].component : k))
    return uniq(used.filter((k) => lib.byKey.components[k]))
  }
  return []
}

/** Changes since the baseline, grouped: {byComponent: {key: [change]}, general: [change]}. */
export function changesByComponent(lib, records, programKey) {
  const out = { byComponent: {}, general: [] }
  ;(records.program_changes || []).filter((c) => c.program === programKey)
    .slice().sort((a, b) => (a.order || 0) - (b.order || 0))
    .forEach((c) => {
      const comps = changeComponents(lib, c)
      if (!comps.length) out.general.push(c)
      comps.forEach((k) => { (out.byComponent[k] = out.byComponent[k] || []).push(c) })
    })
  return out
}

/** Open questions (not settled) that concern this program (or its baseline) and a component. */
export function questionsByComponent(lib, programKey) {
  const p = lib.byKey.programs[programKey]
  const out = { byComponent: {}, general: [] }
  if (!p) return out
  lib.openQuestions.filter((q) => q.status !== 'settled' && (q.programs.indexOf(programKey) >= 0 || (p.based_on && q.programs.indexOf(p.based_on) >= 0) || (p.copied_from && q.programs.indexOf(p.copied_from) >= 0)))
    .forEach((q) => {
      if (!q.components.length) out.general.push(q)
      q.components.forEach((k) => { (out.byComponent[k] = out.byComponent[k] || []).push(q) })
    })
  return out
}

/** Reconstructed blocks this program uses, by component. */
export function reconstructedByComponent(lib, programKey) {
  const p = lib.byKey.programs[programKey]
  const out = {}
  if (!p) return out
  const picked = new Set(Object.values(p.block_revisions || {}))
  lib.blocks.filter((b) => /^reconstructed/.test(String(b.status || '')) && (b.program === programKey || picked.has(b.key)))
    .forEach((b) => {
      const comps = uniq((b.used_by || []).map((k) => (lib.byKey.variants[k] ? lib.byKey.variants[k].component : k)).filter((k) => lib.byKey.components[k]))
      comps.forEach((k) => { (out[k] = out[k] || []).push(b) })
    })
  return out
}

/**
 * When a program last changed: its own `changed_on` (the date of its source document, or of an editor's
 * last save here), else the newest updated_at among its records ('' when neither is there). A reload
 * stamps every record's updated_at, so that is only the fallback.
 */
/**
 * Where a program came from, in words: a copy names the program it was copied from (not that program's own
 * baseline), a revision names its baseline, an imported baseline says so, and a program started empty says
 * that. `kind`: copy | revision | baseline | scratch.
 */
export function programOrigin(program, programsByKey) {
  const by = programsByKey || {}
  const name = (p) => (p.name + ' ' + (p.version || '')).trim()
  // A copy of a baseline is that baseline's revision (copied_from = based_on); a copy of a revision is a copy.
  const copied = program.copied_from && program.copied_from !== program.based_on ? program.copied_from : ''
  const from = copied ? by[copied] : null
  if (from) return { kind: 'copy', label: 'Started from ' + name(from), from }
  if (copied) return { kind: 'copy', label: 'Started from another program', from: null }
  const base = program.based_on ? by[program.based_on] : null
  if (base) return { kind: 'revision', label: 'Based on ' + name(base), from: base }
  if (program.status === 'published') return { kind: 'baseline', label: 'Baseline, as imported', from: null }
  return { kind: 'scratch', label: 'Started from scratch', from: null }
}

/**
 * Whether the page may write its params into the host page's address (canopy.page.setParams). Framed by a
 * site (ace-web's Program design tab, `canopy.host.available`), it must not: the site's page owns its URL,
 * and a params write there redraws the frame, which canopy then stops answering.
 */
export function isFramed(canopy) { return !!(canopy && canopy.host && canopy.host.available) }

/** The `link-program` host event: the framing opp (ace-web) links this program and names it by its name and version. */
export const LINK_PROGRAM_EVENT = 'link-program'
export function linkProgramPayload(program) {
  return { program_id: program.key, program_name: program.name || '', program_version: program.version || '' }
}
/** Ask the framing site to link a program (must be called from a click, as every host event). */
export async function linkProgram(canopy, program) {
  if (!isFramed(canopy)) throw new Error('This page is not framed by an opportunity.')
  await canopy.host.emit(LINK_PROGRAM_EVENT, linkProgramPayload(program))
  return linkProgramPayload(program)
}

export function writesPageParams(canopy) {
  return !!(canopy && canopy.page && canopy.page.setParams) && !(canopy.host && canopy.host.available)
}

export function lastChanged(records, programKey) {
  const p = (records.programs || []).find((x) => x.key === programKey)
  if (p && p.changed_on) return String(p.changed_on)
  let best = p && p.updated_at ? p.updated_at : ''
  PROGRAM_COLLECTIONS.forEach((c) => (records[c] || []).forEach((r) => {
    if (r.program === programKey && r.updated_at && r.updated_at > best) best = r.updated_at
  }))
  return best
}

/** Today as YYYY-MM-DD (local), for `programs.changed_on`. */
export function today(now = new Date()) {
  return now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0') + '-' + String(now.getDate()).padStart(2, '0')
}

/** The update an editor's save makes to the program's date, or null when it already reads today. */
export function programDateUpdate(records, programKey, day) {
  const p = (records.programs || []).find((x) => x.key === programKey)
  if (!p || p.id == null || p.changed_on === day) return null
  return { action: 'update_programs', record: p.id, input: { changed_on: day } }
}

// ---- New programs -----------------------------------------------------------------------------------

export function slugify(name) {
  return String(name || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'program'
}

/** A key no program uses yet. */
export function uniqueProgramKey(records, base) {
  const taken = new Set((records.programs || []).map((p) => p.key))
  let k = slugify(base)
  if (!taken.has(k)) return k
  for (let i = 2; ; i++) if (!taken.has(k + '-' + i)) return k + '-' + i
}

const PROGRAM_FIELDS = ['key', 'name', 'display_name', 'short_name', 'version', 'generated', 'replaces', 'prior_version', 'prior_apps', 'changed_on',
  'status', 'published', 'coach_display_name', 'group_display_name', 'curriculum_title', 'curriculum', 'copied_from', 'based_on',
  'block_revisions', 'summary', 'notes']

/**
 * The creates a new program needs, in order: [{action, input}]. From `fromKey` it copies that
 * program's configuration and records (`planProgramCopy`); from scratch it switches on the
 * components that are always on and gives every component its first variant, switched off.
 */
export function planNewProgram(G, records, lib, opts) {
  const key = opts.key || uniqueProgramKey(records, opts.name)
  const name = String(opts.name || '').trim()
  const version = String(opts.version || 'v0.1').trim()
  const steps = []
  if (opts.fromKey) {
    const src = (records.programs || []).find((p) => p.key === opts.fromKey)
    if (!src) throw new Error('There is no program "' + opts.fromKey + '" to start from.')
    const program = {}
    PROGRAM_FIELDS.forEach((f) => { if (src[f] !== undefined) program[f] = src[f] })
    Object.assign(program, {
      key, name, display_name: name, short_name: name.split(/\s+/)[0], version, status: 'draft', published: false,
      generated: '', replaces: '', changed_on: opts.today || today(), copied_from: src.key, based_on: src.based_on || src.key,
      curriculum: src.curriculum || src.key, block_revisions: G.pgJson ? G.pgJson(src.block_revisions, {}) : (src.block_revisions || {}),
      summary: name + ' ' + version + ', started from ' + src.name + ' ' + (src.version || '') + '.', notes: '',
    })
    steps.push({ action: 'create_programs', collection: 'programs', input: program })
    const plan = G.planProgramCopy(records, src.key, { key })
    PROGRAM_COLLECTIONS.forEach((c) => (plan[c] || []).forEach((r) => steps.push({ action: 'create_' + c, collection: c, input: r })))
    return { key, steps }
  }
  steps.push({
    action: 'create_programs', collection: 'programs',
    input: { key, name, display_name: name, short_name: name.split(/\s+/)[0], version, status: 'draft', published: false,
      generated: '', replaces: '', changed_on: opts.today || today(), prior_version: '', prior_apps: '', coach_display_name: 'Coach', group_display_name: '',
      curriculum_title: '', curriculum: '', copied_from: '', based_on: '', block_revisions: {},
      summary: name + ' ' + version + ', started from scratch.', notes: '' },
  })
  lib.components.forEach((c) => {
    steps.push({ action: 'create_program_components', collection: 'program_components',
      input: { program: key, component: c.key, enabled: !!c.required, variant: c.variants[0] || '', values: {}, table_label: '', intro: '', note: '' } })
  })
  return { key, steps }
}

export const CREATE_MANY_LIMIT = 200 // canopy-web services.MAX_BULK: rows one createMany call takes

/**
 * Run a plan's creates with canopy's `createMany(action, inputs)`: the first step (the program record)
 * alone, then one call per collection, in the plan's order, at most CREATE_MANY_LIMIT rows each. A call
 * saves all its rows or none; a refused one stops the plan and throws, and what earlier calls saved
 * stays. `onProgress(done, total)` after each call.
 */
export async function runPlan(steps, createMany, { onProgress = () => {} } = {}) {
  if (!steps.length) return
  const calls = [{ action: steps[0].action, inputs: [steps[0].input] }]
  const byAction = new Map()
  steps.slice(1).forEach((s) => byAction.set(s.action, (byAction.get(s.action) || []).concat([s.input])))
  byAction.forEach((inputs, action) => {
    for (let i = 0; i < inputs.length; i += CREATE_MANY_LIMIT) calls.push({ action, inputs: inputs.slice(i, i + CREATE_MANY_LIMIT) })
  })
  let done = 0
  for (const c of calls) {
    await createMany(c.action, c.inputs)
    done += c.inputs.length
    onProgress(done, steps.length)
  }
}

// ---- Build: the start-run payload and the downloads ------------------------------------------------

/** The `start-run` host event payload (spec § 3): the input pack's documents for this program. */
export function startRunPayload(G, records, programKey, opts = {}) {
  return G.buildStartRunPayload(records, programKey, { programId: opts.programId != null ? opts.programId : programKey, libraryVersion: opts.libraryVersion || '' })
}

/**
 * Start a build run: through the host when the page is framed by one (ace-web's Program design
 * tab), else report that there is no host so the page can say where runs start.
 * Must be called from a click (canopy only believes a host event from a live gesture).
 */
export async function startBuildRun(G, canopy, records, programKey, opts = {}) {
  const host = canopy && canopy.host
  if (!host || !host.available) return { emitted: false, reason: 'no-host' }
  const payload = startRunPayload(G, records, programKey, opts)
  await host.emit('start-run', payload)
  return { emitted: true, payload }
}

/** File names and contents for each document of an input pack. */
export function packFiles(pack, program) {
  const base = slugify(program.name + ' ' + (program.version || ''))
  const ext = (d) => (d.kind === 'program-json' ? '.json' : '.md')
  const name = (d) => (d.kind === 'program-json' ? base + '-program' : base + '-' + d.kind)
  return pack.documents.map((d) => ({ kind: d.kind, title: d.title, name: name(d) + ext(d), mime: d.kind === 'program-json' ? 'application/json' : 'text/markdown', text: d.markdown }))
}

// ---- Saving: debounced, per record ----------------------------------------------------------------

/**
 * A saver that coalesces rapid edits of one record into one write after `delay` ms.
 * `save(key, run)`: `run()` returns a promise (the app.act); only the latest run for a key is sent.
 * `onState({pending, saving, error, savedAt})` reports for the saved indicator.
 */
export function createSaver({ delay = 700, onState = () => {}, now = () => Date.now(), setTimer = setTimeout, clearTimer = clearTimeout } = {}) {
  const timers = new Map()
  const latest = new Map()
  let saving = 0
  let error = null
  let savedAt = null
  const report = () => onState({ pending: latest.size, saving, error, savedAt })
  async function flush(key) {
    const run = latest.get(key)
    latest.delete(key)
    timers.delete(key)
    if (!run) return
    saving++
    report()
    try {
      await run()
      error = null
      savedAt = now()
    } catch (e) {
      error = (e && e.message) || String(e)
    } finally {
      saving--
      report()
    }
  }
  return {
    save(key, run) {
      latest.set(key, run)
      if (timers.has(key)) clearTimer(timers.get(key))
      timers.set(key, setTimer(() => flush(key), delay))
      report()
    },
    async flushAll() { await Promise.all(Array.from(latest.keys()).map((k) => { clearTimer(timers.get(k)); return flush(k) })) },
    state() { return { pending: latest.size, saving, error, savedAt } },
  }
}

/** A plain sentence for an error from canopy or the generator. */
export function errorSentence(e, doing) {
  const msg = (e && (e.message || e.error)) || String(e || '')
  const lead = doing ? 'Could not ' + doing + '. ' : ''
  if (/role|permission|forbidden|refused|403/i.test(msg)) return lead + 'You need the editor role on this app to change it.'
  if (/network|failed to fetch|timeout/i.test(msg)) return lead + 'The connection to canopy dropped. Try again in a moment.'
  return lead + (msg ? msg.replace(/^Error:\s*/, '').replace(/([^.])$/, '$1.') : 'Something went wrong.')
}

/** Why New Program stopped. canopy's "Nothing was saved" is about the one call it refused, so say it only when no earlier call saved anything. */
export function createFailure(e, someSaved) {
  const why = errorSentence(e, 'create the program').replace(/\s*Nothing was saved\.?$/, '')
  return why + (someSaved ? ' Records made so far stay; ask an editor to remove them, or try again with another name.' : ' Nothing was saved.')
}

// ---- What the build buttons do -------------------------------------------------------------------

/**
 * The build actions a page offers. Framed by a host (ace-web's Program design tab), Start Build Run is
 * the primary action. On canopy itself no run can start from the page, so Download Build Pack is the
 * primary action and "How builds start" says, quietly, where a run starts.
 */
export function buildActions(hostAvailable) {
  return hostAvailable
    ? { primary: { id: 'start-run', label: 'Start Build Run', icon: 'rocket' }, secondary: { id: 'download-pack', label: 'Download Build Pack', icon: 'download' } }
    : { primary: { id: 'download-pack', label: 'Download Build Pack', icon: 'download' }, secondary: { id: 'how-builds-start', label: 'How builds start', icon: 'circle-help' } }
}

/** The one line "How builds start" shows. */
export const HOW_BUILDS_START = 'A build run starts from the opportunity\'s Program Design tab in ace-web, which opens this program there.'

/** Where "How builds start" sends a person: ace-web's opportunities (the `ace_web_url` setting). */
export const ACE_WEB_URL = 'https://labs.connect.dimagi.com/ace/'
export function aceWebUrl(settings) {
  const u = String((settings && settings.ace_web_url) || '').trim()
  return /^https:\/\//.test(u) ? u : ACE_WEB_URL
}

/**
 * The quiet chips a component card carries, and what its drawer lists: open questions, wording to
 * confirm (reconstructed blocks) and the changes since the baseline.
 */
export function componentFlags(lib, records, programKey, componentKey) {
  const q = questionsByComponent(lib, programKey).byComponent[componentKey] || []
  const rec = reconstructedByComponent(lib, programKey)[componentKey] || []
  const ch = changesByComponent(lib, records, programKey).byComponent[componentKey] || []
  return { questions: q, toConfirm: rec, changes: ch, counts: { questions: q.length, toConfirm: rec.length, changes: ch.length } }
}

/**
 * What is still to decide before a build, from a program.json: the settings left open (by component, for the
 * list), the open questions, the wording to confirm and the placeholders, in one plain sentence.
 */
export function toDecide(json) {
  const comps = (json && json.components) || []
  const settings = comps.filter((c) => c.enabled && c.pdd_module !== false)
    .map((c) => ({ component: c.name, labels: (c.choices || []).filter((ch) => !ch.set).map((ch) => ch.label) }))
    .filter((g) => g.labels.length)
  const open = settings.reduce((n, g) => n + g.labels.length, 0)
  const und = (json && json.undecided) || []
  const n = (k) => und.filter((u) => u.kind === k).length
  const parts = [
    [open, 'setting', 'left open'],
    [n('open-question'), 'open question', 'in the library'],
    [n('reconstructed'), 'wording', 'to confirm'],
    [n('placeholder'), 'placeholder', 'to set'],
    [n('not-applied'), 'change', 'not applied'],
  ].filter((p) => p[0])
  const words = parts.map((p) => plural(p[0], p[1]) + ' ' + p[2])
  const sentence = words.length > 1 ? words.slice(0, -1).join(', ') + ' and ' + words[words.length - 1] : (words[0] || '')
  return { total: open + und.length, settings, words: sentence.charAt(0).toUpperCase() + sentence.slice(1) }
}

/** A chip's words: "1 open question", "2 open questions", "To confirm". */
export function plural(n, one, many) { return n + ' ' + (n === 1 ? one : (many || one + 's')) }

// ---- Program Settings: the dials a program sets beyond its components ------------------------------

/** The walk's focus choice: it picks whose wording (Smallholder's or Kaduna-adjacent's) the library's rules use. */
export const FOCUS_CHOICE = 'community-entry.walk#0/focus'

/** The program's focus value (farming unless the walk's focus says otherwise). */
export function programFocus(G, records, programKey) { return G.pgFocus(records, programKey) }

/** A program's record with some fields changed (immutably). */
export function setProgramFields(records, programKey, fields) {
  return Object.assign({}, records, { programs: (records.programs || []).map((p) => (p.key === programKey ? Object.assign({}, p, fields) : p)) })
}

/** The coaching curricula the library has (its curriculum rules): [{value, label, focus}]. */
export function curriculumChoices(records) {
  return (records.library_rules || []).filter((r) => r.kind === 'curriculum')
    .map((r) => ({ value: r.target, label: r.label || r.target, focus: r.focus || '' }))
}

/** The fields the curriculum dial writes: '' = follow the focus, 'none' = no curriculum, else a curriculum. */
export function curriculumFields(records, value) {
  if (!value) return { curriculum: '', curriculum_title: '' }
  if (value === 'none') return { curriculum: 'none', curriculum_title: '' }
  const c = curriculumChoices(records).find((x) => x.value === value)
  return { curriculum: value, curriculum_title: c ? c.label : '' }
}

/** A program's rows of a collection as its documents read them: its own, else the library's rules. */
export function derivedRows(G, records, programKey, collection) {
  const r = G.pgResolve(records, programKey)
  return (r[collection] || []).filter((x) => x.program === programKey).slice()
    .sort((a, b) => (Number(a.number != null ? a.number : a.order) || 0) - (Number(b.number != null ? b.number : b.order) || 0))
}

/** Does the program have rows of its own in a collection (else the library's rules supply them)? */
export function hasOwnRows(records, programKey, collection) {
  return (records[collection] || []).some((r) => r.program === programKey)
}

const ROW_FIELDS = {
  criteria: ['program', 'number', 'criterion', 'question', 'evidence', 'required', 'alone_only'],
  specifics: ['program', 'order', 'item', 'value'],
}

/**
 * The writes that make a program's own rows of `collection` read `next` (in order): the existing rows are
 * updated in place, extra ones created, surplus ones removed. [{action, record?, input}].
 */
export function planRowReplace(records, programKey, collection, next) {
  const fields = ROW_FIELDS[collection]
  const pick = (r) => { const o = {}; fields.forEach((f) => { if (r[f] !== undefined) o[f] = r[f] }); o.program = programKey; return o }
  const cur = (records[collection] || []).filter((r) => r.program === programKey)
    .sort((a, b) => (Number(a.number != null ? a.number : a.order) || 0) - (Number(b.number != null ? b.number : b.order) || 0))
  const steps = []
  next.forEach((r, i) => {
    if (cur[i] && cur[i].id != null) steps.push({ action: 'update_' + collection, record: cur[i].id, input: pick(r), index: i })
    else steps.push({ action: 'create_' + collection, input: pick(r), index: i })
  })
  cur.slice(next.length).forEach((r) => { if (r.id != null) steps.push({ action: 'delete_' + collection, record: r.id, input: {} }) })
  return steps
}

/** The records once a program's rows of `collection` read `next` (ids from `ids[index]` where known). */
export function replaceRows(records, programKey, collection, next, ids = {}) {
  const others = (records[collection] || []).filter((r) => r.program !== programKey)
  const cur = (records[collection] || []).filter((r) => r.program === programKey)
    .sort((a, b) => (Number(a.number != null ? a.number : a.order) || 0) - (Number(b.number != null ? b.number : b.order) || 0))
  const mine = next.map((r, i) => {
    const id = ids[i] != null ? ids[i] : cur[i] && cur[i].id
    return Object.assign({}, r, { program: programKey }, id != null ? { id } : {})
  })
  return Object.assign({}, records, { [collection]: others.concat(mine) })
}

// Graduation criteria: the graduation option's list, which apply, which are required, and their thresholds.
const THRESHOLD_RE = /\{criterion [^}]+\}/g
const js = (v, fallback) => { if (v == null || v === '') return fallback; if (typeof v === 'string') { try { return JSON.parse(v) } catch (e) { return fallback } } return v }
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** The library's criteria for the program's graduation option: [{key, label, question, evidence, required, alone_only, thresholds: [brace words]}]. */
export function libraryCriteria(records, variantKey) {
  return (records.library_rules || []).filter((r) => r.kind === 'criterion' && js(r.when, []).indexOf(variantKey) >= 0)
    .sort((a, b) => (a.order || 0) - (b.order || 0))
    .map((r) => {
      const x = js(r.extra, {})
      return { key: r.key, label: r.label, question: r.text, evidence: x.evidence || '', required: !!x.required, alone_only: !!x.alone_only,
        thresholds: (String(r.label).match(THRESHOLD_RE) || []) }
    })
}

/** The program's criteria as the dial shows them: each library criterion, whether it applies, required, threshold values. */
export function criteriaState(G, records, programKey, variantKey) {
  const lib = libraryCriteria(records, variantKey)
  const rows = derivedRows(G, records, programKey, 'criteria')
  return lib.map((c) => {
    const re = new RegExp('^' + esc(c.label).replace(/\\\{criterion [^}]+\\\}/g, '(.+?)') + '$', 's')
    const row = rows.find((r) => re.test(String(r.criterion)))
    const m = row ? String(row.criterion).match(re) : null
    const values = c.thresholds.map((w, i) => (m && m[i + 1] !== w ? m[i + 1] : ''))
    return Object.assign({}, c, { included: !!row, requiredNow: row ? !!row.required : c.required, values })
  })
}

/** The criteria rows for a dial state (in library order, numbered from 1; a threshold value replaces its {brace word}). */
export function criteriaRows(programKey, state) {
  return state.filter((c) => c.included).map((c, i) => {
    let k = 0
    const criterion = c.label.replace(THRESHOLD_RE, (w) => { const v = (c.values || [])[k++]; return v && String(v).trim() ? String(v).trim() : w })
    return { program: programKey, number: i + 1, criterion, question: c.question, evidence: c.evidence, required: !!c.requiredNow, alone_only: !!c.alone_only }
  })
}

/** Section 5 items with one value changed (the rest as the documents read them now). */
export function specificsWith(G, records, programKey, item, value) {
  return derivedRows(G, records, programKey, 'specifics').map((s, i) => ({ program: programKey, order: i + 1, item: s.item, value: s.item === item ? value : s.value }))
}

/** Section 5 items the program's display names and curriculum fill (shown, not edited, there). */
export function isGeneratedSpecific(s) { return /\{\{(coach|group|curriculum_title)\}\}/.test(String(s.value)) }

// ---- Info buttons: what each setting, component and way of running is, from the library's own words ----
// Only text the catalogue already holds (choices.explain/help/unit/range/default, components.purpose/description,
// variants.when_to_choose/summary/adds, the Program Settings help); where a setting has none, one line
// generated from its kind and options. Internal keys go under "Reference".

/** "A, B or C" */
export function listWords(items, last = 'or') {
  const xs = items.filter(Boolean)
  if (xs.length <= 1) return xs.join('')
  return xs.slice(0, -1).join(', ') + ' ' + last + ' ' + xs[xs.length - 1]
}

/** One line from a setting's kind and options, for a setting the library gives no help text. */
export function choiceKindLine(choice) {
  const opts = (choice.options || []).map((o) => o.label)
  switch (choice.kind) {
    case 'single_select': return opts.length ? 'Pick one: ' + listWords(opts) + '.' : 'Pick one option.'
    case 'multi_select': return opts.length ? 'Pick any of: ' + listWords(opts, 'and') + '.' : 'Pick any that apply.'
    case 'yes_no': return opts.length ? 'Choose ' + listWords(opts) + '.' : 'Choose yes or no.'
    case 'number': return choice.range ? 'A range: a number from and a number to.' : 'A number.'
    case 'money': return 'An amount of money, with its currency.'
    default: return 'Words the documents print as written.'
  }
}

function sentence(s) { const t = String(s || '').trim(); return !t ? '' : /[.!?)"]$/.test(t) ? t : t + '.' }

/**
 * A setting's info: { title, lines, quiet, reference }. `lines` lead with the plain-language explanation
 * (`choice.explain`: what it controls and why a designer would change it) and the typing note; `quiet` is
 * one quieter line with the allowed values (`help`), unit, range, currency and default. A setting with no
 * explanation falls back to its help text (or the kind line) as the first line.
 */
export function choiceInfo(choice, variant) {
  const lines = []
  const explain = String(choice.explain || '').trim()
  const help = String(choice.help || '').trim()
  const quiet = []
  if (explain) {
    lines.push(sentence(explain))
    quiet.push(help ? sentence(help) : choiceKindLine(choice))
  } else lines.push(help ? sentence(help) : choiceKindLine(choice))
  if (choice.typing_note) lines.push(sentence(choice.typing_note))
  if (choice.unit) quiet.push('Unit: ' + choice.unit + '.')
  if (choice.range) quiet.push('Set as a range: from and to.')
  if (choice.kind === 'money' && choice.currency) quiet.push('Currency: ' + choice.currency + '.')
  if (choice.default != null && choice.default !== '') quiet.push('Default: ' + (typeof choice.default === 'object' ? JSON.stringify(choice.default) : String(choice.default)) + '.')
  else quiet.push('If you leave it unset, the design doc marks it "To decide" and ACE lists it for you to confirm.')
  if (choice.only_if_set) quiet.push('Printed in the design doc only when this program sets it.')
  const reference = [['Key', choice.key], ['Kind', choice.kind]]
  if (variant) reference.push(['Part of', variant.name + ' (' + variant.key + ')'])
  if (choice.explain_source) reference.push(['Explained from', choice.explain_source])
  return { title: choice.label, lines: lines.filter(Boolean), quiet: quiet.filter(Boolean).join(' '), reference }
}

/** A component's info: its purpose and description; why it is always on. */
export function componentInfo(component) {
  const lines = []
  if (component.purpose) lines.push(sentence(component.purpose))
  if (component.description && component.description.trim() !== String(component.purpose || '').trim()) lines.push(sentence(component.description))
  if (component.required && component.required_basis) lines.push('Always on: ' + sentence(component.required_basis))
  if (!lines.length) lines.push(component.name + '.')
  const reference = [['Key', component.key]]
  if (component.code) reference.push(['Code', component.code])
  if (component.pdd_name && component.pdd_name !== component.name) reference.push(['PDD name', component.pdd_name])
  return { title: component.name, lines, reference }
}

/** What a way of running adds, in one line ("2 forms · 1 lesson · roles: coach"). */
export function variantAddsLine(variant) {
  const adds = (variant && variant.adds) || {}
  const bits = []
  if ((adds.forms || []).length) bits.push(plural(adds.forms.length, 'form'))
  if ((adds.lessons || []).length) bits.push(plural(adds.lessons.length, 'lesson'))
  if ((adds.roles || []).length) bits.push('roles: ' + adds.roles.join(', '))
  return bits.join(' · ')
}

/** A way of running's info: when to choose it, what it does, what it adds. */
export function variantInfo(variant) {
  const lines = []
  if (variant.when_to_choose) lines.push('When to choose it: ' + sentence(variant.when_to_choose))
  if (variant.summary) lines.push(sentence(variant.summary))
  const adds = variantAddsLine(variant)
  if (adds) lines.push('Adds ' + adds + '.')
  if (!lines.length) lines.push(variant.name + '.')
  const reference = [['Key', variant.key]]
  if (variant.status) reference.push(['Status', variant.status])
  const forms = (variant.adds && variant.adds.forms) || []
  if (forms.length) reference.push(['Forms', forms.join(', ')])
  return { title: variant.name, lines, reference }
}

/** The four Program Settings fields' help (the words 2.6.0 moved off the screen). */
export const SETTINGS_INFO = {
  coach: { title: 'Coach Role', lines: ['The name every form, lesson and message uses for the coach role, for example Coach or Mentor.'], reference: [['Field', 'coach_display_name']] },
  group: { title: 'Group Name', lines: ['What the app calls a savings group, for example farmer group or Business Savings Group.'], reference: [['Field', 'group_display_name']] },
  focus: {
    title: 'Focus',
    lines: ['Where Smallholder Seasonal and Kaduna-adjacent word a thing differently (scripts, some form wording, section 5), the library uses the wording that matches the focus.', 'The same setting as the walk\'s Focus.'],
    reference: [['Choice', 'community-entry.walk#0/focus']],
  },
  curriculum: {
    title: 'Curriculum',
    lines: ['The session guides group sessions and home visits follow. Default: the one that matches the focus.', 'Needs Group sessions or Individual coaching.'],
    reference: [['Field', 'curriculum']],
  },
}

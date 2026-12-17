// Program Builder: phases as sections, each component a card (switch, how it runs, its settings), quiet
// chips for open questions, wording to confirm and changes (details in a drawer), and the "Your Program" rail.
import { h, Fragment } from 'preact'
import { useMemo, useState, useEffect } from 'preact/hooks'
import { Button, Badge, Icon, Switch, OptionCards, Segmented, Chips, Select, TextInput, Callout, Empty, Drawer, PageMeta, InfoButton } from '../ui.jsx'
import { Markdown } from '../markdown.jsx'
import {
  programStats, changesByComponent, questionsByComponent, reconstructedByComponent, toggleComponent, selectVariant,
  setChoiceValue, choiceText, isPlaceholder, plural, wordsDiffer, programOrigin,
  FOCUS_CHOICE, programFocus, curriculumChoices, curriculumFields, criteriaState, criteriaRows, derivedRows, hasOwnRows,
  specificsWith, isGeneratedSpecific, choiceInfo, componentInfo, variantInfo, SETTINGS_INFO, listWords,
} from '../logic.js'

export const PHASE_TONE = { find: 'p-find', support: 'p-support', track: 'p-track', oversee: 'p-oversee' }
const CURRENCIES = ['NGN', 'USD', 'UGX', 'KES', 'ETB', 'GHS', 'TZS', 'RWF']

/**
 * Framed by an opportunity, on a program the opp is not linked to: say so, and offer to use this one
 * (Start Build Run builds only the opp's own program).
 */
export function LinkedNote({ ctx, program }) {
  if (!ctx.framed || !ctx.linked || ctx.linked === program.key) return null
  const other = ctx.lib.byKey.programs[ctx.linked]
  return (
    <div class="page-band">
      <div class="band-note band-note-action">
        <Icon name="info" size={14} />
        <span>This opportunity builds {other ? other.name + ' ' + other.version : 'another program'}. You are looking at {program.name} {program.version}.</span>
        {ctx.isEditor ? <Button size="sm" icon="link" onClick={() => ctx.useProgram(program)}>Use This Program Instead</Button> : null}
      </div>
    </div>
  )
}

// ---- Simple by default: the builder opens calm; "Show Details" restores every setting, chip and note ----

// The choice lives in this page (the app moves between its screens without reloading); the sandbox has no storage.
let detailsNow = null
/** Whether the builder shows every detail: the last choice on this page, else the page's `details` param. */
export function detailsOn(ctx) {
  if (detailsNow != null) return detailsNow
  return !!(ctx && ctx.params && ctx.params.details === '1')
}
function rememberDetails(on) { detailsNow = on }

/** A short line for each component's compact row (the full purpose is its tooltip). */
const SHORT_PURPOSE = {
  'community-entry': 'Learn each community before household work.',
  'household-id': 'Find the households to assess.',
  eligibility: 'Score and rank household poverty.',
  validation: 'Check the list with the community.',
  enrollment: 'Enroll each eligible woman who agrees.',
  onboarding: 'ID, phone and account before money.',
  consumption: 'Regular cash so households can eat.',
  savings: 'Groups that run their own savings.',
  'business-groups': 'Small groups run a business together.',
  livelihood: 'Plan the livelihood the grant funds.',
  sessions: 'Record each weekly group meeting.',
  'asset-transfer': 'Send the grant and confirm it arrived.',
  coaching: 'Home visits to coach each woman.',
  monitoring: 'Follow how her livelihood is going.',
  outcomes: 'Measure change with repeated surveys.',
  graduation: 'Decide graduation against the criteria.',
  supervision: 'Supervisors observe and support coaches.',
  escalation: 'Raise concerns and refer for help.',
  learn: 'Teach each role before it starts.',
}
export function shortPurpose(component) {
  if (SHORT_PURPOSE[component.key]) return SHORT_PURPOSE[component.key]
  const words = String(component.purpose || '').split(/\s+/).filter(Boolean)
  return words.length <= 8 ? words.join(' ') : words.slice(0, 8).join(' ').replace(/[,;:]$/, '') + '…'
}

/** The calm line about settings left on default (the rail and Review and Build). */
export const DEFAULTS_LINE = 'Ready to build. Anything left on default is listed for you to confirm.'
/** What the documents are, in one line (the Documents view and Review and Build). */
export const DOCS_LINE = 'Generated from your choices. This is what ACE builds from.'

export function ProgramHeader({ ctx, program, view, details, onDetails }) {
  const origin = programOrigin(program, ctx.lib.byKey.programs)
  const s = ctx.saveState
  let saved = null
  if (!ctx.isEditor) saved = <span class="save-state" title="Only editors save changes"><Icon name="eye" size={14} />Exploring, not saved</span>
  else if (s.error) saved = <span class="save-state error"><Icon name="circle-alert" size={14} />Not saved</span>
  else if (s.pending || s.saving) saved = <span class="save-state"><Icon name="loader-circle" size={14} class="spin" />Saving</span>
  else if (s.savedAt) saved = <span class="save-state ok"><Icon name="circle-check" size={14} />All changes saved</span>
  return (
    <div class="program-header">
      <div class="program-header-inner">
        <div class="program-header-left">
          <nav class="crumbs" aria-label="Breadcrumb">
            <a href="#" onClick={(e) => { e.preventDefault(); ctx.go('programs', {}) }}>Programs</a>
            <Icon name="chevron-right" size={14} />
            <span aria-current="page">{program.name} {program.version}</span>
          </nav>
          <div class="program-title-row">
            <h1 class="program-title">{program.name}</h1>
            <span class="version version-lg">{program.version}</span>
            <Badge tone={program.status === 'published' ? 'success' : 'info'}>{program.status === 'published' ? 'Published' : 'Draft'}</Badge>
            {origin.kind !== 'baseline' ? <span class="muted-sm hide-narrow">{origin.label}</span> : null}
          </div>
          <PageMeta ctx={ctx} />
        </div>
        <div class="program-header-right">
          {saved}
          {onDetails ? (
            <label class="details-toggle" title="Show every setting, open question and note on each component">
              <Switch checked={!!details} label="Show details" onChange={onDetails} />
              <span>Show Details</span>
            </label>
          ) : null}
          <Segmented label="View" value={view} onChange={(v) => ctx.setParams(Object.assign({}, ctx.params, { view: v === 'build' ? '' : v, doc: v === 'preview' ? ctx.params.doc || 'summary' : '', build: '' }))}
            options={[{ value: 'build', label: 'Design', icon: 'sliders-horizontal' }, { value: 'preview', label: <>Documents<span class="seg-extra"> (generated)</span></>, icon: 'file-text', title: DOCS_LINE }]} />
        </div>
      </div>
    </div>
  )
}

function ChoiceControl({ ctx, choice, entry, onValue, disabled }) {
  const v = entry ? entry.value : null
  const id = 'c-' + choice.key.replace(/[^a-zA-Z0-9]/g, '-')
  const opts = (choice.options || []).map((o) => ({ value: o.value, label: o.label }))
  // unset reads "Default"; a value the source words but no typed value holds reads as its words
  const ph = entry && entry.text && v == null ? String(entry.text) : 'Default'
  switch (choice.kind) {
    case 'yes_no':
      return <Segmented label={choice.label} value={v === true ? true : v === false ? false : null} disabled={disabled} size="sm"
        options={opts.length ? opts : [{ value: true, label: 'Yes' }, { value: false, label: 'No' }]} onChange={onValue} />
    case 'single_select':
      if (opts.length <= 3 && opts.every((o) => String(o.label).length <= 18)) {
        return <Segmented label={choice.label} value={v} options={opts} onChange={onValue} disabled={disabled} size="sm" />
      }
      return <Select id={id} value={v} options={opts} placeholder={ph} onChange={(x) => onValue(x === '' ? null : x)} disabled={disabled} ariaLabel={choice.label} />
    case 'multi_select':
      return <Chips label={choice.label} options={opts} values={Array.isArray(v) ? v : []} onChange={onValue} disabled={disabled} />
    case 'number': {
      const num = (x) => (x === '' || x == null ? null : Number(x))
      if (choice.range) {
        const r = v && typeof v === 'object' ? v : {}
        return (
          <div class="range-inputs">
            <TextInput type="number" ariaLabel={choice.label + ' from'} value={r.min} min={choice.min} max={choice.max} placeholder="Default" disabled={disabled}
              suffix={choice.unit} onCommit={(x) => onValue(num(x) == null && r.max == null ? null : { min: num(x), max: r.max == null ? null : r.max })} />
            <span class="range-sep">to</span>
            <TextInput type="number" ariaLabel={choice.label + ' to'} value={r.max} min={choice.min} max={choice.max} placeholder="Default" disabled={disabled}
              suffix={choice.unit} onCommit={(x) => onValue(num(x) == null && r.min == null ? null : { min: r.min == null ? null : r.min, max: num(x) })} />
          </div>
        )
      }
      return <TextInput id={id} type="number" value={typeof v === 'number' ? v : ''} min={choice.min} max={choice.max} suffix={choice.unit} placeholder={ph}
        disabled={disabled} ariaLabel={choice.label} onCommit={(x) => onValue(num(x))} class="input-num" />
    }
    case 'money': {
      const m = v && typeof v === 'object' ? v : {}
      const cur = m.currency || choice.currency || 'NGN'
      return (
        <div class="money-inputs">
          <div class="select select-sm">
            <select aria-label={choice.label + ' currency'} value={cur} disabled={disabled}
              onChange={(e) => onValue(m.amount == null ? null : { amount: m.amount, currency: e.currentTarget.value })}>
              {CURRENCIES.concat(CURRENCIES.indexOf(cur) < 0 ? [cur] : []).map((c) => <option value={c}>{c}</option>)}
            </select>
            <Icon name="chevron-down" size={14} class="select-caret" />
          </div>
          <TextInput id={id} type="number" value={m.amount} placeholder="Default" disabled={disabled} ariaLabel={choice.label + ' amount'}
            onCommit={(x) => onValue(x === '' ? null : { amount: Number(x), currency: cur })} />
        </div>
      )
    }
    default:
      return <TextInput id={id} value={typeof v === 'string' ? v : (entry && entry.text) || ''} multiline={String((entry && entry.text) || '').length > 60}
        placeholder="Default" disabled={disabled} ariaLabel={choice.label} onCommit={(x) => onValue(x.trim() ? x : null)} />
  }
}

export function ChoiceField({ ctx, program, choice, variant, entry, onValue, details }) {
  const text = choiceText(ctx.G, choice, entry, program)
  const typedMissing = entry && (entry.value == null) && entry.text
  const placeholder = isPlaceholder(text)
  // What the design doc prints is generator detail: in the card's tooltip, and shown on hover or focus.
  const printsAs = !!(entry && text && choice.kind !== 'text' && !typedMissing)
  // ...but always shown when the words say more than the value (they do not just restate it).
  const printsDiffer = printsAs && wordsDiffer(text, ctx.G.pgFormatValue(choice, entry.value))
  return (
    <div class={'choice' + (entry ? ' set' : '')} title={printsAs ? 'Prints as: ' + text : undefined}>
      <div class="choice-head">
        <label class="choice-label" for={'c-' + choice.key.replace(/[^a-zA-Z0-9]/g, '-')}>{choice.label}</label>
        <InfoButton info={choiceInfo(choice, variant)} />
        {placeholder ? <Badge tone="neutral">Placeholder</Badge> : null}
        {!entry ? <span class="choice-default" title="Left on default: ACE fills it in and lists it for you to confirm">Default</span> : null}
        {choice.only_if_set ? <Badge tone="neutral" title="Printed in the design doc only when this program sets it">Optional</Badge> : null}
      </div>
      <ChoiceControl ctx={ctx} choice={choice} entry={entry} onValue={onValue} />
      {typedMissing && details ? <div class="choice-note"><Icon name="info" size={13} />The source words it as "{entry.text}". Pick a value to replace those words.</div> : null}
      {printsAs && details ? <div class={'choice-prints' + (printsDiffer ? ' show' : '')}>Prints as: "{text}"</div> : null}
      {details && choice.kind === 'text' && choice.typing_note ? <div class="choice-help">{choice.typing_note}</div> : null}
      {details && (choice.kind === 'number' || choice.kind === 'money') && choice.allowed_values && !/^an? (range|number|amount)\.?$/i.test(choice.allowed_values.trim()) ? <div class="choice-help">Allowed: {choice.allowed_values}</div> : null}
    </div>
  )
}


// ---- Program Settings: the dials beyond the components ------------------------------------------------

/** Words with the change marks and struck wording taken out, for a dial's label. */
function plainWords(text) {
  return String(text || '').replace(/\[Removed: ~~[^~]*~~\]|~~[^~]*~~/g, '').replace(/\*\*[^*]+\*\*\s*/g, '').replace(/\s{2,}/g, ' ').trim()
}

const FOCUS_HELP = 'Where Smallholder Seasonal and Kaduna-adjacent word a thing differently (scripts, some form wording, section 5), the library uses the wording that matches the focus.'

export function ProgramSettings({ ctx, program, details }) {
  const { lib, G, records } = ctx
  const walk = program.components['community-entry'] || { program: program.key, component: 'community-entry', enabled: true, variant: 'community-entry.walk', values: {} }
  const focusChoice = lib.byKey.choices[FOCUS_CHOICE]
  const focusSet = walk.values && walk.values[FOCUS_CHOICE] ? walk.values[FOCUS_CHOICE].value : null
  const focus = programFocus(G, records, program.key)
  const curricula = curriculumChoices(records)
  const following = curricula.find((c) => c.focus === focus)
  const coachingOn = ['sessions', 'coaching'].some((k) => program.components[k] && program.components[k].enabled)
  const curValue = program.curriculum || ''
  const focusLabel = (v) => { const o = focusChoice && (focusChoice.options || []).find((x) => x.value === v); return o ? o.label : 'Farming' }
  const setFocus = (v) => ctx.updateProgramComponent(Object.assign({}, walk, { program: program.key, component: 'community-entry', values: setChoiceValue(G, walk.values, focusChoice, v) }))
  const curOptions = curricula.map((c) => ({ value: c.value, label: c.label })).concat([{ value: 'none', label: 'No coaching curriculum' }])
  const curTip = 'The session guides group sessions and home visits follow. Default: the one that matches the focus.' + (coachingOn ? '' : ' Needs Group sessions or Individual coaching.')
  const help = (text) => (details ? <div class="choice-help">{text}</div> : null)
  return (
    <section class="phase" id="phase-settings" aria-labelledby="phase-title-settings">
      <header class="phase-head">
        <span class="phase-num phase-num-lg p-settings"><Icon name="sliders-horizontal" size={16} /></span>
        <div>
          <h2 class="phase-title" id="phase-title-settings">Program Settings</h2>
          {details ? <p class="phase-desc">What the program calls its roles and groups, its focus, and the coaching curriculum. The documents use them throughout.</p> : null}
        </div>
      </header>
      <article class="comp-card on settings-card">
        <div class={'settings-row' + (details ? ' settings-row-details' : '')}>
          <div class="mini-field" title="The name every form, lesson and message uses for the coach role, for example Coach or Mentor.">
            <div class="mini-label-row"><label class="mini-label" for="ps-coach">Coach Role</label><InfoButton info={SETTINGS_INFO.coach} /></div>
            <TextInput id="ps-coach" value={program.coach_display_name || ''} placeholder="Coach" ariaLabel="Coach role shown as"
              onCommit={(x) => ctx.updateProgram(program.key, { coach_display_name: x.trim() || 'Coach' })} />
            {help('The name every form, lesson and message uses for the coach role, for example Coach or Mentor.')}
          </div>
          <div class="mini-field" title="What the app calls a savings group, for example farmer group or Business Savings Group.">
            <div class="mini-label-row"><label class="mini-label" for="ps-group">Group Name</label><InfoButton info={SETTINGS_INFO.group} /></div>
            <TextInput id="ps-group" value={program.group_display_name || ''} placeholder="Default" ariaLabel="Savings group shown as"
              onCommit={(x) => ctx.updateProgram(program.key, { group_display_name: x.trim() })} />
            {help('What the app calls a savings group, for example farmer group or Business Savings Group.')}
          </div>
          <div class="mini-field" title={FOCUS_HELP}>
            <div class="mini-label-row"><label class="mini-label" for="ps-focus">Focus</label><InfoButton info={SETTINGS_INFO.focus} /></div>
            {focusChoice ? (
              <Select id="ps-focus" ariaLabel="Focus" value={focusSet} placeholder={'Default: ' + focusLabel(focus)}
                options={(focusChoice.options || []).map((o) => ({ value: o.value, label: o.label }))} onChange={(v) => setFocus(v || null)} />
            ) : null}
            {help(FOCUS_HELP + ' The same setting as the walk\'s Focus.')}
          </div>
          <div class="mini-field" title={curTip}>
            <div class="mini-label-row"><label class="mini-label" for="ps-curriculum">Curriculum</label><InfoButton info={SETTINGS_INFO.curriculum} /></div>
            <Select id="ps-curriculum" ariaLabel="Coaching curriculum" value={curValue} placeholder={'Default' + (following ? ': ' + following.label : '')}
              options={curOptions} onChange={(v) => ctx.updateProgram(program.key, curriculumFields(records, v))} />
            {help(curTip)}
          </div>
        </div>
      </article>
    </section>
  )
}

/** Graduation criteria: which of the graduation option's criteria apply, which are required, and their thresholds. */
function CriteriaDial({ ctx, program, variantKey }) {
  const { G, records } = ctx
  const state = criteriaState(G, records, program.key, variantKey)
  if (!state.length) return null
  const own = hasOwnRows(records, program.key, 'criteria')
  const save = (next) => ctx.replaceProgramRows(program.key, 'criteria', criteriaRows(program.key, next))
  const edit = (i, patch) => save(state.map((c, k) => (k === i ? Object.assign({}, c, patch) : c)))
  const on = state.filter((c) => c.included).length
  return (
    <div class="comp-section">
      <div class="comp-section-label">Graduation Criteria <span class="muted-sm">{on} of {state.length} apply{own ? '' : ', the library\'s list for this option'}</span></div>
      <ul class="criteria-list">
        {state.map((c, i) => (
          <li class={'criterion' + (c.included ? '' : ' off')} key={c.key}>
            <label class="criterion-check">
              <input type="checkbox" checked={c.included} onChange={(e) => edit(i, { included: e.currentTarget.checked })} />
              <span class="criterion-text">{plainWords(c.label).replace(/\s*\(required\)|\s*\(only alone\)/gi, '')}</span>
            </label>
            {c.included ? (
              <div class="criterion-dials">
                <Segmented label={'Criterion ' + (i + 1) + ': required'} size="sm" value={!!c.requiredNow}
                  options={[{ value: true, label: 'Required' }, { value: false, label: 'Counts toward the rule' }]} onChange={(v) => edit(i, { requiredNow: v })} />
                {c.thresholds.map((w, k) => (
                  <TextInput key={w} ariaLabel={'Threshold: ' + w.replace(/[{}]/g, '')} value={c.values[k] || ''} placeholder={w.replace(/^\{criterion /, 'Threshold: ').replace(/\}$/, '') + ' (set after baseline)'}
                    onCommit={(x) => { const values = c.values.slice(); values[k] = x; edit(i, { values }) }} class="criterion-threshold" />
                ))}
              </div>
            ) : null}
          </li>
        ))}
      </ul>
      <div class="choice-help">How many must be met is the Rule setting above. A threshold left empty stays a placeholder for ACE to flag.</div>
    </div>
  )
}

/** Design doc section 5: the program's specifics and placeholders, each as words to set. */
function SpecificsCard({ ctx, program, details }) {
  const { G, records } = ctx
  const [open, setOpen] = useState(false)
  const rows = derivedRows(G, records, program.key, 'specifics')
  if (!rows.length) return null
  const own = rows.filter((s) => !isGeneratedSpecific(s))
  const grid = (
    <div class="settings-grid">
      {rows.map((s) => {
        const generated = isGeneratedSpecific(s)
        const text = plainWords(s.value)
        return (
          <div class={'choice set' + (generated ? ' choice-generated' : '')} key={s.item}>
            <div class="choice-head">
              <span class="choice-label">{s.item}</span>
              {!generated && isPlaceholder(text) ? <Badge tone="neutral">Placeholder</Badge> : null}
            </div>
            {generated ? <div class="choice-help">From Program Settings.</div> : (
              <TextInput ariaLabel={s.item} value={text} multiline={text.length > 60}
                onCommit={(x) => ctx.replaceProgramRows(program.key, 'specifics', specificsWith(G, records, program.key, s.item, x.trim()))} />
            )}
          </div>
        )
      })}
    </div>
  )
  return (
    <section class="phase" id="phase-specifics" aria-labelledby="phase-title-specifics">
      <header class="phase-head">
        <span class="phase-num phase-num-lg p-settings"><Icon name="file-text" size={16} /></span>
        <div>
          <h2 class="phase-title" id="phase-title-specifics">Program Specifics</h2>
          {details ? <p class="phase-desc">What the design doc lists as this program's specifics and placeholders. Set what you know; anything left as a placeholder is flagged for ACE, never filled in.</p> : null}
        </div>
      </header>
      {details ? <article class="comp-card on settings-card">{grid}</article> : (
        <article class="comp-card on comp-row comp-row-solo">
          <Adjust open={open} onToggle={() => setOpen(!open)} label="Adjust specifics (optional)" count={plural(own.length, 'item') + ' · defaults are fine'} id="adj-specifics">
            {grid}
          </Adjust>
        </article>
      )}
    </section>
  )
}

/** The small "Adjust … (optional)" disclosure under a compact row. */
function Adjust({ open, onToggle, label, count, id, children }) {
  return (
    <div class={'adjust' + (open ? ' open' : '')}>
      <button type="button" class="adjust-btn" aria-expanded={open ? 'true' : 'false'} aria-controls={id} onClick={onToggle}>
        <Icon name={open ? 'chevron-down' : 'chevron-right'} size={14} />
        <span class="adjust-label">{label}</span>
        {count ? <span class="adjust-count">{count}</span> : null}
      </button>
      {open ? <div class="adjust-body" id={id}>{children}</div> : null}
    </div>
  )
}

const CONFIRM_TIP = 'Rebuilt from Sophie Feintuch\'s emails; confirm the wording with her.'

/** The details behind a card's chips: open questions, wording to confirm, changes since the baseline. */
export function ComponentDetailsDrawer({ ctx, program, component, questions, toConfirm, changes, baseVersion, section, onClose }) {
  useEffect(() => {
    if (!section) return
    const el = document.getElementById('cd-' + section)
    if (el) el.scrollIntoView({ block: 'start' })
  }, [section])
  return (
    <Drawer open onClose={onClose} width="min(640px, 94vw)" title={component ? component.name : 'Across the program'}
      subtitle={<><Icon name={component ? component.icon : 'circle-help'} size={14} />{program.name} {program.version}</>}>
      {questions.length ? (
        <section class="detail-section" id="cd-questions">
          <div class="detail-label">{plural(questions.length, 'open question')}</div>
          <ul class="plain-list">
            {questions.map((q) => (
              <li class="plain-item" key={q.key}>
                <div class="plain-title">{q.title.replace(/[:\s]+$/, '')}</div>
                <Markdown text={q.body} />
                <div class="ref">Reference {q.key}</div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {toConfirm.length ? (
        <section class="detail-section" id="cd-confirm">
          <div class="detail-label">Wording to confirm</div>
          <p class="muted-sm">{CONFIRM_TIP}</p>
          <ul class="plain-list">
            {toConfirm.map((b) => (
              <li class="plain-item" key={b.key}><div class="plain-title">{b.title}</div>{b.summary ? <p class="muted">{b.summary}</p> : null}<div class="ref">Reference {b.key}</div></li>
            ))}
          </ul>
        </section>
      ) : null}
      {changes.length ? (
        <section class="detail-section" id="cd-changes">
          <div class="detail-label">{plural(changes.length, 'change')} since {baseVersion}</div>
          <ul class="change-list">
            {changes.map((c) => (
              <li class="change" key={c.delta_id}>
                <div class="change-head">
                  <span class={'md-change md-change-' + (c.change === 'add' ? 'added' : c.change === 'remove' ? 'removed' : 'changed')}>{c.change === 'add' ? 'Added' : c.change === 'remove' ? 'Removed' : 'Changed'}</span>
                  {c.result === 'reconstructed' ? <Badge tone="neutral" title={CONFIRM_TIP}>To confirm</Badge> : null}
                  {c.result === 'skipped' ? <Badge tone="error">Not applied</Badge> : null}
                </div>
                <div class="change-target">{c.target}</div>
                {c.after ? <p class="change-after">{c.after}</p> : null}
                {c.result === 'skipped' && c.reason ? <p class="change-reason">Why not: {c.reason}</p> : null}
                <div class="change-source"><Icon name="history" size={12} />{c.source}</div>
                <div class="ref">Reference {c.delta_id}</div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </Drawer>
  )
}

/** How a component runs, as a quiet chip: a select when it has more than one way, else a label. */
function VariantChip({ ctx, component, pc, onPick }) {
  const { lib } = ctx
  const variant = lib.byKey.variants[pc.variant]
  if (!variant) return null
  const base = variantInfo(variant)
  const others = component.variants.filter((k) => k !== pc.variant).map((k) => lib.byKey.variants[k]).filter(Boolean)
  const info = Object.assign({}, base, {
    title: 'How it runs: ' + variant.name,
    lines: base.lines.concat(others.length ? ['Other ways: ' + listWords(others.map((o) => o.name)) + '. Show Details compares them.'] : []),
  })
  const help = <InfoButton info={info} label={component.name + ': how it runs'} />
  if (component.variants.length < 2) {
    return <span class="variant-wrap"><span class="variant-chip static" title={'How it runs: ' + variant.name + (variant.when_to_choose ? '. ' + variant.when_to_choose : '')}>{variant.name}</span>{help}</span>
  }
  return (
    <span class="variant-wrap">
      <span class="variant-chip" title={'How it runs' + (variant.when_to_choose ? ': ' + variant.when_to_choose : '')}>
        <select aria-label={component.name + ': how it runs'} value={pc.variant} onChange={(e) => onPick(e.currentTarget.value)}>
          {component.variants.map((k) => <option value={k}>{lib.byKey.variants[k].name}</option>)}
        </select>
        <Icon name="chevron-down" size={13} class="variant-caret" />
      </span>
      {help}
    </span>
  )
}

/** "12 settings · defaults", "12 settings · 9 chosen", "12 settings · all chosen". */
export function settingsCount(total, chosen) {
  if (!total) return ''
  if (!chosen) return plural(total, 'setting') + ' · defaults'
  if (chosen >= total) return plural(total, 'setting') + ' · all chosen'
  return plural(total, 'setting') + ' · ' + chosen + ' chosen, the rest default'
}

function ComponentCard({ ctx, program, component, changes, questions, reconstructed, baseVersion, onDetails, details }) {
  const { lib, G } = ctx
  const pc = program.components[component.key] || { program: program.key, component: component.key, enabled: !!component.required, variant: component.variants[0] || '', values: {} }
  const on = !!(pc.enabled && pc.variant)
  const variant = lib.byKey.variants[pc.variant]
  const [why, setWhy] = useState(false)
  const choices = variant ? variant.choices.map((k) => lib.byKey.choices[k]) : []
  const setCount = choices.filter((c) => pc.values[c.key]).length
  const required = !!component.required
  const update = (next) => ctx.updateProgramComponent(Object.assign({}, next, { program: program.key, component: component.key }))
  const [adjust, setAdjust] = useState(false)
  const chips = []
  if (questions.length) chips.push(<button type="button" class="flag flag-q" onClick={() => onDetails('questions')}><Icon name="circle-help" size={12} />{plural(questions.length, 'open question')}</button>)
  if (reconstructed.length) chips.push(<button type="button" class="flag" title={CONFIRM_TIP} onClick={() => onDetails('confirm')}><Icon name="clock" size={12} />To confirm</button>)
  if (changes.length) chips.push(<button type="button" class="flag flag-c" onClick={() => onDetails('changes')}><Icon name="git-compare" size={12} />{plural(changes.length, 'change')} since {baseVersion}</button>)

  if (!details) {
    const isGrad = component.key === 'graduation' && pc.variant
    const hasAdjust = on && (choices.length || isGrad || chips.length)
    const tip = component.purpose + (required && component.required_basis ? ' Always on: ' + component.required_basis : '')
    return (
      <article class={'comp-card comp-row' + (on ? ' on' : ' off')} id={'comp-' + component.key}>
        <div class="row-main">
          <span class={'comp-icon comp-icon-sm ' + PHASE_TONE[component.phase]}><Icon name={component.icon} size={16} /></span>
          <div class="row-titles" title={tip}>
            <h3 class="row-name">{component.name}{required ? <Icon name="lock" size={12} class="row-lock" label="Always on" /> : null}<InfoButton info={componentInfo(component)} /></h3>
            <p class="row-purpose">{shortPurpose(component)}</p>
          </div>
          {on ? <VariantChip ctx={ctx} component={component} pc={pc} onPick={(k) => update(selectVariant(pc, k))} /> : <span class="row-off">Off</span>}
          <Switch checked={on} locked={required} disabled={required} label={(on ? 'Switch off ' : 'Switch on ') + component.name}
            onChange={(v) => update(toggleComponent(pc, v, component))} />
        </div>
        {hasAdjust ? (
          <Adjust open={adjust} onToggle={() => setAdjust(!adjust)} id={'adj-' + component.key}
            label={choices.length || isGrad ? 'Adjust settings (optional)' : 'Notes (optional)'}
            count={choices.length ? settingsCount(choices.length, setCount) : isGrad ? 'criteria · defaults' : ''}>
            {isGrad ? <CriteriaDial ctx={ctx} program={program} variantKey={pc.variant} /> : null}
            {choices.length ? (
              <div class="choice-grid">
                {choices.map((c) => <ChoiceField key={c.key} ctx={ctx} program={program} choice={c} variant={variant} entry={pc.values[c.key]}
                  onValue={(val) => update(Object.assign({}, pc, { values: setChoiceValue(G, pc.values, c, val) }))} />)}
              </div>
            ) : null}
            {chips.length ? <div class="comp-flags">{chips}</div> : null}
          </Adjust>
        ) : null}
      </article>
    )
  }

  return (
    <article class={'comp-card' + (on ? ' on' : ' off')} id={'comp-' + component.key}>
      <header class="comp-head">
        <span class={'comp-icon ' + PHASE_TONE[component.phase]}><Icon name={component.icon} size={20} /></span>
        <div class="comp-titles">
          <div class="comp-name-row">
            <h3 class="comp-name">{component.name}</h3>
            <InfoButton info={componentInfo(component)} />
            {required ? <Badge tone="neutral" icon="lock">Always on</Badge> : null}
          </div>
          <p class="comp-purpose">{component.purpose}</p>
          {why ? <p class="comp-why">{component.required_basis}</p> : null}
        </div>
        <div class="comp-switch">
          <Switch checked={on} locked={required} disabled={required} label={(on ? 'Switch off ' : 'Switch on ') + component.name}
            onChange={(v) => update(toggleComponent(pc, v, component))} />
          <span class="comp-switch-label">{required ? 'Required' : on ? 'On' : 'Off'}</span>
        </div>
      </header>

      {on ? (
        <div class="comp-body">
          {component.variants.length > 1 ? (
            <div class="comp-section">
              <div class="comp-section-label">How it runs</div>
              <OptionCards label={component.name + ': how it runs'} value={pc.variant} columns={component.variants.length > 2 ? 2 : component.variants.length}
                onChange={(k) => update(selectVariant(pc, k))}
                options={component.variants.map((k) => {
                  const v = lib.byKey.variants[k]
                  const adds = v.adds || {}
                  const bits = []
                  if ((adds.forms || []).length) bits.push(plural(adds.forms.length, 'form'))
                  if ((adds.lessons || []).length) bits.push(plural(adds.lessons.length, 'lesson'))
                  if ((adds.roles || []).length) bits.push(adds.roles.join(', '))
                  return {
                    value: k, label: v.name, description: v.when_to_choose, meta: bits.join(' · '), info: <InfoButton info={variantInfo(v)} label={v.name + ' (how it runs)'} />,
                    badge: /named only/.test(v.status) ? <Badge tone="neutral" title="No design document specifies it yet">Not yet specified</Badge> : null,
                  }
                })} />
            </div>
          ) : variant ? (
            <div class="comp-variant-single">
              <span class="comp-section-label">How it runs</span>
              <span class="comp-variant-name">{variant.name}</span>
              <InfoButton info={variantInfo(variant)} label={variant.name + ' (how it runs)'} />
            </div>
          ) : null}

          {component.key === 'graduation' && pc.variant ? <CriteriaDial ctx={ctx} program={program} variantKey={pc.variant} /> : null}
          {choices.length ? (
            <div class="comp-section">
              <div class="comp-section-label">Settings <span class="muted-sm">{settingsCount(choices.length, setCount)}</span></div>
              <div class="choice-grid">
                {choices.map((c) => <ChoiceField key={c.key} ctx={ctx} program={program} choice={c} variant={variant} entry={pc.values[c.key]} details
                  onValue={(val) => update(Object.assign({}, pc, { values: setChoiceValue(G, pc.values, c, val) }))} />)}
              </div>
            </div>
          ) : null}
        </div>
      ) : (
        <div class="comp-off-note">
          {variant ? <>Not in this program. Switching it on brings back <strong>{variant.name}</strong>{Object.keys(pc.values || {}).length ? ' with its settings' : ''}.</> : 'Not in this program.'}
        </div>
      )}
      {chips.length || component.required_basis ? (
        <footer class="comp-foot">
          <div class="comp-flags">{chips}</div>
          {component.required_basis ? (
            <button type="button" class="link-btn" aria-expanded={why ? 'true' : 'false'} onClick={() => setWhy(!why)}>
              {required ? 'Why is it always on?' : 'Can it be switched off?'}
            </button>
          ) : null}
        </footer>
      ) : null}
    </article>
  )
}

function Rail({ ctx, program, stats, generalQuestions, onGeneral, details }) {
  const [showForms, setShowForms] = useState(false)
  const produce = [
    { icon: 'file-text', label: 'Design doc', sub: 'Every setting, with the changes marked' },
    { icon: 'package', label: 'Deliver app', sub: plural(stats.forms.length, 'form') + ' for ' + plural(stats.roles.length, 'role') },
    { icon: 'graduation-cap', label: 'Learn app', sub: plural(stats.lessons.length, 'lesson') },
  ]
  const cells = [
    ['Components', stats.componentsOn + '/' + stats.componentsTotal, 'layers'],
    ['Forms', stats.forms.length, 'clipboard-list'],
    ['Learn lessons', stats.lessons.length, 'book-open'],
    ['Roles', stats.roles.length, 'users'],
  ].concat(details ? [['Payment units', stats.payments, 'wallet'], ['On default', stats.unsetChoices, 'circle-dot']] : [])
  const roleNames = stats.roles.map((r) => r.charAt(0).toUpperCase() + r.slice(1))
  return (
    <aside class="rail" aria-label="Your Program">
      <div class="rail-card">
        <div class="rail-scroll">
          <div class="rail-head">
            <div class="rail-eyebrow">Your Program</div>
            <div class="rail-title">{program.name} <span class="version">{program.version}</span></div>
          </div>
          <dl class="rail-stats">
            {cells.map(([label, n, icon]) => (
              <div class="rail-stat" title={label === 'Roles' ? roleNames.join(', ') : undefined}>
                <dt><Icon name={icon} size={13} />{label}</dt><dd>{n}</dd>
              </div>
            ))}
          </dl>
          <p class="rail-calm"><Icon name="circle-check" size={15} /><span>{DEFAULTS_LINE}</span></p>
          {details && roleNames.length ? <p class="rail-roles"><span class="rail-roles-k">Roles</span>{roleNames.join(', ')}</p> : null}
          {details ? (
            <div class="rail-section">
              <div class="rail-section-title">The build will produce</div>
              <ul class="produce">
                {produce.map((p) => <li><span class="produce-icon"><Icon name={p.icon} size={15} /></span><span class="produce-text"><span class="produce-label">{p.label}</span><span class="produce-sub">{p.sub}</span></span></li>)}
              </ul>
              <button type="button" class="link-btn" aria-expanded={showForms ? 'true' : 'false'} onClick={() => setShowForms(!showForms)}>{showForms ? 'Hide the forms' : 'Show the ' + plural(stats.forms.length, 'form')}</button>
              {showForms ? <ul class="rail-forms">{stats.forms.map((f) => <li>{f}</li>)}</ul> : null}
            </div>
          ) : null}
          {details && generalQuestions.length ? (
            <button type="button" class="flag flag-q rail-flag" onClick={onGeneral}><Icon name="circle-help" size={12} />{plural(generalQuestions.length, 'open question')} about the whole program</button>
          ) : null}
        </div>
        <div class="rail-actions">
          <Button variant="primary" size="lg" icon="file-text" class="w-full" onClick={() => ctx.setParams({ program: program.key, view: 'preview', doc: 'summary', build: '1' })}>Review and Build</Button>
          <p class="rail-hint">Opens the generated documents (also under Documents, top right). {DOCS_LINE}</p>
        </div>
      </div>
    </aside>
  )
}

function PhaseNav({ lib, program, details }) {
  const [active, setActive] = useState(lib.phases[0] && lib.phases[0].key)
  useEffect(() => {
    const els = lib.phases.map((p) => document.getElementById('phase-' + p.key)).filter(Boolean)
    if (!('IntersectionObserver' in window) || !els.length) return undefined
    const io = new IntersectionObserver((entries) => {
      const vis = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)
      if (vis[0]) setActive(vis[0].target.id.replace('phase-', ''))
    }, { rootMargin: '-80px 0px -60% 0px' })
    els.forEach((e) => io.observe(e))
    return () => io.disconnect()
  }, [lib])
  const jump = (id) => { const el = document.getElementById(id); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' }) }
  return (
    <nav class="phase-nav" aria-label="Phases">
      <div class="phase-nav-title">Phases</div>
      <ol>
        {lib.phases.map((ph, i) => {
          const comps = ph.components.map((k) => lib.byKey.components[k])
          const on = comps.filter((c) => program.components[c.key] && program.components[c.key].enabled && program.components[c.key].variant).length
          return (
            <li class={active === ph.key ? 'on' : ''}>
              <a href={'#phase-' + ph.key} onClick={(e) => { e.preventDefault(); jump('phase-' + ph.key) }}>
                <span class={'phase-num ' + PHASE_TONE[ph.key]}>{i + 1}</span>
                <span class="phase-nav-name">{ph.name}</span>
                <span class="phase-nav-count">{on}/{comps.length}</span>
              </a>
              {details && active === ph.key ? (
                <ul class="phase-nav-comps">
                  {comps.map((c) => {
                    const pc = program.components[c.key]
                    const isOn = pc && pc.enabled && pc.variant
                    return <li><a href={'#comp-' + c.key} class={isOn ? '' : 'off'} onClick={(e) => { e.preventDefault(); jump('comp-' + c.key) }}><span class={'dot' + (isOn ? ' on' : '')} />{c.name}</a></li>
                  })}
                </ul>
              ) : null}
            </li>
          )
        })}
      </ol>
    </nav>
  )
}

export function pickProgram(ctx) {
  const { lib, params } = ctx
  if (params.program && lib.byKey.programs[params.program]) return lib.byKey.programs[params.program]
  return lib.programs.find((p) => p.status !== 'published') || lib.programs[0]
}

export function BuilderScreen({ ctx }) {
  const { lib, records } = ctx
  const program = pickProgram(ctx)
  const pkey = program ? program.key : ''
  const [details, setDetails] = useState(null)
  const [full, setFull] = useState(() => detailsOn(ctx))
  const toggleFull = (v) => { rememberDetails(v); setFull(v) }
  const stats = useMemo(() => (pkey ? programStats(ctx.G, lib, records, pkey) : null), [lib, records, pkey])
  const changes = useMemo(() => changesByComponent(lib, records, pkey), [lib, records, pkey])
  const questions = useMemo(() => questionsByComponent(lib, pkey), [lib, pkey])
  const recon = useMemo(() => reconstructedByComponent(lib, pkey), [lib, pkey])
  if (!program) return <main class="page"><Empty icon="layers" title="No programs yet">Create one from the Programs page.</Empty></main>
  const base = program.based_on ? lib.byKey.programs[program.based_on] : null
  const baseVersion = base ? base.version : ''
  const open = details ? (details.component ? {
    component: lib.byKey.components[details.component],
    questions: questions.byComponent[details.component] || [], toConfirm: recon[details.component] || [], changes: changes.byComponent[details.component] || [],
  } : { component: null, questions: questions.general, toConfirm: [], changes: [] }) : null
  return (
    <div class="builder">
      <ProgramHeader ctx={ctx} program={program} view="build" details={full} onDetails={toggleFull} />
      <LinkedNote ctx={ctx} program={program} />
      {!ctx.isEditor ? (
        <div class="page-band"><div class="band-note"><Icon name="eye" size={14} />You are exploring: switch components and try settings; only editors save them.</div></div>
      ) : null}
      <div class={'builder-grid' + (full ? '' : ' builder-simple')}>
        <PhaseNav lib={lib} program={program} details={full} />
        <div class="builder-main">
          <ProgramSettings ctx={ctx} program={program} details={full} />
          {lib.phases.map((ph, i) => (
            <section class="phase" id={'phase-' + ph.key} aria-labelledby={'phase-title-' + ph.key}>
              <header class="phase-head">
                <span class={'phase-num phase-num-lg ' + PHASE_TONE[ph.key]}>{i + 1}</span>
                <div title={full ? undefined : ph.description}>
                  <h2 class="phase-title" id={'phase-title-' + ph.key}>{ph.name}</h2>
                  {full ? <p class="phase-desc">{ph.description}</p> : null}
                </div>
              </header>
              <div class="comp-list">
                {ph.components.map((k) => {
                  const c = lib.byKey.components[k]
                  return <ComponentCard key={k} ctx={ctx} program={program} component={c} baseVersion={baseVersion}
                    changes={changes.byComponent[k] || []} questions={questions.byComponent[k] || []} reconstructed={recon[k] || []}
                    onDetails={(section) => setDetails({ component: k, section })} details={full} />
                })}
              </div>
            </section>
          ))}
          <SpecificsCard ctx={ctx} program={program} details={full} />
        </div>
        <Rail ctx={ctx} program={program} stats={stats} details={full} generalQuestions={questions.general} onGeneral={() => setDetails({ component: null, section: 'questions' })} />
      </div>
      {open ? <ComponentDetailsDrawer ctx={ctx} program={program} component={open.component} questions={open.questions} toConfirm={open.toConfirm}
        changes={open.changes} baseVersion={baseVersion} section={details.section} onClose={() => setDetails(null)} /> : null}
    </div>
  )
}

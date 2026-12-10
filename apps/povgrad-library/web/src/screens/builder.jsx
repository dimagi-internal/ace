// Program Builder: phases as sections, each component a card (switch, variant, typed choices),
// what changed since the baseline and what is still to decide inline, and the "Your Program" rail.
import { h, Fragment } from 'preact'
import { useMemo, useState, useEffect } from 'preact/hooks'
import { Button, Badge, Icon, Switch, OptionCards, Segmented, Chips, Select, TextInput, Callout, Empty, formatDate } from '../ui.jsx'
import { Markdown } from '../markdown.jsx'
import {
  programStats, changesByComponent, questionsByComponent, reconstructedByComponent, toggleComponent, selectVariant,
  setChoiceValue, choiceText, isPlaceholder,
} from '../logic.js'

export const PHASE_TONE = { find: 'p-find', support: 'p-support', track: 'p-track', oversee: 'p-oversee' }
const CURRENCIES = ['NGN', 'USD', 'UGX', 'KES', 'ETB', 'GHS', 'TZS', 'RWF']

export function ProgramHeader({ ctx, program, view }) {
  const base = program.based_on ? ctx.lib.byKey.programs[program.based_on] : null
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
            {base ? <span class="muted-sm">Based on {base.name} {base.version}</span> : null}
          </div>
        </div>
        <div class="program-header-right">
          {saved}
          <Segmented label="View" value={view} onChange={(v) => ctx.setParams(Object.assign({}, ctx.params, { view: v === 'build' ? '' : v, doc: v === 'preview' ? ctx.params.doc || 'summary' : '' }))}
            options={[{ value: 'build', label: 'Build', icon: 'sliders-horizontal' }, { value: 'preview', label: 'Preview', icon: 'file-text' }]} />
        </div>
      </div>
    </div>
  )
}

function ChoiceControl({ ctx, choice, entry, onValue, disabled }) {
  const v = entry ? entry.value : null
  const id = 'c-' + choice.key.replace(/[^a-zA-Z0-9]/g, '-')
  const opts = (choice.options || []).map((o) => ({ value: o.value, label: o.label }))
  switch (choice.kind) {
    case 'yes_no':
      return <Segmented label={choice.label} value={v === true ? true : v === false ? false : null} disabled={disabled} size="sm"
        options={opts.length ? opts : [{ value: true, label: 'Yes' }, { value: false, label: 'No' }]} onChange={onValue} />
    case 'single_select':
      if (opts.length <= 3 && opts.every((o) => String(o.label).length <= 18)) {
        return <Segmented label={choice.label} value={v} options={opts} onChange={onValue} disabled={disabled} size="sm" />
      }
      return <Select id={id} value={v} options={opts} onChange={(x) => onValue(x === '' ? null : x)} disabled={disabled} ariaLabel={choice.label} />
    case 'multi_select':
      return <Chips label={choice.label} options={opts} values={Array.isArray(v) ? v : []} onChange={onValue} disabled={disabled} />
    case 'number': {
      const num = (x) => (x === '' || x == null ? null : Number(x))
      if (choice.range) {
        const r = v && typeof v === 'object' ? v : {}
        return (
          <div class="range-inputs">
            <TextInput type="number" ariaLabel={choice.label + ' from'} value={r.min} min={choice.min} max={choice.max} placeholder="From" disabled={disabled}
              suffix={choice.unit} onCommit={(x) => onValue(num(x) == null && r.max == null ? null : { min: num(x), max: r.max == null ? null : r.max })} />
            <span class="range-sep">to</span>
            <TextInput type="number" ariaLabel={choice.label + ' to'} value={r.max} min={choice.min} max={choice.max} placeholder="To" disabled={disabled}
              suffix={choice.unit} onCommit={(x) => onValue(num(x) == null && r.min == null ? null : { min: r.min == null ? null : r.min, max: num(x) })} />
          </div>
        )
      }
      return <TextInput id={id} type="number" value={typeof v === 'number' ? v : ''} min={choice.min} max={choice.max} suffix={choice.unit} placeholder="Not set"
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
          <TextInput id={id} type="number" value={m.amount} placeholder="Amount" disabled={disabled} ariaLabel={choice.label + ' amount'}
            onCommit={(x) => onValue(x === '' ? null : { amount: Number(x), currency: cur })} />
        </div>
      )
    }
    default:
      return <TextInput id={id} value={typeof v === 'string' ? v : (entry && entry.text) || ''} multiline={String((entry && entry.text) || '').length > 60}
        placeholder="Not set" disabled={disabled} ariaLabel={choice.label} onCommit={(x) => onValue(x.trim() ? x : null)} />
  }
}

function ChoiceField({ ctx, choice, entry, onValue }) {
  const text = choiceText(ctx.G, choice, entry)
  const typedMissing = entry && (entry.value == null) && entry.text
  const placeholder = isPlaceholder(text)
  return (
    <div class={'choice' + (entry ? ' set' : '')}>
      <div class="choice-head">
        <label class="choice-label" for={'c-' + choice.key.replace(/[^a-zA-Z0-9]/g, '-')}>{choice.label}</label>
        {placeholder ? <Badge tone="warning" icon="triangle-alert">Placeholder</Badge> : null}
        {!entry ? <span class="choice-unset">Not set</span> : null}
        {choice.only_if_set ? <Badge tone="neutral" title="Printed in the design doc only when this program sets it">Optional</Badge> : null}
      </div>
      <ChoiceControl ctx={ctx} choice={choice} entry={entry} onValue={onValue} />
      {typedMissing ? <div class="choice-note"><Icon name="info" size={13} />The source words it as "{entry.text}". Pick a value to replace those words.</div> : null}
      {entry && text && choice.kind !== 'text' && !typedMissing && text !== ctx.G.pgFormatValue(choice, entry.value) ? <div class="choice-prints">Prints as: "{text}"</div> : null}
      {choice.kind === 'text' && choice.typing_note ? <div class="choice-help">{choice.typing_note}</div> : null}
      {(choice.kind === 'number' || choice.kind === 'money') && choice.allowed_values && !/^an? (range|number|amount)\.?$/i.test(choice.allowed_values.trim()) ? <div class="choice-help">Allowed: {choice.allowed_values}</div> : null}
    </div>
  )
}

function ChangeList({ changes, baseVersion }) {
  return (
    <ul class="change-list">
      {changes.map((c) => (
        <li class="change" key={c.delta_id}>
          <div class="change-head">
            <span class={'md-change md-change-' + (c.change === 'add' ? 'added' : c.change === 'remove' ? 'removed' : 'changed')}>
              {c.change === 'add' ? 'Added' : c.change === 'remove' ? 'Removed' : 'Changed'} since {baseVersion}
            </span>
            <code class="change-id">{c.delta_id}</code>
            {c.result === 'reconstructed' ? <Badge tone="warning">Reconstructed, confirm with Sophie</Badge> : null}
            {c.result === 'skipped' ? <Badge tone="error">Not applied</Badge> : null}
          </div>
          <div class="change-target">{c.target}</div>
          {c.after ? <p class="change-after">{c.after}</p> : null}
          {c.result === 'skipped' && c.reason ? <p class="change-reason">Why not: {c.reason}</p> : null}
          <div class="change-source"><Icon name="history" size={12} />{c.source}</div>
        </li>
      ))}
    </ul>
  )
}

function Undecided({ questions, reconstructed }) {
  const [openQ, setOpenQ] = useState(null)
  if (!questions.length && !reconstructed.length) return null
  return (
    <div class="undecided">
      <div class="undecided-title"><Icon name="circle-help" size={16} />Still to decide</div>
      <ul class="undecided-list">
        {questions.map((q) => (
          <li key={q.key}>
            <button type="button" class="undecided-q" aria-expanded={openQ === q.key ? 'true' : 'false'} onClick={() => setOpenQ(openQ === q.key ? null : q.key)}>
              <code>{q.key}</code><span>{q.title}</span><Icon name={openQ === q.key ? 'chevron-down' : 'chevron-right'} size={14} />
            </button>
            {openQ === q.key ? <div class="undecided-body"><Markdown text={q.body} /></div> : null}
          </li>
        ))}
        {reconstructed.map((b) => (
          <li key={b.key} class="undecided-rec"><Badge tone="warning" icon="triangle-alert">Reconstructed</Badge><span>{b.title}: confirm the wording with Sophie</span></li>
        ))}
      </ul>
    </div>
  )
}

function ComponentCard({ ctx, program, component, changes, questions, reconstructed, baseVersion }) {
  const { lib, G } = ctx
  const pc = program.components[component.key] || { program: program.key, component: component.key, enabled: false, variant: component.variants[0] || '', values: {} }
  const on = !!(pc.enabled && pc.variant)
  const variant = lib.byKey.variants[pc.variant]
  const [why, setWhy] = useState(false)
  const [showChoices, setShowChoices] = useState(false)
  const [showChanges, setShowChanges] = useState(false)
  const choices = variant ? variant.choices.map((k) => lib.byKey.choices[k]) : []
  const setCount = choices.filter((c) => pc.values[c.key]).length
  const required = !!component.required
  const update = (next) => ctx.updateProgramComponent(Object.assign({}, next, { program: program.key, component: component.key }))

  const summaryChips = choices.filter((c) => pc.values[c.key]).slice(0, 6).map((c) => (
    <span class="kv" key={c.key}><span class="kv-k">{c.label}</span><span class="kv-v">{choiceText(G, c, pc.values[c.key])}</span></span>
  ))

  return (
    <article class={'comp-card' + (on ? ' on' : ' off')} id={'comp-' + component.key}>
      <header class="comp-head">
        <span class={'comp-icon ' + PHASE_TONE[component.phase]}><Icon name={component.icon} size={20} /></span>
        <div class="comp-titles">
          <div class="comp-name-row">
            <h3 class="comp-name">{component.name}</h3>
            <span class="comp-code">{component.code}</span>
            {required ? <Badge tone="neutral" icon="lock">Always on</Badge> : null}
          </div>
          <p class="comp-purpose">{component.purpose}</p>
          {changes.length || reconstructed.length || questions.length ? (
            <div class="comp-flags">
              {changes.length ? <Badge tone="info" icon="git-compare">{changes.length} change{changes.length === 1 ? '' : 's'} since {baseVersion}</Badge> : null}
              {reconstructed.length ? <Badge tone="warning" icon="triangle-alert">Reconstructed, confirm with Sophie</Badge> : null}
              {questions.length ? <Badge tone="marigold" icon="circle-help">{questions.length} still to decide</Badge> : null}
            </div>
          ) : null}
          {component.required_basis ? (
            <button type="button" class="link-btn" aria-expanded={why ? 'true' : 'false'} onClick={() => setWhy(!why)}>
              {required ? 'Why is it always on?' : component.required_confirmed ? 'Can it be switched off?' : 'Can it be switched off? (to confirm)'}
            </button>
          ) : null}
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
              <div class="comp-section-label">Variant</div>
              <OptionCards label={component.name + ' variant'} value={pc.variant} columns={component.variants.length > 2 ? 2 : component.variants.length}
                onChange={(k) => update(selectVariant(pc, k))}
                options={component.variants.map((k) => {
                  const v = lib.byKey.variants[k]
                  const adds = v.adds || {}
                  const bits = []
                  if ((adds.forms || []).length) bits.push(adds.forms.length + ' form' + (adds.forms.length === 1 ? '' : 's'))
                  if ((adds.lessons || []).length) bits.push(adds.lessons.length + ' lesson' + (adds.lessons.length === 1 ? '' : 's'))
                  if ((adds.roles || []).length) bits.push(adds.roles.join(', '))
                  return {
                    value: k, label: v.name, description: v.when_to_choose, meta: bits.join(' · '),
                    badge: /named only/.test(v.status) ? <Badge tone="neutral" title="No PDD specifies it yet">Named only</Badge> : null,
                  }
                })} />
            </div>
          ) : variant ? (
            <div class="comp-variant-single">
              <span class="comp-section-label">Variant</span>
              <span class="comp-variant-name">{variant.name}</span>
              <span class="muted-sm">{variant.when_to_choose}</span>
            </div>
          ) : null}

          {choices.length ? (
            <div class="comp-section">
              <div class="comp-section-row">
                <div class="comp-section-label">Choices <span class="muted-sm">{setCount} of {choices.length} set</span></div>
                <Button variant="ghost" size="sm" iconRight={showChoices ? 'chevron-down' : 'chevron-right'} aria-expanded={showChoices ? 'true' : 'false'}
                  onClick={() => setShowChoices(!showChoices)}>{showChoices ? 'Hide Choices' : 'Edit Choices'}</Button>
              </div>
              {showChoices ? (
                <div class="choice-grid">
                  {choices.map((c) => <ChoiceField key={c.key} ctx={ctx} choice={c} entry={pc.values[c.key]}
                    onValue={(val) => update(Object.assign({}, pc, { values: setChoiceValue(G, pc.values, c, val) }))} />)}
                </div>
              ) : (
                <div class="kv-row">{summaryChips.length ? summaryChips : <span class="muted-sm">None set yet.</span>}
                  {setCount > 6 ? <span class="muted-sm">and {setCount - 6} more</span> : null}</div>
              )}
            </div>
          ) : null}

          {changes.length ? (
            <div class="comp-section">
              <button type="button" class="disclosure" aria-expanded={showChanges ? 'true' : 'false'} onClick={() => setShowChanges(!showChanges)}>
                <Icon name={showChanges ? 'chevron-down' : 'chevron-right'} size={14} />
                What changed since {baseVersion} <span class="muted-sm">({changes.length})</span>
              </button>
              {showChanges ? <ChangeList changes={changes} baseVersion={baseVersion} /> : null}
            </div>
          ) : null}
          <Undecided questions={questions} reconstructed={reconstructed} />
        </div>
      ) : (
        <div class="comp-off-note">
          {variant ? <>Not in this program. Switching it on brings back <strong>{variant.name}</strong>{Object.keys(pc.values || {}).length ? ' with its choices' : ''}.</> : 'Not in this program.'}
        </div>
      )}
    </article>
  )
}

function Rail({ ctx, program, stats, generalChanges, baseVersion }) {
  const [showForms, setShowForms] = useState(false)
  const produce = [
    { icon: 'file-text', label: 'Design doc (PDD)', sub: 'Every choice, with the changes marked' },
    { icon: 'package', label: 'Deliver app', sub: stats.forms.length + ' forms for ' + stats.roles.length + ' roles' },
    { icon: 'graduation-cap', label: 'Learn app', sub: stats.lessons.length + ' lessons' },
    { icon: 'file-json', label: 'program.json', sub: 'The configuration, for ACE' },
  ]
  const cells = [
    ['Components', stats.componentsOn + '/' + stats.componentsTotal, 'layers'],
    ['Roles', stats.roles.length, 'users'],
    ['Forms', stats.forms.length, 'clipboard-list'],
    ['Payment units', stats.payments, 'wallet'],
    ['Learn lessons', stats.lessons.length, 'book-open'],
    ['Still to decide', stats.undecided.length, 'circle-help'],
  ]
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
              <div class={'rail-stat' + (label === 'Still to decide' && n ? ' warn' : '')}>
                <dt><Icon name={icon} size={13} />{label}</dt><dd>{n}</dd>
              </div>
            ))}
          </dl>
          {roleNames.length ? <p class="rail-roles"><span class="rail-roles-k">Roles</span>{roleNames.join(', ')}</p> : null}
          <div class="rail-section">
            <div class="rail-section-title">The build will produce</div>
            <ul class="produce">
              {produce.map((p) => <li><span class="produce-icon"><Icon name={p.icon} size={15} /></span><span class="produce-text"><span class="produce-label">{p.label}</span><span class="produce-sub">{p.sub}</span></span></li>)}
            </ul>
            <button type="button" class="link-btn" aria-expanded={showForms ? 'true' : 'false'} onClick={() => setShowForms(!showForms)}>{showForms ? 'Hide the forms' : 'Show the ' + stats.forms.length + ' forms'}</button>
            {showForms ? <ul class="rail-forms">{stats.forms.map((f) => <li>{f}</li>)}</ul> : null}
          </div>
          {stats.unsetChoices || generalChanges.length ? (
            <div class="rail-notes">
              {stats.unsetChoices ? <div class="rail-note"><Icon name="info" size={14} />{stats.unsetChoices} choices are not set; the design doc marks each for ACE to flag.</div> : null}
              {generalChanges.length ? <div class="rail-note"><Icon name="git-compare" size={14} />{generalChanges.length} library-wide changes since {baseVersion} (Standards, shared sections, wording) are marked in the documents.</div> : null}
            </div>
          ) : null}
        </div>
        <div class="rail-actions">
          <Button variant="primary" size="lg" icon="hammer" class="w-full" onClick={() => ctx.setParams({ program: program.key, view: 'preview', doc: 'summary', build: '1' })}>Build Program</Button>
          <Button size="lg" icon="file-text" class="w-full" onClick={() => ctx.setParams({ program: program.key, view: 'preview', doc: 'pdd' })}>Preview Design Doc</Button>
        </div>
      </div>
    </aside>
  )
}

function PhaseNav({ lib, program }) {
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
              {active === ph.key ? (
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
  const stats = useMemo(() => (pkey ? programStats(ctx.G, lib, records, pkey) : null), [lib, records, pkey])
  const changes = useMemo(() => changesByComponent(lib, records, pkey), [lib, records, pkey])
  const questions = useMemo(() => questionsByComponent(lib, pkey), [lib, pkey])
  const recon = useMemo(() => reconstructedByComponent(lib, pkey), [lib, pkey])
  if (!program) return <main class="page"><Empty icon="layers" title="No programs yet">Create one from the Programs page.</Empty></main>
  const base = program.based_on ? lib.byKey.programs[program.based_on] : null
  const baseVersion = base ? base.version : ''
  return (
    <div class="builder">
      <ProgramHeader ctx={ctx} program={program} view="build" />
      {!ctx.isEditor ? (
        <div class="page-band"><Callout tone="info" title="You are exploring">You can switch components and try choices; the documents follow. Only editors save changes to the program.</Callout></div>
      ) : null}
      <div class="builder-grid">
        <PhaseNav lib={lib} program={program} />
        <div class="builder-main">
          {lib.phases.map((ph, i) => (
            <section class="phase" id={'phase-' + ph.key} aria-labelledby={'phase-title-' + ph.key}>
              <header class="phase-head">
                <span class={'phase-num phase-num-lg ' + PHASE_TONE[ph.key]}>{i + 1}</span>
                <div>
                  <h2 class="phase-title" id={'phase-title-' + ph.key}>{ph.name}</h2>
                  <p class="phase-desc">{ph.description}</p>
                </div>
              </header>
              <div class="comp-list">
                {ph.components.map((k) => {
                  const c = lib.byKey.components[k]
                  return <ComponentCard key={k} ctx={ctx} program={program} component={c} baseVersion={baseVersion}
                    changes={changes.byComponent[k] || []} questions={questions.byComponent[k] || []} reconstructed={recon[k] || []} />
                })}
              </div>
            </section>
          ))}
          {questions.general.length ? (
            <section class="phase">
              <header class="phase-head"><span class="phase-num phase-num-lg p-general"><Icon name="circle-help" size={16} /></span>
                <div><h2 class="phase-title">Across the program</h2><p class="phase-desc">Open questions that concern the whole program rather than one component.</p></div></header>
              <div class="comp-card on"><div class="comp-body"><Undecided questions={questions.general} reconstructed={[]} /></div></div>
            </section>
          ) : null}
        </div>
        <Rail ctx={ctx} program={program} stats={stats} generalChanges={changes.general} baseVersion={baseVersion} />
      </div>
    </div>
  )
}

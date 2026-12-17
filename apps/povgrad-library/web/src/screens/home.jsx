// Home: the library at a glance and its programs; "New Program" starts one from a program or from scratch.
import { h, Fragment } from 'preact'
import { useMemo, useState } from 'preact/hooks'
import { Button, Badge, Icon, Modal, OptionCards, TextInput, Callout, PageMeta, formatDate, toast } from '../ui.jsx'
import { enabledComponents, lastChanged, planNewProgram, runPlan, questionsByComponent, uniqueProgramKey, errorSentence, programOrigin } from '../logic.js'

function familyOf(p, byKey) {
  let k = p.key
  let guard = 0
  while (byKey[k] && byKey[k].based_on && guard++ < 10) k = byKey[k].based_on
  return k
}

function openQuestionCount(lib, key) {
  const q = questionsByComponent(lib, key)
  const set = new Set(q.general.map((x) => x.key))
  Object.values(q.byComponent).forEach((list) => list.forEach((x) => set.add(x.key)))
  return set.size
}

function ComponentMeter({ lib, program }) {
  return (
    <div class="meter" aria-hidden="true">
      {lib.phases.flatMap((ph, i) => ph.components.map((k, j) => {
        const c = lib.byKey.components[k]
        const pc = program.components[k]
        const on = pc && pc.enabled && pc.variant
        return <span class={'meter-seg' + (on ? ' on' : '') + (i && !j ? ' gap' : '')} title={c.name + (on ? ': on' : ': off')} />
      }))}
    </div>
  )
}

function ProgramCard({ ctx, program, latest }) {
  const { lib, records } = ctx
  const on = enabledComponents(lib, program.key).length
  const changes = (records.program_changes || []).filter((c) => c.program === program.key).length
  const origin = programOrigin(program, lib.byKey.programs)
  // Changes are counted against the baseline a revision names; a copy or a new program has none of its own yet.
  const base = origin.kind === 'revision' ? origin.from : null
  const questions = openQuestionCount(lib, program.key)
  const changed = lastChanged(records, program.key)
  const isDraft = program.status !== 'published'
  const isLinked = ctx.framed && ctx.linked === program.key
  return (
    <article class={'program-card' + (latest ? ' latest' : '') + (isLinked ? ' linked' : '')}>
      <header class="program-card-head">
        <div>
          <div class="program-card-titles">
            <h3 class="program-card-name">{program.name}</h3>
            <span class="version">{program.version}</span>
          </div>
          <div class="program-card-sub">
            {isLinked ? <Badge tone="success" icon="circle-check">This opportunity's program</Badge> : null}
            {latest ? <Badge tone="brand" icon="sparkle">Latest</Badge> : null}
            <Badge tone={isDraft ? 'info' : 'success'}>{isDraft ? 'Draft' : 'Published'}</Badge>
            <span class="muted-sm">{origin.label}</span>
          </div>
        </div>
      </header>
      <div class="program-card-meter">
        <div class="meter-label"><strong>{on}</strong> of {lib.components.length} components on</div>
        <ComponentMeter lib={lib} program={program} />
      </div>
      <dl class="program-card-stats">
        <div><dt>Still to decide</dt><dd class={questions ? 'warn' : ''}>{questions} open question{questions === 1 ? '' : 's'}</dd></div>
        <div><dt>{base ? 'Changes since ' + base.version : 'Changes'}</dt><dd>{base ? changes : origin.kind === 'baseline' ? 'None, baseline' : 'None yet'}</dd></div>
        <div><dt>Last changed</dt><dd>{changed ? formatDate(changed) : program.generated || 'Not recorded'}</dd></div>
      </dl>
      <footer class="program-card-foot">
        {ctx.framed && !isLinked && ctx.isEditor ? (
          <Button variant="primary" icon="link" onClick={() => ctx.useProgram(program)}>Use This Program</Button>
        ) : null}
        <Button variant={ctx.framed ? (isLinked ? 'primary' : 'secondary') : latest ? 'primary' : 'secondary'} icon="sliders-horizontal" onClick={() => ctx.go('program', { program: program.key })}>Open Builder</Button>
        <Button variant="ghost" icon="file-text" onClick={() => ctx.go('program', { program: program.key, view: 'preview', doc: 'pdd' })}>Preview Docs</Button>
      </footer>
    </article>
  )
}

function NewProgramModal({ ctx, open, onClose, fromKey: initialFrom }) {
  const { lib, records } = ctx
  const latestFirst = lib.programs.slice().sort((a, b) => (b.status !== 'published') - (a.status !== 'published') || a.name.localeCompare(b.name))
  const [name, setName] = useState('')
  const [version, setVersion] = useState('v0.1')
  const [from, setFrom] = useState(initialFrom || (latestFirst[0] && latestFirst[0].key) || '')
  const [busy, setBusy] = useState(null)
  const [error, setError] = useState(null)
  const [made, setMade] = useState(null)
  const key = name.trim() ? uniqueProgramKey(records, name) : ''
  const options = latestFirst.map((p) => ({
    value: p.key, label: p.name + ' ' + p.version,
    description: (enabledComponents(lib, p.key).length) + ' components on. ' + (p.status === 'published' ? 'Published baseline.' : 'Latest draft.'),
  })).concat([{ value: '', label: 'From scratch', description: 'Only the always-on components switched on; you choose the rest. Lessons, scripts, criteria and wording follow from your choices.' }])

  async function create() {
    setError(null)
    if (!name.trim()) { setError('Give the program a name.'); return }
    let plan
    try { plan = planNewProgram(ctx.G, records, lib, { name, version, fromKey: from || null }) } catch (e) { setError(errorSentence(e)); return }
    setBusy({ done: 0, total: plan.steps.length })
    try {
      await runPlan(plan.steps, (s) => ctx.act(s.action, { input: s.input }),
        { onProgress: (done, total) => setBusy({ done, total }) })
      if (ctx.framed) {
        // Framed by an opportunity: offer to make it the opp's program (a host event needs a fresh click).
        setBusy(null)
        setMade({ key: plan.key, name: name.trim(), version })
        return
      }
      toast(name.trim() + ' is ready.', 'success')
      ctx.go('program', { program: plan.key })
    } catch (e) {
      setBusy(null)
      setError(errorSentence(e, 'create the program') + ' Records made so far stay; ask an editor to remove them, or try again with another name.')
    }
  }

  if (made) {
    return (
      <Modal open={open} onClose={() => ctx.go('program', { program: made.key })} title="Program Created" width="560px"
        footer={
          <>
            <Button variant="ghost" onClick={() => ctx.go('program', { program: made.key })}>Just Open It</Button>
            <Button variant="primary" icon="link" onClick={() => ctx.useProgram({ key: made.key, name: made.name, version: made.version })}>Use It for This Opportunity</Button>
          </>
        }>
        <Callout tone="success" title={made.name + ' ' + made.version + ' is ready'}>
          Use it for this opportunity, then choose its components and settings. When it is ready, Review and Build starts the build from it.
        </Callout>
      </Modal>
    )
  }

  return (
    <Modal open={open} onClose={busy ? () => {} : onClose} title="New Program" width="640px"
      footer={
        <>
          <span class="muted-sm">{from ? 'Copies every component, setting and wording of the program you start from.' : 'Starts with only the always-on components switched on.'}</span>
          <div class="row-gap">
            <Button variant="ghost" onClick={onClose} disabled={!!busy}>Cancel</Button>
            <Button variant="primary" icon="plus" busy={!!busy} onClick={create} disabled={!ctx.isEditor}>{busy ? `Creating ${busy.done} of ${busy.total}` : 'Create Program'}</Button>
          </div>
        </>
      }>
      {!ctx.isEditor ? <Callout tone="info" title="Only editors create programs">You can read every program and try choices in the builder. Ask a workspace editor for the editor role on this app to save one.</Callout> : null}
      <div class="form-grid">
        <label class="field">
          <span class="field-label">Program name</span>
          <TextInput value={name} onCommit={setName} onInput={(e) => setName(e.currentTarget.value)} placeholder="e.g. Northern Uganda pilot" data-autofocus />
        </label>
        <label class="field field-narrow">
          <span class="field-label">Version</span>
          <TextInput value={version} onCommit={setVersion} onInput={(e) => setVersion(e.currentTarget.value)} />
        </label>
      </div>
      <div class="field">
        <span class="field-label" id="start-from">Start from</span>
        <OptionCards label="Start from" options={options} value={from} onChange={setFrom} columns={2} />
      </div>
      {error ? <Callout tone="error">{error}</Callout> : null}
    </Modal>
  )
}

export function HomeScreen({ ctx }) {
  const { lib, records } = ctx
  const [newOpen, setNewOpen] = useState(false)
  const families = useMemo(() => {
    const byKey = lib.byKey.programs
    const groups = {}
    lib.programs.forEach((p) => { const f = familyOf(p, byKey); (groups[f] = groups[f] || []).push(p) })
    return Object.keys(groups).map((f) => {
      const list = groups[f].slice().sort((a, b) => String(b.version).localeCompare(String(a.version), undefined, { numeric: true }))
      return { key: f, name: (byKey[f] || list[0]).name, programs: list }
    }).sort((a, b) => a.name.localeCompare(b.name))
  }, [lib])
  const baseBlocks = lib.blocks.filter((b) => !b.revision_of && !b.program).length
  const openQs = lib.openQuestions.filter((q) => q.status !== 'settled').length
  const stats = [
    ['Components', lib.components.length, 'in ' + lib.phases.length + ' phases'],
    ['Ways to run them', lib.variants.length, 'across the components'],
    ['Settings', lib.choices.length, 'a program can set'],
    ['Building blocks', baseBlocks, 'forms, lessons, scripts'],
  ]
  const owner = ctx.libraryOwner
  const modules = owner ? owner + '\'s' : 'the library\'s'
  const pick = ctx.framed && ctx.isEditor
  return (
    <main class="page">
      <section class="hero">
        <div class="hero-text">
          <div class="eyebrow">{owner ? owner + ' graduation library' : 'Graduation program library'}</div>
          <h1 class="hero-title">{pick ? 'Choose this opportunity\'s program' : 'Design a graduation program from proven parts'}</h1>
          <p class="hero-lede">{pick
            ? 'Use one of the programs below, or make a new one from ' + modules + ' modules. Then switch its components on, pick how each one runs, and start the build: ACE builds the apps.'
            : 'Choose the components a program includes, how each one runs and its settings, from ' + modules + ' tested modules. The library writes the design documents ACE builds the apps from.'}</p>
          <PageMeta ctx={ctx} />
          <div class="hero-actions">
            <Button variant="primary" size="lg" icon="plus" onClick={() => setNewOpen(true)}>New Program</Button>
            <Button size="lg" icon="library" onClick={() => ctx.go('library', {})}>Browse Library</Button>
          </div>
        </div>
        {/* choosing for an opportunity, the programs come first: no library figures above them */}
        {pick ? null : (
          <dl class="hero-stats">
            {stats.map(([label, n, sub]) => (
              <div class="hero-stat"><dt>{label}</dt><dd>{n}</dd><span>{sub}</span></div>
            ))}
          </dl>
        )}
      </section>

      <section class="section">
        <div class="section-head">
          <div>
            <h2 class="section-title">Programs</h2>
            <p class="section-sub">{lib.programs.length} programs in {families.length} families. Each is a saved configuration of the library.</p>
          </div>
          {openQs ? <Button variant="ghost" icon="circle-help" onClick={() => ctx.go('library', { tab: 'questions' })}>{openQs} Open Questions</Button> : null}
        </div>
        {families.map((f) => (
          <div class="family" key={f.key}>
            <div class="family-head"><h3 class="family-name">{f.name}</h3><span class="muted-sm">{f.programs.length} version{f.programs.length === 1 ? '' : 's'}</span></div>
            <div class="program-grid">
              {f.programs.map((p, i) => <ProgramCard ctx={ctx} program={p} latest={i === 0 && f.programs.length > 1} key={p.key} />)}
            </div>
          </div>
        ))}
      </section>
      {newOpen ? <NewProgramModal ctx={ctx} open onClose={() => setNewOpen(false)} /> : null}
    </main>
  )
}

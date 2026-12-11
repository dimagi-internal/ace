// Library: the building blocks (searchable, filterable, with where-used and a detail drawer that
// editors can edit in place), the component catalogue, and the open questions.
import { h, Fragment } from 'preact'
import { useMemo, useState } from 'preact/hooks'
import { Button, Badge, Icon, Tabs, Drawer, Callout, Empty, PageMeta, toast } from '../ui.jsx'
import { Markdown } from '../markdown.jsx'
import { PHASE_TONE } from './builder.jsx'
import { errorSentence } from '../logic.js'

export const TYPE_META = {
  form: { label: 'Forms', one: 'Form', icon: 'clipboard-list' },
  lesson: { label: 'Lessons', one: 'Lesson', icon: 'graduation-cap' },
  script: { label: 'Scripts', one: 'Script', icon: 'messages-square' },
  coaching_session: { label: 'Sessions', one: 'Coaching session', icon: 'calendar' },
  curriculum_intro: { label: 'Curriculum introductions', one: 'Curriculum introduction', icon: 'book-marked' },
  instrument: { label: 'Instruments', one: 'Instrument', icon: 'ruler' },
  standard: { label: 'Standards', one: 'Standard', icon: 'shield-check' },
  shared_section: { label: 'Shared sections', one: 'Shared section', icon: 'file-stack' },
}

export function statusTone(s) {
  if (/^reconstructed/.test(s || '')) return 'warning'
  if (s === 'revised') return 'info'
  return 'neutral'
}
const CONFIRM_TIP = 'Rebuilt from Sophie Feintuch\'s emails; confirm the wording with her.'
function statusLabel(s) {
  if (/^reconstructed/.test(s || '')) return 'To confirm'
  if (s === 'revised') return 'Revised'
  return 'Baseline'
}

function whereUsed(lib, block) {
  return (block.used_by || []).map((k) => {
    if (lib.byKey.components[k]) return { key: k, label: lib.byKey.components[k].name, component: k }
    const v = lib.byKey.variants[k]
    if (v) return { key: k, label: (lib.byKey.components[v.component] || {}).name + ': ' + v.name, component: v.component }
    return { key: k, label: k, component: k }
  })
}

/** The components a block is used by (one entry per component), for the list. */
function usedComponents(lib, block) {
  const seen = new Set()
  return whereUsed(lib, block).filter((u) => (seen.has(u.component) ? false : seen.add(u.component)))
    .map((u) => ({ key: u.component, label: (lib.byKey.components[u.component] || {}).name || u.label }))
}

const TYPE_ORDER = Object.keys(TYPE_META)

function BlockDrawer({ ctx, block, onClose }) {
  const { lib } = ctx
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(block.body || '')
  const [saving, setSaving] = useState(false)
  const meta = TYPE_META[block.type] || { one: block.type, icon: 'circle-dot' }
  const used = whereUsed(lib, block)
  const revisions = lib.blocks.filter((b) => b.revision_of === block.key)
  const parent = block.revision_of ? lib.byKey.blocks[block.revision_of] : null
  const programName = block.program && lib.byKey.programs[block.program] ? lib.byKey.programs[block.program].name + ' ' + lib.byKey.programs[block.program].version : block.program

  async function save() {
    if (block.id == null) { toast('This block has no record id, so it cannot be saved from here.'); return }
    setSaving(true)
    try {
      await ctx.act('update_blocks', { record: block.id, input: { body: draft } })
      ctx.setRecords((r) => Object.assign({}, r, { blocks: (r.blocks || []).map((b) => (b.key === block.key ? Object.assign({}, b, { body: draft, updated_at: new Date().toISOString() }) : b)) }))
      toast(block.title + ' saved.', 'success')
      setEditing(false)
    } catch (e) {
      toast(errorSentence(e, 'save ' + block.title))
    } finally { setSaving(false) }
  }

  return (
    <Drawer open onClose={onClose} width="min(720px, 92vw)" subtitle={<><Icon name={meta.icon} size={14} />{meta.one}</>} title={block.title}
      footer={ctx.isEditor ? (editing ? (
        <><span class="muted-sm">Markdown. <code>{'{{tokens}}'}</code> are filled in per program.</span>
          <div class="row-gap"><Button variant="ghost" onClick={() => { setDraft(block.body || ''); setEditing(false) }} disabled={saving}>Cancel</Button>
            <Button variant="primary" icon="check" busy={saving} onClick={save}>Save Changes</Button></div></>
      ) : (<><span class="muted-sm">Changes apply to every program that uses this block.</span><Button icon="pencil" onClick={() => setEditing(true)}>Edit Text</Button></>))
        : <span class="muted-sm"><Icon name="eye" size={13} /> Read only. Editors can change the text.</span>}>
      <div class="detail-meta">
        <div><span class="dm-k">Status</span><Badge tone={statusTone(block.status)} title={statusTone(block.status) === 'warning' ? CONFIRM_TIP : undefined}>{statusLabel(block.status)}</Badge></div>
        <div><span class="dm-k">Reference</span><code>{block.key}</code></div>
        {programName ? <div><span class="dm-k">Program</span><span>{programName}</span></div> : null}
        {parent ? <div><span class="dm-k">Revises</span><span>{parent.title}</span></div> : null}
      </div>
      {block.summary ? <p class="detail-summary">{block.summary}</p> : null}
      <div class="detail-section">
        <div class="detail-label">Used by</div>
        <div class="tag-row">{used.length ? used.map((u) => <span class="tag" key={u.key}>{u.label}</span>) : <span class="muted-sm">Every program</span>}</div>
      </div>
      {revisions.length ? (
        <div class="detail-section">
          <div class="detail-label">Revisions</div>
          <div class="tag-row">{revisions.map((r) => <span class="tag" key={r.key} title={'Reference ' + r.key}>{r.key.split('@')[1]} · {statusLabel(r.status)}</span>)}</div>
        </div>
      ) : null}
      {block.source ? <div class="detail-source"><Icon name="history" size={13} />{block.source}</div> : null}
      <div class="detail-section">
        <div class="detail-label">Text</div>
        {editing ? (
          <textarea class="block-editor" value={draft} onInput={(e) => setDraft(e.currentTarget.value)} aria-label={'Text of ' + block.title} data-autofocus spellcheck />
        ) : (
          <div class="detail-body"><Markdown text={block.body} /></div>
        )}
      </div>
    </Drawer>
  )
}

function BlocksTab({ ctx }) {
  const { lib, params } = ctx
  const [q, setQ] = useState('')
  const [type, setType] = useState(params.type || '')
  const [status, setStatus] = useState('')
  const [all, setAll] = useState(false)
  const [open, setOpen] = useState(null)
  const base = lib.blocks.filter((b) => all || (!b.program && !b.revision_of))
    .slice().sort((a, b) => (TYPE_ORDER.indexOf(a.type) - TYPE_ORDER.indexOf(b.type)) || ((a.order || 0) - (b.order || 0)) || a.key.localeCompare(b.key))
  const counts = {}
  base.forEach((b) => { counts[b.type] = (counts[b.type] || 0) + 1 })
  const needle = q.trim().toLowerCase()
  const list = base.filter((b) => (!type || b.type === type) && (!status || statusTone(b.status) === status)
    && (!needle || (b.title + ' ' + b.key + ' ' + (b.summary || '') + ' ' + whereUsed(lib, b).map((u) => u.label).join(' ')).toLowerCase().indexOf(needle) >= 0))
  const shown = list.slice(0, 200)
  const openBlock = open ? lib.byKey.blocks[open] : null
  return (
    <div>
      <div class="filters">
        <div class="search">
          <Icon name="search" size={16} />
          <input type="search" placeholder="Search titles, summaries and where used" value={q} onInput={(e) => setQ(e.currentTarget.value)} aria-label="Search building blocks" />
        </div>
        <div class="select select-sm">
          <select aria-label="Status" value={status} onChange={(e) => setStatus(e.currentTarget.value)}>
            <option value="">Any status</option><option value="neutral">Baseline</option><option value="info">Revised</option><option value="warning">To confirm</option>
          </select>
          <Icon name="chevron-down" size={14} class="select-caret" />
        </div>
        <label class="check">
          <input type="checkbox" checked={all} onChange={(e) => setAll(e.currentTarget.checked)} />
          <span>Include program-specific versions</span>
        </label>
      </div>
      <div class="type-chips" role="group" aria-label="Type">
        <button type="button" class={'chip' + (!type ? ' on' : '')} aria-pressed={!type ? 'true' : 'false'} onClick={() => setType('')}>All <span class="chip-count">{base.length}</span></button>
        {Object.keys(TYPE_META).filter((t) => counts[t]).map((t) => (
          <button type="button" class={'chip' + (type === t ? ' on' : '')} aria-pressed={type === t ? 'true' : 'false'} onClick={() => setType(type === t ? '' : t)}>
            <Icon name={TYPE_META[t].icon} size={13} />{TYPE_META[t].label}<span class="chip-count">{counts[t]}</span>
          </button>
        ))}
      </div>
      <div class="result-count">{list.length === base.length ? `${list.length} building blocks` : `Showing ${list.length} of ${base.length}`}</div>
      {shown.length ? (
        <ul class="block-list">
          {shown.map((b) => {
            const meta = TYPE_META[b.type] || { one: b.type, icon: 'circle-dot' }
            const used = usedComponents(lib, b)
            return (
              <li key={b.key}>
                <button type="button" class="block-row" onClick={() => setOpen(b.key)}>
                  <span class="block-icon"><Icon name={meta.icon} size={16} /></span>
                  <span class="block-main">
                    <span class="block-title-row"><span class="block-title">{b.title}</span></span>
                    {b.summary ? <span class="block-summary">{b.summary}</span> : null}
                  </span>
                  <span class="block-used">
                    {used.length ? used.slice(0, 2).map((u) => <span class="tag tag-sm">{u.label}</span>) : <span class="tag tag-sm tag-quiet">Every program</span>}
                    {used.length > 2 ? <span class="muted-sm">+{used.length - 2}</span> : null}
                  </span>
                  <span class="block-status">{b.status && b.status !== 'baseline' ? <Badge tone={statusTone(b.status)} title={statusTone(b.status) === 'warning' ? CONFIRM_TIP : undefined}>{statusLabel(b.status)}</Badge> : <span class="muted-sm">{meta.one}</span>}</span>
                  <Icon name="chevron-right" size={16} class="block-chev" />
                </button>
              </li>
            )
          })}
        </ul>
      ) : <Empty title="Nothing matches">Try another word, or clear the type and status filters.</Empty>}
      {openBlock ? <BlockDrawer ctx={ctx} block={openBlock} onClose={() => setOpen(null)} key={openBlock.key} /> : null}
    </div>
  )
}

function ComponentDrawer({ ctx, component, onClose }) {
  const { lib } = ctx
  return (
    <Drawer open onClose={onClose} width="min(760px, 92vw)" subtitle={<><Icon name={component.icon} size={14} />{(lib.byKey.phases[component.phase] || {}).name}</>} title={component.name}>
      <p class="detail-summary">{component.description}</p>
      <div class="detail-meta">
        <div><span class="dm-k">Switching off</span><span>{component.required ? 'Always on' : 'Optional'}{component.required_confirmed ? '' : ' (to confirm)'}</span></div>
        <div><span class="dm-k">Reference</span><code>{component.code} · {component.key}</code></div>
      </div>
      <p class="muted-sm">{component.required_basis}</p>
      {component.variants.map((k) => {
        const v = lib.byKey.variants[k]
        return (
          <section class="variant-detail" key={k}>
            <div class="variant-detail-head"><h3>{v.name}</h3>{/named only/.test(v.status) ? <Badge>Not yet specified</Badge> : null}<code class="ref" title="Reference">{v.key}</code></div>
            <p class="variant-when"><strong>When to choose:</strong> {v.when_to_choose}</p>
            {v.summary ? <p class="muted">{v.summary}</p> : null}
            <div class="adds">
              {['forms', 'roles', 'lessons', 'payments'].map((a) => (v.adds[a] || []).length ? (
                <div class="adds-row"><span class="dm-k">{a.charAt(0).toUpperCase() + a.slice(1)}</span><div class="tag-row">{v.adds[a].map((x) => <span class="tag tag-sm">{x}</span>)}</div></div>
              ) : null)}
            </div>
            {v.choices.length ? (
              <div class="md-table-wrap"><table class="md-table choice-table">
                <thead><tr><th>Setting</th><th>Kind</th><th>Allowed values</th></tr></thead>
                <tbody>{v.choices.map((ck) => { const c = lib.byKey.choices[ck]; return <tr><td>{c.label}</td><td><span class="kind">{c.kind.replace('_', ' ')}</span></td><td>{c.allowed_values || c.help}</td></tr> })}</tbody>
              </table></div>
            ) : null}
          </section>
        )
      })}
    </Drawer>
  )
}

function ComponentsTab({ ctx }) {
  const { lib } = ctx
  const [open, setOpen] = useState(null)
  return (
    <div class="catalogue">
      {lib.phases.map((ph, i) => (
        <section class="cat-phase" key={ph.key}>
          <div class="cat-phase-head"><span class={'phase-num ' + PHASE_TONE[ph.key]}>{i + 1}</span><h2>{ph.name}</h2><span class="muted-sm">{ph.components.length} components</span></div>
          <div class="cat-grid">
            {ph.components.map((k) => {
              const c = lib.byKey.components[k]
              const nChoices = c.variants.reduce((n, vk) => n + lib.byKey.variants[vk].choices.length, 0)
              return (
                <button type="button" class="cat-card" onClick={() => setOpen(k)}>
                  <span class={'comp-icon ' + PHASE_TONE[c.phase]}><Icon name={c.icon} size={18} /></span>
                  <span class="cat-main">
                    <span class="cat-name">{c.name}{c.required ? <Icon name="lock" size={12} class="cat-lock" label="Always on" /> : null}</span>
                    <span class="cat-purpose">{c.purpose}</span>
                    <span class="cat-meta">{c.variants.length === 1 ? 'One way to run it' : c.variants.length + ' ways to run it'} · {nChoices} settings</span>
                  </span>
                </button>
              )
            })}
          </div>
        </section>
      ))}
      {open ? <ComponentDrawer ctx={ctx} component={lib.byKey.components[open]} onClose={() => setOpen(null)} /> : null}
    </div>
  )
}

function QuestionsTab({ ctx }) {
  const { lib } = ctx
  const [open, setOpen] = useState(null)
  const groups = {}
  lib.openQuestions.forEach((q) => { (groups[q.group || 'Other'] = groups[q.group || 'Other'] || []).push(q) })
  return (
    <div class="questions">
      {Object.keys(groups).map((g) => (
        <section class="q-group" key={g}>
          <h2 class="q-group-title">{g.charAt(0).toUpperCase() + g.slice(1)} <span class="muted-sm">{groups[g].length}</span></h2>
          <ul class="q-list">
            {groups[g].map((q) => (
              <li class="q-item" key={q.key}>
                <button type="button" class="q-row" aria-expanded={open === q.key ? 'true' : 'false'} onClick={() => setOpen(open === q.key ? null : q.key)}>
                  <span class="q-title">{q.title.replace(/[:\s]+$/, '')}</span>
                  <span class="q-tags">{q.components.slice(0, 2).map((k) => <span class="tag tag-sm">{(lib.byKey.components[k] || {}).name || k}</span>)}</span>
                  <Badge tone={q.status === 'settled' ? 'success' : 'marigold'}>{q.status === 'settled' ? 'Settled' : 'Open'}</Badge>
                  <Icon name={open === q.key ? 'chevron-down' : 'chevron-right'} size={16} />
                </button>
                {open === q.key ? <div class="q-body"><Markdown text={q.body} /><div class="ref">Reference {q.key}</div>{q.source ? <div class="detail-source"><Icon name="history" size={13} />{q.source}</div> : null}</div> : null}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  )
}

export function LibraryScreen({ ctx }) {
  const { lib, params } = ctx
  const tab = params.tab || 'blocks'
  const baseBlocks = lib.blocks.filter((b) => !b.program && !b.revision_of).length
  return (
    <main class="page">
      <header class="page-head">
        <div>
          <div class="eyebrow">Library</div>
          <h1 class="page-title">Content for every program</h1>
          <p class="page-sub">The building blocks programs are made from: forms, Learn lessons, scripts, coaching sessions, instruments, Standards and shared sections. Change a block once and every program that uses it follows.</p>
          <PageMeta ctx={ctx} />
        </div>
      </header>
      <Tabs label="Library sections" value={tab} onChange={(v) => ctx.setParams({ tab: v === 'blocks' ? '' : v })} tabs={[
        { value: 'blocks', label: 'Building Blocks', icon: 'layers', count: baseBlocks },
        { value: 'components', label: 'Components', icon: 'layout-grid', count: lib.components.length },
        { value: 'questions', label: 'Open Questions', icon: 'circle-help', count: lib.openQuestions.filter((q) => q.status !== 'settled').length },
      ]} />
      <div class="tab-panel">
        {tab === 'components' ? <ComponentsTab ctx={ctx} /> : tab === 'questions' ? <QuestionsTab ctx={ctx} /> : <BlocksTab ctx={ctx} />}
      </div>
    </main>
  )
}

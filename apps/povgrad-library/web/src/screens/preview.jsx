// Preview / Build: the generated documents, typeset, with a table of contents; downloads; and
// "Start Build Run" (the start-run host event when ace-web frames the page; else where runs start).
import { h, Fragment } from 'preact'
import { useMemo, useState, useEffect, useRef } from 'preact/hooks'
import { zipSync, strToU8 } from 'fflate'
import { Button, Icon, Tabs, Callout, toast } from '../ui.jsx'
import { Markdown, parseMarkdown, outline } from '../markdown.jsx'
import { ProgramHeader, pickProgram } from './builder.jsx'
import { packFiles, programStats, startBuildRun, errorSentence, slugify, buildActions, HOW_BUILDS_START, plural, toDecide } from '../logic.js'
import { LinkedNote, DEFAULTS_LINE, DOCS_LINE } from './builder.jsx'

const DOC_TABS = [
  { value: 'summary', kind: 'summary', label: 'One-page Summary', icon: 'scroll-text' },
  { value: 'pdd', kind: 'pdd', label: 'Design Doc', icon: 'file-text' },
  { value: 'common', kind: 'common', label: 'Shared Standards', icon: 'file-stack' },
  { value: 'learn', kind: 'learn', label: 'Learn', icon: 'graduation-cap' },
  { value: 'curriculum', kind: 'curriculum', label: 'Curriculum', icon: 'book-marked' },
  { value: 'json', kind: 'program-json', label: 'For ACE (program.json)', icon: 'braces', muted: true },
]

// The contents rail: sticky beside the document; each top-level section folds open to its subsections, the
// one being read open by itself, any other at a click on its arrow.
function Toc({ items }) {
  const [active, setActive] = useState(items[0] && items[0].id)
  const [opened, setOpened] = useState({})
  useEffect(() => {
    // the section being read: the last heading above the top fifth of the window, whichever element scrolls
    let frame = 0
    const read = () => {
      frame = 0
      const line = Math.min(220, window.innerHeight / 5)
      let id = items[0] && items[0].id
      for (const t of items) {
        const el = document.getElementById(t.id)
        if (el && el.getBoundingClientRect().top <= line) id = t.id
      }
      setActive(id)
    }
    const onScroll = () => { if (!frame) frame = requestAnimationFrame(read) }
    document.addEventListener('scroll', onScroll, { capture: true, passive: true })
    read()
    return () => { document.removeEventListener('scroll', onScroll, { capture: true }); if (frame) cancelAnimationFrame(frame) }
  }, [items])
  let list = items
  const min = Math.min(...items.map((t) => t.level))
  if (items.filter((t) => t.level === min).length === 1 && items.length > 1) list = items.filter((t) => t.level > min)
  if (list.length < 2) return <div class="toc" />
  const top = Math.min(...list.map((t) => t.level))
  const groups = []
  list.filter((t) => t.level <= top + 1).forEach((t) => {
    // a subsection before the first section (or after one with none above it) stands on its own
    if (t.level === top || !groups.length || groups[groups.length - 1].head.level !== top) groups.push({ head: t, kids: [] })
    else groups[groups.length - 1].kids.push(t)
  })
  const go = (e, id) => { e.preventDefault(); const el = document.getElementById(id); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' }); setActive(id) }
  return (
    <nav class="toc" aria-label="Contents">
      <div class="toc-title">Contents</div>
      <ol>
        {groups.map((g) => {
          const here = g.head.id === active || g.kids.some((k) => k.id === active)
          const open = g.kids.length > 0 && (opened[g.head.id] != null ? opened[g.head.id] : here)
          return (
            <li class={'toc-group' + (here ? ' here' : '')}>
              <div class={'toc-row toc-l0' + (active === g.head.id ? ' on' : '')}>
                <a href={'#' + g.head.id} onClick={(e) => go(e, g.head.id)}>{g.head.text}</a>
                {g.kids.length ? (
                  <button type="button" class={'toc-fold' + (open ? ' open' : '')} aria-expanded={open ? 'true' : 'false'}
                    aria-label={(open ? 'Hide' : 'Show') + ' the subsections of ' + g.head.text}
                    onClick={() => setOpened(Object.assign({}, opened, { [g.head.id]: !open }))}><Icon name="chevron-right" size={14} /></button>
                ) : null}
              </div>
              {open ? (
                <ol>
                  {g.kids.map((t) => (
                    <li class={'toc-row toc-l1' + (active === t.id ? ' on' : '')}><a href={'#' + t.id} onClick={(e) => go(e, t.id)}>{t.text}</a></li>
                  ))}
                </ol>
              ) : null}
            </li>
          )
        })}
      </ol>
    </nav>
  )
}

function JsonView({ text }) {
  // A light highlight: keys, strings, numbers, literals.
  const html = useMemo(() => text.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]))
    .replace(/("(?:\\.|[^"\\])*")(\s*:)?|\b(true|false|null)\b|(-?\d+(?:\.\d+)?)/g, (m, str, colon, lit, num) => {
      if (str) return colon ? `<span class="j-key">${str}</span>${colon}` : `<span class="j-str">${str}</span>`
      if (lit) return `<span class="j-lit">${lit}</span>`
      return `<span class="j-num">${num}</span>`
    }), [text])
  return <pre class="json-view"><code dangerouslySetInnerHTML={{ __html: html }} /></pre>
}

export function PreviewScreen({ ctx }) {
  const { lib, records, params, G } = ctx
  const program = pickProgram(ctx)
  const [how, setHow] = useState(false)
  const [busy, setBusy] = useState(false)
  const [showOpen, setShowOpen] = useState(false)
  const pkey = program ? program.key : ''
  const pack = useMemo(() => {
    try { return { pack: G.buildInputPack(records, pkey, { libraryVersion: ctx.libraryVersion }) } } catch (e) { return { error: errorSentence(e, 'write the documents') } }
  }, [records, pkey])
  const stats = useMemo(() => programStats(G, lib, records, pkey), [lib, records, pkey])
  const files = useMemo(() => (pack.pack ? packFiles(pack.pack, program) : []), [pack])
  const available = DOC_TABS.filter((t) => files.some((f) => f.kind === t.kind))
  const tab = available.find((t) => t.value === params.doc) || available[0]
  const file = tab ? files.find((f) => f.kind === tab.kind) : null
  const blocks = useMemo(() => (file && tab.kind !== 'program-json' ? parseMarkdown(file.text) : []), [file])
  const toc = useMemo(() => outline(blocks, 3), [blocks])
  const hostAvailable = !!(ctx.canopy.host && ctx.canopy.host.available)
  const actions = buildActions(hostAvailable)

  if (pack.error) {
    return <div class="builder"><ProgramHeader ctx={ctx} program={program} view="preview" /><main class="page page-narrow"><Callout tone="error" title="The documents could not be written">{pack.error}</Callout></main></div>
  }

  async function downloadOne() {
    try { await ctx.canopy.download(file.name, file.mime, file.text) } catch (e) { toast(errorSentence(e, 'download ' + file.name)) }
  }
  function zipBytes() {
    const entries = {}
    files.forEach((f) => { entries[f.name] = strToU8(f.text) })
    return zipSync(entries, { level: 6, mtime: new Date('2026-01-01T00:00:00Z') })
  }
  async function downloadZip() {
    const name = slugify(program.name + ' ' + program.version) + '-build-pack.zip'
    try { await ctx.canopy.download(name, 'application/zip', zipBytes()) } catch (e) { toast(errorSentence(e, 'download the build pack')) }
  }
  async function startRun() {
    if (!hostAvailable) { setHow(true); return }
    setBusy(true)
    try {
      await startBuildRun(G, ctx.canopy, records, program.key, { programId: program.key, libraryVersion: ctx.libraryVersion })
      toast('ace-web is starting the build run for ' + program.name + ' ' + program.version + '.', 'success')
    } catch (e) {
      toast(errorSentence(e, 'start the build run'))
    } finally { setBusy(false) }
  }

  const setDoc = (v) => ctx.setParams(Object.assign({}, params, { program: program.key, view: 'preview', doc: v, build: '' }))
  const left = toDecide(pack.pack.program_json)

  return (
    <div class="builder">
      <ProgramHeader ctx={ctx} program={program} view="preview" />
      <LinkedNote ctx={ctx} program={program} />
      <div class="page-band">
        <div class="ready">
          <div class="ready-text">
            <div class="ready-title"><Icon name="circle-check" size={20} />Review and build {program.name} {program.version}</div>
            <div class="ready-sub ready-docs">{DOCS_LINE}</div>
            <div class="ready-sub">{plural(stats.componentsOn, 'component')}, {plural(stats.forms.length, 'form')}, {plural(stats.lessons.length, 'Learn lesson')}, {plural(stats.roles.length, 'role')}.</div>
            <div class="ready-left" role="note">
              <span class="ready-left-words">{DEFAULTS_LINE}</span>
              {left.total ? <button type="button" class="link-btn" aria-expanded={showOpen ? 'true' : 'false'} onClick={() => setShowOpen(!showOpen)}>{showOpen ? 'Hide the list' : 'Show what is on default'}</button> : null}
            </div>
            {showOpen ? (
              <div class="ready-left-more">
                <p class="muted-sm">{left.words}. Each reads "To decide" in the design doc.</p>
                <ul class="ready-left-list">{left.settings.map((g) => <li><strong>{g.component}:</strong> {g.labels.join(', ')}</li>)}</ul>
              </div>
            ) : null}
            {how ? <div class="how-line" role="note"><Icon name="info" size={14} /><span>{HOW_BUILDS_START} <a href={ctx.aceWebUrl} target="_blank" rel="noopener noreferrer" class="how-link">Open ace-web<Icon name="external-link" size={12} /></a></span></div> : null}
          </div>
          <div class="row-gap ready-actions">
            {[actions.secondary, actions.primary].map((a, i) => (
              <Button key={a.id} variant={i ? 'primary' : (a.id === 'how-builds-start' ? 'ghost' : 'secondary')} size={i ? 'lg' : 'md'} icon={a.icon}
                busy={a.id === 'start-run' && busy} aria-expanded={a.id === 'how-builds-start' ? (how ? 'true' : 'false') : undefined}
                onClick={a.id === 'start-run' ? startRun : a.id === 'download-pack' ? downloadZip : () => setHow(!how)}>{a.label}</Button>
            ))}
          </div>
        </div>
      </div>
      <div class="doc-toolbar">
        <div class="doc-toolbar-inner">
          <Tabs label="Documents" value={tab && tab.value} onChange={setDoc} tabs={available} />
          <div class="row-gap">
            {/* The build pack is the action above; this toolbar downloads only the document on screen. */}
            <Button icon="download" onClick={downloadOne} title={file.name}>Download This Document</Button>
          </div>
        </div>
      </div>
      <div class={'doc-grid' + (tab.kind === 'program-json' ? ' doc-grid-wide' : '')}>
        {tab.kind === 'program-json' ? null : <Toc items={toc} />}
        <article class="doc-paper" aria-label={file.title}>
          <div class="doc-meta">
            <span class="doc-kind"><Icon name={tab.icon} size={14} />{file.title}</span>
            <span class="muted-sm">{(file.text.length / 1024).toFixed(0)} kB · generated from the library, no model involved</span>
          </div>
          {tab.kind === 'program-json' ? <JsonView text={file.text} /> : <Markdown blocks={blocks} class="doc" />}
        </article>
      </div>
    </div>
  )
}

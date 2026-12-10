// Preview / Build: the generated documents, typeset, with a table of contents; downloads; and
// "Start Build Run" (the start-run host event when ace-web frames the page; else where runs start).
import { h, Fragment } from 'preact'
import { useMemo, useState, useEffect, useRef } from 'preact/hooks'
import { zipSync, strToU8 } from 'fflate'
import { Button, Badge, Icon, Tabs, Modal, Callout, toast } from '../ui.jsx'
import { Markdown, parseMarkdown, outline } from '../markdown.jsx'
import { ProgramHeader, pickProgram } from './builder.jsx'
import { packFiles, programStats, startBuildRun, errorSentence, slugify } from '../logic.js'

const DOC_TABS = [
  { value: 'summary', kind: 'summary', label: 'One-page Summary', icon: 'scroll-text' },
  { value: 'pdd', kind: 'pdd', label: 'Design Doc', icon: 'file-text' },
  { value: 'common', kind: 'common', label: 'Common Build Doc', icon: 'file-stack' },
  { value: 'learn', kind: 'learn', label: 'Learn', icon: 'graduation-cap' },
  { value: 'curriculum', kind: 'curriculum', label: 'Curriculum', icon: 'book-marked' },
  { value: 'json', kind: 'program-json', label: 'program.json', icon: 'braces' },
]

function Toc({ items, scroller }) {
  const [active, setActive] = useState(items[0] && items[0].id)
  useEffect(() => {
    if (!('IntersectionObserver' in window)) return undefined
    const els = items.map((t) => document.getElementById(t.id)).filter(Boolean)
    const io = new IntersectionObserver((entries) => {
      const vis = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)
      if (vis[0]) setActive(vis[0].target.id)
    }, { rootMargin: '-90px 0px -70% 0px' })
    els.forEach((e) => io.observe(e))
    return () => io.disconnect()
  }, [items])
  let list = items
  const min = Math.min(...items.map((t) => t.level))
  if (items.filter((t) => t.level === min).length === 1 && items.length > 1) list = items.filter((t) => t.level > min)
  if (list.length < 2) return <div class="toc" />
  const top = Math.min(...list.map((t) => t.level))
  return (
    <nav class="toc" aria-label="Contents">
      <div class="toc-title">Contents</div>
      <ol>
        {list.filter((t) => t.level <= top + 1).map((t) => (
          <li class={'toc-l' + (t.level - top) + (active === t.id ? ' on' : '')}>
            <a href={'#' + t.id} onClick={(e) => { e.preventDefault(); const el = document.getElementById(t.id); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' }); setActive(t.id) }}>{t.text}</a>
          </li>
        ))}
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

function RunPanel({ ctx, open, onClose, onZip, program }) {
  const hint = ctx.runFromHint || 'A build run starts from the opportunity\'s Program design tab in ace-web, where this page opens framed. Open the opportunity there and press Start Build Run.'
  return (
    <Modal open={open} onClose={onClose} title="Start this build from ace-web" width="560px"
      footer={<><span /><div class="row-gap"><Button variant="ghost" onClick={onClose}>Close</Button><Button variant="primary" icon="download" onClick={onZip}>Download Build Pack</Button></div></>}>
      <p class="modal-lede">{hint}</p>
      <ol class="steps">
        <li><span class="step-n">1</span><div><strong>Open the opportunity in ace-web</strong><span>Its Program design tab shows this page, framed.</span></div></li>
        <li><span class="step-n">2</span><div><strong>Pick {program.name} {program.version}</strong><span>The first time, choose this program for the opportunity.</span></div></li>
        <li><span class="step-n">3</span><div><strong>Press Start Build Run there</strong><span>ace-web checks who may run, saves the documents to the opportunity's inputs and starts ACE.</span></div></li>
      </ol>
      <Callout tone="info">The build pack holds the same documents the run receives: the design doc, the common build document, the summary, the Learn text, the curriculum and program.json.</Callout>
    </Modal>
  )
}

export function PreviewScreen({ ctx }) {
  const { lib, records, params, G } = ctx
  const program = pickProgram(ctx)
  const [panel, setPanel] = useState(false)
  const [busy, setBusy] = useState(false)
  const [menu, setMenu] = useState(false)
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

  if (pack.error) {
    return <div class="builder"><ProgramHeader ctx={ctx} program={program} view="preview" /><main class="page page-narrow"><Callout tone="error" title="The documents could not be written">{pack.error}</Callout></main></div>
  }

  async function downloadOne() {
    setMenu(false)
    try { await ctx.canopy.download(file.name, file.mime, file.text) } catch (e) { toast(errorSentence(e, 'download ' + file.name)) }
  }
  function zipBytes() {
    const entries = {}
    files.forEach((f) => { entries[f.name] = strToU8(f.text) })
    return zipSync(entries, { level: 6, mtime: new Date('2026-01-01T00:00:00Z') })
  }
  async function downloadZip() {
    setMenu(false)
    const name = slugify(program.name + ' ' + program.version) + '-build-pack.zip'
    try { await ctx.canopy.download(name, 'application/zip', zipBytes()) } catch (e) { toast(errorSentence(e, 'download the build pack')) }
  }
  async function startRun() {
    if (!hostAvailable) { setPanel(true); return }
    setBusy(true)
    try {
      await startBuildRun(G, ctx.canopy, records, program.key, { programId: program.key, libraryVersion: ctx.libraryVersion })
      toast('ace-web is starting the build run for ' + program.name + ' ' + program.version + '.', 'success')
    } catch (e) {
      toast(errorSentence(e, 'start the build run'))
    } finally { setBusy(false) }
  }

  const setDoc = (v) => ctx.setParams(Object.assign({}, params, { program: program.key, view: 'preview', doc: v, build: '' }))
  const und = pack.pack.undecided || []

  return (
    <div class="builder">
      <ProgramHeader ctx={ctx} program={program} view="preview" />
      {params.build ? (
        <div class="page-band">
          <div class="ready">
            <div class="ready-text">
              <div class="ready-title"><Icon name="circle-check" size={20} />Ready to build {program.name} {program.version}</div>
              <div class="ready-sub">{stats.componentsOn} components, {stats.forms.length} forms, {stats.lessons.length} Learn lessons, {stats.roles.length} roles. {und.length ? und.length + ' items still to decide travel with the build, each marked for ACE to flag.' : 'Nothing left to decide.'}</div>
            </div>
            <div class="row-gap">
              <Button icon="download" onClick={downloadZip}>Download Build Pack</Button>
              <Button variant="primary" size="lg" icon="rocket" busy={busy} onClick={startRun}>Start Build Run</Button>
            </div>
          </div>
        </div>
      ) : null}
      <div class="doc-toolbar">
        <div class="doc-toolbar-inner">
          <Tabs label="Documents" value={tab && tab.value} onChange={setDoc} tabs={available} />
          <div class="row-gap">
            <div class="menu-wrap">
              <Button icon="download" iconRight="chevron-down" aria-haspopup="menu" aria-expanded={menu ? 'true' : 'false'} onClick={() => setMenu(!menu)}>Download</Button>
              {menu ? (
                <div class="menu" role="menu" onKeyDown={(e) => { if (e.key === 'Escape') setMenu(false) }}>
                  <button type="button" role="menuitem" class="menu-item" onClick={downloadOne} data-autofocus><Icon name={tab.icon} size={15} /><span><strong>This document</strong><small>{file.name}</small></span></button>
                  <button type="button" role="menuitem" class="menu-item" onClick={downloadZip}><Icon name="package" size={15} /><span><strong>Build pack (.zip)</strong><small>All {files.length} documents</small></span></button>
                </div>
              ) : null}
            </div>
            {!params.build ? <Button variant="primary" icon="rocket" busy={busy} onClick={startRun}>Start Build Run</Button> : null}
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
      <RunPanel ctx={ctx} open={panel} onClose={() => setPanel(false)} onZip={downloadZip} program={program} />
    </div>
  )
}

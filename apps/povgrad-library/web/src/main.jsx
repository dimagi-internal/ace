// PovGrad content library: the bundle's entry. One script for every page of the app; the page is
// the HTML file's `data-page` (programs, program, library), its params canopy's page params.
import { h, render, Fragment } from 'preact'
import { useEffect, useMemo, useRef, useState, useCallback } from 'preact/hooks'
import * as G from 'pg-generator'
import { loadRecords, createSaver, replaceProgramComponent, programComponentInput, errorSentence, programDateUpdate, today, writesPageParams, aceWebUrl, setProgramFields, replaceRows, isFramed, linkProgram } from './logic.js'
import { Icon, Toasts, toast, Spinner, Button, Callout } from './ui.jsx'
import { HomeScreen } from './screens/home.jsx'
import { BuilderScreen } from './screens/builder.jsx'
import { PreviewScreen } from './screens/preview.jsx'
import { LibraryScreen } from './screens/library.jsx'

/** Inside canopy (its injected client sets window.CANOPY_DV) the page tabs are canopy's: the app draws no bar of its own. */
export const INSIDE_CANOPY = typeof window !== 'undefined' && !!window.CANOPY_DV

/**
 * The theme: canopy's own inside canopy (its client toggles the `dark` class on <html> on every render), else
 * the system's (prefers-color-scheme). Light stays the default.
 */
function followTheme() {
  const root = document.documentElement
  if (INSIDE_CANOPY) return
  const mq = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null
  const apply = () => root.classList.toggle('dark', !!(mq && mq.matches))
  apply()
  if (mq && mq.addEventListener) mq.addEventListener('change', apply)
}

function AppBar({ page, ctx }) {
  if (INSIDE_CANOPY) return null
  const link = (slug, label, icon) => (
    <a href="#" class={'appbar-link' + (page === slug || (slug === 'programs' && page === 'program') ? ' on' : '')}
      aria-current={page === slug ? 'page' : undefined}
      onClick={(e) => { e.preventDefault(); ctx.go(slug, {}) }}>
      <Icon name={icon} size={16} />{label}
    </a>
  )
  return (
    <header class="appbar">
      <div class="appbar-inner">
        <a href="#" class="brand" onClick={(e) => { e.preventDefault(); ctx.go('programs', {}) }}>
          <span class="brand-mark"><Icon name="layers" size={16} /></span>
          <span class="brand-name">PovGrad Library</span>
        </a>
        <nav class="appbar-nav" aria-label="App">
          {link('programs', 'Programs', 'layout-grid')}
          {link('library', 'Library', 'library')}
        </nav>
      </div>
    </header>
  )
}

function Loading({ progress }) {
  return (
    <div class="loading-screen">
      <div class="loading-card">
        <span class="brand-mark brand-mark-lg"><Icon name="layers" size={22} /></span>
        <div class="loading-title">Loading the library</div>
        <div class="progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress * 100)}>
          <span style={{ width: Math.max(6, progress * 100) + '%' }} />
        </div>
        <div class="loading-sub">Components, variants, choices, building blocks and programs</div>
      </div>
    </div>
  )
}

function App({ canopy }) {
  const app = canopy.app
  // Framed by a site (ace-web's Program design tab), the app moves between its pages itself: a canopy page
  // change would reload the frame (a blank second and every record read again). On canopy, its pages are canopy's.
  const framed = isFramed(canopy)
  const [page, setPage] = useState(document.body.getAttribute('data-page') || 'programs')
  const [params, setParamsState] = useState(Object.assign({}, app.params || {}))
  // The program the framing opp is linked to (ace-web passes `linked`); a link made here moves it.
  const [linked, setLinked] = useState(String((app.params || {}).linked || ''))
  const [records, setRecords] = useState(null)
  const [progress, setProgress] = useState(0)
  const [loadError, setLoadError] = useState(null)
  const [saveState, setSaveState] = useState({ pending: 0, saving: 0, error: null, savedAt: null })
  const recordsRef = useRef(null)
  recordsRef.current = records
  const deletesRef = useRef({})
  const roles = app.roles || []
  const isEditor = roles.indexOf('editor') >= 0 || roles.indexOf('owner') >= 0 || roles.indexOf('admin') >= 0
  const settings = app.settings || {}

  const load = useCallback(() => {
    setLoadError(null)
    loadRecords(app, setProgress).then(setRecords).catch((e) => setLoadError(errorSentence(e, 'load the library')))
  }, [])
  useEffect(load, [])

  const saver = useMemo(() => createSaver({
    delay: 700,
    onState: (s) => {
      setSaveState(s)
      if (s.error) toast(errorSentence({ message: s.error }, 'save your change'))
    },
  }), [])

  const lib = useMemo(() => (records ? G.pgLibrary(records) : null), [records])

  const ctx = {
    canopy, app, G, page, params, records, lib, isEditor, saveState,
    libraryVersion: settings.library_version || '',
    runFromHint: settings.run_from_hint || '',
    aceWebUrl: aceWebUrl(settings),
    libraryOwner: String(settings.library_owner || '').trim(),
    framed, linked,
    go(slug, p) {
      if (slug === page) { setParams(p) ; window.scrollTo(0, 0); return }
      if (framed) { setPage(slug); setParams(p, true); return }
      try { canopy.open(slug, p || {}) } catch (e) { toast(errorSentence(e, 'open that page')) }
    },
    /**
     * Use a program for the framing opp (from a click): ace-web links it and shows its name, and the frame
     * moves to that program's builder without reloading.
     */
    async useProgram(program) {
      try {
        await linkProgram(canopy, program)
        setLinked(program.key)
        toast(program.name + ' ' + program.version + ' is now this opportunity\'s program.', 'success')
        ctx.go('program', { program: program.key })
      } catch (e) { toast(errorSentence(e, 'use this program')) }
    },
    setParams,
    setRecords,
    reload: load,
    /** Change a program component: the screen updates at once; an editor's change is saved shortly after. */
    updateProgramComponent(pc) {
      setRecords((r) => replaceProgramComponent(r, pc))
      if (!isEditor) return
      const key = pc.program + '/' + pc.component
      saver.save(key, async () => {
        const cur = (recordsRef.current.program_components || []).find((r) => r.program === pc.program && r.component === pc.component) || pc
        const input = programComponentInput(cur)
        if (cur.id != null) return app.act('update_program_components', { record: cur.id, input })
        const made = await app.act('create_program_components', { input })
        const id = made && (made.id != null ? made.id : made.record && made.record.id)
        if (id != null) setRecords((r) => replaceProgramComponent(r, Object.assign({}, (r.program_components || []).find((x) => x.program === pc.program && x.component === pc.component), { id })))
        return made
      })
      // The program's "last changed" date follows an editor's save (once a day).
      saver.save('date/' + pc.program, async () => {
        const day = today()
        const u = programDateUpdate(recordsRef.current, pc.program, day)
        if (!u) return null
        await app.act(u.action, { record: u.record, input: u.input })
        setRecords((r) => Object.assign({}, r, { programs: (r.programs || []).map((p) => (p.key === pc.program ? Object.assign({}, p, { changed_on: day }) : p)) }))
        return null
      })
    },
    /** Change fields of a program's own record (Program Settings): shown at once, saved shortly after by an editor. */
    updateProgram(programKey, fields) {
      setRecords((r) => setProgramFields(r, programKey, fields))
      if (!isEditor) return
      saver.save('program/' + programKey, async () => {
        const p = (recordsRef.current.programs || []).find((x) => x.key === programKey)
        if (!p || p.id == null) return null
        const input = {}
        ;['coach_display_name', 'group_display_name', 'curriculum', 'curriculum_title'].forEach((f) => { input[f] = p[f] == null ? '' : p[f] })
        input.changed_on = today()
        return app.act('update_programs', { record: p.id, input })
      })
    },
    /**
     * Make a program's own rows of a collection (criteria, specifics) read `next`: shown at once; an editor's
     * save updates rows in place, creates the extra ones and removes the surplus.
     */
    replaceProgramRows(programKey, collection, next) {
      const order = (a, b) => (Number(a.number != null ? a.number : a.order) || 0) - (Number(b.number != null ? b.number : b.order) || 0)
      const before = (recordsRef.current[collection] || []).filter((r) => r.program === programKey).sort(order)
      const k = collection + '/' + programKey
      const dropped = before.slice(next.length).map((r) => r.id).filter((id) => id != null)
      deletesRef.current[k] = (deletesRef.current[k] || []).concat(dropped)
      setRecords((r) => replaceRows(r, programKey, collection, next))
      if (!isEditor) return
      saver.save(k, async () => {
        const rows = (recordsRef.current[collection] || []).filter((r) => r.program === programKey).sort(order)
        const fresh = [] // the rows not saved yet: made in one call, all or none
        for (let i = 0; i < rows.length; i++) {
          const input = Object.assign({}, rows[i]); delete input.id; delete input.created_at; delete input.updated_at; delete input.created_by
          if (rows[i].id != null) await app.act('update_' + collection, { record: rows[i].id, input })
          else fresh.push({ i, input })
        }
        if (fresh.length) {
          const made = await app.createMany('create_' + collection, fresh.map((f) => f.input))
          const ids = {}
          fresh.forEach((f, n) => { ids[f.i] = made[n].id })
          setRecords((r) => replaceRows(r, programKey, collection, (r[collection] || []).filter((x) => x.program === programKey).sort(order), ids))
        }
        const gone = deletesRef.current[k] || []
        deletesRef.current[k] = []
        for (const id of gone) await app.act('delete_' + collection, { record: id, input: {} })
        return null
      })
    },
    async act(action, opts) { return app.act(action, opts) },
    async createMany(action, inputs) { return app.createMany(action, inputs) },
  }

  function setParams(p, newPage) {
    const next = Object.assign({}, p || {})
    Object.keys(next).forEach((k) => { if (next[k] == null || next[k] === '') delete next[k] })
    const moved = newPage || (next.view || '') !== (params.view || '') || (next.build || '') !== (params.build || '')
    setParamsState(next)
    // A new view starts at its top. Framed by a site, this also scrolls the site's frame box (the frame is as
    // tall as its page), so Review and Build lands on its Start Build Run, not mid-document.
    if (moved) requestAnimationFrame(() => { const top = document.getElementById('app'); if (top && top.scrollIntoView) top.scrollIntoView({ block: 'start' }) })
    // Framed by a site (ace-web), the page keeps its state to itself: a params write there redraws the frame.
    if (writesPageParams(canopy)) canopy.page.setParams(next).catch(() => {})
  }

  if (loadError) {
    return (
      <div class={'shell' + (INSIDE_CANOPY ? ' no-appbar' : '')}>
        <AppBar page={page} ctx={ctx} />
        <main class="page page-narrow">
          <Callout tone="error" title="The library did not load" action={<Button icon="history" onClick={load}>Try Again</Button>}>{loadError}</Callout>
        </main>
        <Toasts />
      </div>
    )
  }
  if (!lib) return <div class={'shell' + (INSIDE_CANOPY ? ' no-appbar' : '')}><AppBar page={page} ctx={ctx} /><Loading progress={progress} /></div>

  let screen
  if (page === 'library') screen = <LibraryScreen ctx={ctx} />
  else if (page === 'program') screen = params.view === 'preview' ? <PreviewScreen ctx={ctx} /> : <BuilderScreen ctx={ctx} />
  else screen = <HomeScreen ctx={ctx} />
  return (
    <div class={'shell' + (INSIDE_CANOPY ? ' no-appbar' : '')}>
      <AppBar page={page} ctx={ctx} />
      {screen}
      <Toasts />
    </div>
  )
}

function boot() {
  followTheme()
  const root = document.getElementById('app')
  const canopy = window.canopy
  if (!canopy) {
    render(<div class="page page-narrow"><Callout tone="error" title="This page runs inside canopy">Open it from the PovGrad content library app in your canopy workspace.</Callout></div>, root)
    return
  }
  const start = () => render(<App canopy={canopy} />, root)
  if (canopy.app) start()
  else if (canopy.ready) canopy.ready.then(start)
  else render(<Spinner label="Waiting for canopy" />, root)
}

boot()

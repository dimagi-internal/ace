// Program design (params.program = the program's record id, or its key): the program as a
// configuration of the component library. Components grouped by phase, each switched on or off,
// with its variant and its typed choices; a live preview of the generated PDD, the one-page
// summary, program.json, the changes since its baseline and what is still to decide; Download;
// and "Start a build run", which hands the build input pack to the host (ace-web's Program design
// tab) as the `start-run` host event. On canopy itself there is no host, so the button says where to go.

// One typed choice: the control for its kind, and the wording the PDD prints.
function ChoiceRow({ choice, entry, editable, onSave }) {
  var opts = pgArr(pgJson(choice.options, []))
  var value = entry ? entry.value : null
  var [text, setText] = useState(entry ? pgValueText(choice, entry) : '')
  var [busy, setBusy] = useState(false)
  useEffect(function () { setText(entry ? pgValueText(choice, entry) : '') }, [entry && entry.text, entry && JSON.stringify(entry.value)])
  async function save(next) { setBusy(true); try { await onSave(choice.key, next) } finally { setBusy(false) } }
  // a new typed value rewrites the wording from it; the wording can then be edited on its own
  function setTyped(v) { return save({ value: v, text: pgFormatValue(choice, v) }) }
  var control = null
  if (editable && (choice.kind === 'single_select' || choice.kind === 'yes_no')) {
    control = <Select hideLabel label={choice.label} value={value == null ? '' : String(value)}
      onChange={function (v) { var o = opts.find(function (x) { return String(x.value) === v }); setTyped(o ? o.value : null) }}
      options={[{ value: '', label: '(not set from a list)' }].concat(opts.map(function (o) { return { value: String(o.value), label: o.label } }))} />
  } else if (editable && choice.kind === 'multi_select') {
    var cur = pgArr(value)
    control = <div className="flex flex-col gap-1">{opts.map(function (o) {
      var on = cur.indexOf(o.value) >= 0
      return <label key={String(o.value)} className="flex items-start gap-2 text-xs">
        <input type="checkbox" checked={on} onChange={function () { setTyped(on ? cur.filter(function (x) { return x !== o.value }) : cur.concat([o.value])) }} />
        <span>{o.label}</span></label>
    })}</div>
  } else if (editable && (choice.kind === 'number' || choice.kind === 'money') && !choice.range) {
    control = <Input hideLabel label={choice.label} value={value == null ? '' : String(typeof value === 'object' ? value.amount : value)}
      onChange={function (v) { if (v === '' || !isNaN(Number(v))) setTyped(v === '' ? null : choice.kind === 'money' ? { amount: Number(v), currency: choice.currency || '' } : Number(v)) }}
      placeholder={choice.unit || choice.currency || ''} />
  }
  var dirty = entry ? text !== pgValueText(choice, entry) : text !== ''
  return (
    <div className="grid grid-cols-3 gap-2 border-t border-border py-2 text-sm">
      <div>
        <div className="font-medium">{choice.label}</div>
        <div className="text-xs text-muted-foreground">{choice.kind.replace('_', ' ')}{choice.unit ? ' · ' + choice.unit : ''}</div>
      </div>
      <div className="col-span-2">
        <Stack gap={1}>
          {control}
          {editable ? (
            <>
              <TextArea hideLabel label="Wording in the PDD" value={text} onChange={setText} rows={Math.min(5, 1 + Math.round(String(text || '').length / 70))}
                placeholder="No value: ACE will flag it, not fill it in." />
              {dirty ? <div><Button size="sm" tone="primary" disabled={busy} onClick={function () { save({ value: value, text: text }) }}>{busy ? 'Saving…' : 'Save wording'}</Button></div> : null}
            </>
          ) : <div>{text || <span className="text-muted-foreground">No value (ACE will flag it)</span>}</div>}
        </Stack>
      </div>
    </div>
  )
}

function ComponentRow({ app, lib, comp, pc, programKey, editable, onChanged }) {
  var variants = pgArr(lib.variants).filter(function (v) { return v.component === comp.key }).sort(pgByOrder)
  var current = pc && pc.enabled ? (pc.variant || '') : ''
  var variant = variants.find(function (v) { return v.key === current })
  var values = pgJson(pc && pc.values, {})
  var [busy, setBusy] = useState(false)
  var [err, setErr] = useState(null)
  async function write(input) {
    setBusy(true); setErr(null)
    try {
      if (pc && pc.id != null) await app.act('update_program_components', { record: pc.id, input: input })
      else await app.act('create_program_components', { input: Object.assign({ program: programKey, component: comp.key, enabled: false, variant: '', values: {}, table_label: '', intro: '', note: '' }, input) })
      await onChanged()
    } catch (e) { setErr(pgErr(e)) } finally { setBusy(false) }
  }
  function pick(v) { return write({ enabled: !!v, variant: v || (pc ? pc.variant : ''), table_label: '' }) }
  async function saveChoice(key, entry) {
    var next = Object.assign({}, values); next[key] = entry
    await write({ values: next })
  }
  var choices = variant ? pgArr(lib.choices).filter(function (c) { return c.variant === variant.key && (!c.only_if_set || values[c.key]) })
    .sort(function (a, b) { return (a.table - b.table) || pgByOrder(a, b) }) : []
  return (
    <div className="rounded-md border border-border p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="text-sm font-semibold">{comp.name} {comp.required ? <Badge>always on</Badge> : null}</div>
          <div className="text-xs text-muted-foreground">{comp.purpose}</div>
        </div>
        <div className="min-w-[16rem]">
          {editable ? (
            <Select hideLabel label={comp.name} value={current} onChange={pick}
              options={[{ value: '', label: 'Not used' }].concat(variants.map(function (v) { return { value: v.key, label: v.name } }))} />
          ) : <Badge tone={variant ? 'success' : 'default'}>{variant ? variant.name : 'Not used'}</Badge>}
        </div>
      </div>
      {busy ? <div className="text-xs text-muted-foreground">Saving…</div> : null}
      {err ? <div className="text-xs text-destructive">{err}</div> : null}
      {variant ? <div className="mt-1 text-xs text-muted-foreground">{variant.when_to_choose}</div> : null}
      {choices.length ? (
        <details className="mt-2">
          <summary className="cursor-pointer text-xs font-medium">Choices ({choices.length})</summary>
          {choices.map(function (c) {
            return <ChoiceRow key={c.key} choice={c} entry={values[c.key]} editable={editable} onSave={saveChoice} />
          })}
        </details>
      ) : null}
    </div>
  )
}

function View({ app, data, canopy }) {
  var base = pgLibFromData(data)
  var program = pgFindProgram(base, app.params.program)
  var [recs, setRecs] = useState(null)
  var [err, setErr] = useState(null)
  var [tab, setTab] = useState('pdd')
  var [notice, setNotice] = useState(null)
  var editable = pgCanEdit(app)
  async function load() {
    if (!program) return
    try { setRecs(await pgLoadProgramRecords(app, program.key)) } catch (e) { setErr(pgErr(e)) }
  }
  useEffect(function () { load() }, [program && program.key])

  var lib = useMemo(function () { return recs ? Object.assign({}, base, recs) : null }, [recs, data])
  var libraryVersion = (app.settings && app.settings.library_version) || ''
  var docs = useMemo(function () {
    if (!lib || !program) return null
    try {
      var pack = buildInputPack(lib, program.key, { libraryVersion: libraryVersion })
      return { pdd: pack.pdd, summary: pack.program_summary, json: JSON.stringify(pack.program_json, null, 2), undecided: pack.undecided, pack: pack }
    } catch (e) { return { error: pgErr(e) } }
  }, [lib])

  if (!program) {
    return (
      <Card title="Program design">
        <Stack gap={2}>
          <div className="text-sm">{app.params.program ? 'No program "' + app.params.program + '" in the library.' : 'Pick a program.'}</div>
          <div className="flex flex-wrap gap-2">{pgArr(base.programs).map(function (p) {
            return <Button key={p.key} size="sm" onClick={function () { app.go('program', { program: p.id }) }}>{p.name} {p.version}</Button>
          })}</div>
        </Stack>
      </Card>
    )
  }
  if (err) return <Card title={program.name}><div className="text-sm text-destructive">{err}</div></Card>
  if (!recs || !docs) return <Loading />

  var hostReady = !!(canopy && canopy.host && canopy.host.available)
  var fileBase = String(program.name).replace(/[^A-Za-z0-9]+/g, '-') + '-' + (program.version || 'draft')

  async function download(kind) {
    setNotice(null)
    var files = { pdd: [fileBase + '-PDD.md', 'text/markdown', docs.pdd], summary: [fileBase + '-at-a-glance.md', 'text/markdown', docs.summary],
      json: [fileBase + '-program.json', 'application/json', docs.json + '\n'] }
    try { await canopy.download(files[kind][0], files[kind][1], files[kind][2]) } catch (e) { setNotice({ tone: 'error', text: pgErr(e) }) }
  }
  async function startRun() {
    setNotice(null)
    if (!hostReady) {
      setNotice({ tone: 'info', text: (app.settings && app.settings.run_from_hint) ||
        'A build run starts from the opportunity\'s Program design tab in ace-web, where this page opens framed. Open the opportunity there and press Start a build run.' })
      return
    }
    try {
      var payload = buildStartRunPayload(lib, program.key, { programId: program.id != null ? program.id : program.key, libraryVersion: libraryVersion })
      await canopy.host.emit('start-run', payload)
      setNotice({ tone: 'ok', text: 'Sent to ace-web: it starts the build run with ' + payload.documents.length + ' documents.' })
    } catch (e) { setNotice({ tone: 'error', text: pgErr(e) }) }
  }

  var pcs = pgArr(recs.program_components)
  var comps = pgArr(base.components)
  var onCount = pcs.filter(function (c) { return c.enabled && c.variant }).length
  var changes = pgArr(recs.program_changes).slice().sort(pgByOrder)
  var tabs = [{ key: 'pdd', label: 'Generated PDD' }, { key: 'summary', label: 'At a glance' }, { key: 'json', label: 'program.json' },
    { key: 'undecided', label: 'Still to decide (' + docs.undecided.length + ')' }]
  if (changes.length) tabs.push({ key: 'changes', label: 'Changes since ' + program.based_on + ' (' + changes.length + ')' })
  return (
    <Stack gap={3}>
      <Card title={program.name + ' ' + (program.version || '')}
        actions={<>
          <Badge tone={program.status === 'published' ? 'success' : 'default'}>{program.status || 'draft'}</Badge>
          <Button size="sm" onClick={function () { download('pdd') }}>Download PDD</Button>
          <Button size="sm" onClick={function () { download('summary') }}>Download summary</Button>
          <Button size="sm" onClick={function () { download('json') }}>Download program.json</Button>
          <Button size="sm" tone="primary" onClick={startRun}>Start a build run</Button>
        </>}>
        <div className="text-sm text-muted-foreground">
          {onCount} of {comps.length} components on. {program.summary || ''}
          {' '}The documents are generated from the library each time something changes; nothing is written by a model.
        </div>
        {notice ? <div className={`mt-2 text-sm ${notice.tone === 'error' ? 'text-destructive' : notice.tone === 'ok' ? 'text-success' : ''}`}>{notice.text}</div> : null}
      </Card>
      <Grid cols={2}>
        <Stack gap={3}>
          {pgArr(base.phases).slice().sort(pgByOrder).map(function (ph) {
            return (
              <Stack key={ph.key} gap={2}>
                <div><div className="text-base font-semibold">{ph.name}</div><div className="text-xs text-muted-foreground">{ph.description}</div></div>
                {comps.filter(function (c) { return c.phase === ph.key }).sort(pgByOrder).map(function (c) {
                  return <ComponentRow key={c.key} app={app} lib={base} comp={c} programKey={program.key} editable={editable}
                    pc={pcs.find(function (x) { return x.component === c.key })} onChanged={load} />
                })}
              </Stack>
            )
          })}
        </Stack>
        <Card title="Preview">
          <Stack gap={2}>
            <PgTabs value={tab} onChange={setTab} tabs={tabs} />
            {docs.error ? <div className="text-sm text-destructive">{docs.error}</div> : null}
            {!docs.error && tab === 'pdd' ? <Markdown text={docs.pdd} /> : null}
            {!docs.error && tab === 'summary' ? <Markdown text={docs.summary} /> : null}
            {!docs.error && tab === 'json' ? <pre className="max-h-[60rem] overflow-auto whitespace-pre-wrap text-xs">{docs.json}</pre> : null}
            {!docs.error && tab === 'undecided' ? (
              <Table rows={docs.undecided} empty="Nothing left to decide." columns={[
                { key: 'kind', label: 'Kind' }, { key: 'key', label: 'Key' }, { key: 'title', label: 'What' }]} />
            ) : null}
            {!docs.error && tab === 'changes' ? (
              <Table rows={changes} empty="No changes." columns={[
                { key: 'delta_id', label: 'Change' }, { key: 'result', label: 'Result', render: function (c) {
                  return <Badge tone={c.result === 'applied' ? 'success' : c.result === 'reconstructed' ? 'warning' : 'default'}>{c.result}</Badge> } },
                { key: 'target', label: 'Where' }, { key: 'after', label: 'Her ruling', render: function (c) { return <span className="text-xs">{c.after}</span> } },
                { key: 'reason', label: 'Note', render: function (c) { return <span className="text-xs">{c.reason || c.note}</span> } }]} />
            ) : null}
          </Stack>
        </Card>
      </Grid>
    </Stack>
  )
}

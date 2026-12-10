// Program design (params.program = the program's record id, or its key): for each module, the
// option this program uses or "not used"; the settings of each chosen option, editable; a live
// preview of the generated PDD and the one-page summary; Download; and "Start a build run",
// which hands every generated document to the host (ace-web's Program design tab) as the
// `start-run` host event. On canopy itself there is no host, so the button says where to go.

function SettingRow({ app, def, record, programKey, editable, onSaved }) {
  var [value, setValue] = useState(record ? record.value : '')
  var [busy, setBusy] = useState(false)
  var [err, setErr] = useState(null)
  useEffect(function () { setValue(record ? record.value : '') }, [record && record.id, record && record.value])
  var dirty = (record ? record.value : '') !== value
  async function save() {
    setBusy(true); setErr(null)
    try {
      if (record && record.id != null) await app.act('update_program_settings', { record: record.id, input: { value: value } })
      else await app.act('create_program_settings', { input: { program: programKey, setting: def.key, value: value } })
      await onSaved()
    } catch (e) { setErr(pgErr(e)) } finally { setBusy(false) }
  }
  return (
    <div className="grid grid-cols-3 gap-2 border-t border-border py-2 text-sm">
      <div><div className="font-medium">{def.name}</div><div className="text-xs text-muted-foreground">{def.allowed_values}</div></div>
      <div className="col-span-2">
        {editable ? (
          <Stack gap={1}>
            <TextArea value={value} onChange={setValue} rows={Math.min(5, 1 + Math.round(String(value || '').length / 70))}
              placeholder="No value in the library: ACE will flag it, not fill it in." />
            {dirty ? <div><Button size="sm" tone="primary" disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save'}</Button></div> : null}
            {err ? <div className="text-xs text-destructive">{err}</div> : null}
          </Stack>
        ) : <div>{value || <span className="text-muted-foreground">No value (ACE will flag it)</span>}</div>}
      </div>
    </div>
  )
}

function ModuleRow({ app, lib, mod, choice, programKey, settings, editable, onChanged }) {
  var opts = pgArr(lib.options).filter(function (o) { return o.module === mod.code }).sort(pgByOrder)
  var current = choice && choice.option ? choice.option : ''
  var [busy, setBusy] = useState(false)
  var [err, setErr] = useState(null)
  var option = opts.find(function (o) { return o.option_id === current })
  async function pick(v) {
    setBusy(true); setErr(null)
    try {
      if (choice && choice.id != null) {
        await app.act('update_program_choices', { record: choice.id, input: { option: v, table_label: '' } })
      } else {
        await app.act('create_program_choices', { input: { program: programKey, module: mod.code, option: v, table_label: '', intro: '' } })
      }
      await onChanged()
    } catch (e) { setErr(pgErr(e)) } finally { setBusy(false) }
  }
  var defs = option ? pgArr(lib.setting_defs).filter(function (d) { return d.option === option.option_id })
    .sort(function (a, b) { return (a.form - b.form) || pgByOrder(a, b) }) : []
  var whatItDoes = option ? (pgJson(option.segments, []).find(function (s) { return s.key === 'what_it_does' }) || {}).text : ''
  return (
    <div className="rounded-md border border-border p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-sm font-semibold">{mod.code}. {mod.name}</div>
        <div className="min-w-[16rem]">
          {editable ? (
            <Select hideLabel label={mod.name} value={current} onChange={pick}
              options={[{ value: '', label: 'Not used' }].concat(opts.map(function (o) { return { value: o.option_id, label: o.name } }))} />
          ) : <Badge tone={option ? 'success' : 'default'}>{option ? option.name : 'Not used'}</Badge>}
        </div>
      </div>
      {busy ? <div className="text-xs text-muted-foreground">Saving…</div> : null}
      {err ? <div className="text-xs text-destructive">{err}</div> : null}
      {whatItDoes ? <div className="mt-1 text-xs text-muted-foreground">{pgFirstSentence(whatItDoes)}</div> : null}
      {defs.length ? (
        <details className="mt-2">
          <summary className="cursor-pointer text-xs font-medium">Settings ({defs.length})</summary>
          {defs.map(function (d) {
            return <SettingRow key={d.key} app={app} def={d} programKey={programKey} editable={editable}
              record={settings.find(function (s) { return s.setting === d.key })} onSaved={onChanged} />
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
  var docs = useMemo(function () {
    if (!lib || !program) return null
    try {
      return { pdd: generatePdd(lib, program.key), summary: generateSummary(lib, program.key) }
    } catch (e) { return { error: pgErr(e) } }
  }, [lib])

  if (!program) {
    return (
      <Card title="Program design">
        <Stack gap={2}>
          <div className="text-sm">{app.params.program ? 'No program "' + app.params.program + '" in the library.' : 'Pick a program.'}</div>
          <div className="flex flex-wrap gap-2">{pgArr(base.programs).map(function (p) {
            return <Button key={p.key} size="sm" onClick={function () { app.go('program', { program: p.id }) }}>{p.name}</Button>
          })}</div>
        </Stack>
      </Card>
    )
  }
  if (err) return <Card title={program.name}><div className="text-sm text-destructive">{err}</div></Card>
  if (!recs || !docs) return <Loading />

  var hostReady = !!(canopy && canopy.host && canopy.host.available)
  var libraryVersion = (app.settings && app.settings.library_version) || ''
  var fileBase = String(program.name).replace(/[^A-Za-z0-9]+/g, '-') + '-' + (program.version || 'draft')

  async function download(kind) {
    setNotice(null)
    var text = kind === 'pdd' ? docs.pdd : docs.summary
    try { await canopy.download(fileBase + (kind === 'pdd' ? '-PDD.md' : '-at-a-glance.md'), 'text/markdown', text) }
    catch (e) { setNotice({ tone: 'error', text: pgErr(e) }) }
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

  var choices = pgArr(recs.program_choices)
  var modules = pgArr(base.modules).slice().sort(pgByOrder)
  var usedCount = choices.filter(function (c) { return c.option }).length
  return (
    <Stack gap={3}>
      <Card title={program.name + ' ' + (program.version || '')}
        actions={<>
          <Badge tone={program.status === 'published' ? 'success' : 'default'}>{program.status || 'draft'}</Badge>
          <Button size="sm" onClick={function () { download('pdd') }}>Download PDD</Button>
          <Button size="sm" onClick={function () { download('summary') }}>Download summary</Button>
          <Button size="sm" tone="primary" onClick={startRun}>Start a build run</Button>
        </>}>
        <div className="text-sm text-muted-foreground">
          {usedCount} of {modules.length} modules used. {program.copied_from ? 'Copied from ' + program.copied_from + '. ' : ''}
          The documents below are generated from the library each time something changes; nothing is written by a model.
        </div>
        {notice ? <div className={`mt-2 text-sm ${notice.tone === 'error' ? 'text-destructive' : notice.tone === 'ok' ? 'text-success' : ''}`}>{notice.text}</div> : null}
      </Card>
      <Grid cols={2}>
        <Stack gap={2}>
          {modules.map(function (m) {
            return <ModuleRow key={m.code} app={app} lib={base} mod={m} programKey={program.key} editable={editable}
              choice={choices.find(function (c) { return c.module === m.code })}
              settings={pgArr(recs.program_settings)} onChanged={load} />
          })}
        </Stack>
        <Card title="Preview">
          <Stack gap={2}>
            <PgTabs value={tab} onChange={setTab} tabs={[{ key: 'pdd', label: 'Generated PDD' }, { key: 'summary', label: 'At a glance' }]} />
            {docs.error ? <div className="text-sm text-destructive">{docs.error}</div>
              : <Markdown text={tab === 'pdd' ? docs.pdd : docs.summary} />}
          </Stack>
        </Card>
      </Grid>
    </Stack>
  )
}

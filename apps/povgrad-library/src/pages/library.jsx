// Library: browse the PovGrad option library — modules and their options (each option's sections
// and settings, with every program's values), the Standards, the shared sections, the Learn
// lessons and the import's open flags. Editors change text in place.

function OptionDetail({ app, lib, option, programs, progRecords, onSaved }) {
  var segs = pgJson(option.segments, [])
  var [editing, setEditing] = useState(false)
  var [draft, setDraft] = useState(segs)
  var [busy, setBusy] = useState(false)
  var [err, setErr] = useState(null)
  var defsFor = function (form) {
    return pgArr(lib.setting_defs).filter(function (d) { return d.option === option.option_id && Number(d.form || 0) === form }).sort(pgByOrder)
  }
  var valueOf = function (prog, key) {
    var s = pgArr(progRecords.program_settings).find(function (r) { return r.program === prog && r.setting === key })
    return s ? s.value : ''
  }
  var users = programs.filter(function (p) {
    return pgArr(progRecords.program_choices).some(function (c) { return c.program === p.key && c.option === option.option_id })
  })
  function settingsTable(form) {
    var rows = [['Setting', 'Allowed values'].concat(users.map(function (p) { return (p.short_name || p.name) + ' value' }))]
    defsFor(form).forEach(function (d) { rows.push([d.name, d.allowed_values].concat(users.map(function (p) { return valueOf(p.key, d.key) }))) })
    return pgTable(rows)
  }
  function render(text) {
    return String(text || '').replace(/\{\{settings:(\d+)\}\}/g, function (m, n) { return settingsTable(Number(n)) })
  }
  async function save() {
    setBusy(true); setErr(null)
    try {
      await app.act('update_options', { record: option.id, input: { segments: draft } })
      setEditing(false); onSaved()
    } catch (e) { setErr(pgErr(e)) } finally { setBusy(false) }
  }
  return (
    <Card title={option.name + ' (' + option.option_id + ')'}
      actions={pgCanEdit(app) && !editing ? <Button size="sm" onClick={function () { setDraft(segs); setEditing(true) }}>Edit sections</Button> : null}>
      <Stack gap={3}>
        <div className="text-xs text-muted-foreground">
          Used by: {users.length ? users.map(function (p) { return p.name }).join(', ') : 'no program yet'}.
          {' '}Text in double braces ({'{{short}}'}, {'{{program}}'}) is filled with each program's own words when its PDD is generated.
        </div>
        {!segs.length ? <Empty>No program document specifies this option yet.</Empty> : null}
        {!editing ? segs.map(function (s, i) { return <Markdown key={i} text={render(s.text)} /> }) : (
          <Stack gap={2}>
            {draft.map(function (s, i) {
              return <TextArea key={i} label={s.label || s.key} value={s.text} rows={Math.min(14, 3 + Math.round(String(s.text).length / 120))}
                onChange={function (v) { setDraft(draft.map(function (x, j) { return j === i ? Object.assign({}, x, { text: v }) : x })) }} />
            })}
            {err ? <div className="text-sm text-destructive">{err}</div> : null}
            <div className="flex gap-2">
              <Button tone="primary" size="sm" disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save sections'}</Button>
              <Button size="sm" onClick={function () { setEditing(false) }}>Cancel</Button>
            </div>
          </Stack>
        )}
      </Stack>
    </Card>
  )
}

function View({ app, data }) {
  var lib = pgLibFromData(data)
  var [tab, setTab] = useState(app.params.tab || 'modules')
  var [optionId, setOptionId] = useState(app.params.option || '')
  var [progRecords, setProgRecords] = useState({ program_choices: [], program_settings: [] })
  var [flags, setFlags] = useState(null)
  useEffect(function () {
    pgLoadProgramRecords(app, null).then(setProgRecords).catch(function () {})
  }, [])
  useEffect(function () {
    if (tab === 'flags' && flags === null) app.query('import_flags', { limit: 2000 }).then(setFlags).catch(function () { setFlags([]) })
  }, [tab])
  var programs = pgArr(lib.programs)
  var modules = pgArr(lib.modules).slice().sort(pgByOrder)
  var option = pgArr(lib.options).find(function (o) { return o.option_id === optionId })
  var refresh = function () { app.refresh() }

  return (
    <Stack gap={3}>
      <div>
        <div className="text-lg font-semibold">PovGrad option library</div>
        <div className="text-sm text-muted-foreground">
          {modules.length} modules, {pgArr(lib.options).length} options, {pgArr(lib.standards).length} standards,
          {' '}{pgArr(lib.shared_sections).length} shared sections, {pgArr(lib.lessons).length} lessons. Program documents are generated from these records;
          {' '}open a program under Programs to choose its options.
        </div>
      </div>
      <PgTabs value={tab} onChange={setTab} tabs={[
        { key: 'modules', label: 'Modules and options' }, { key: 'standards', label: 'Standards' },
        { key: 'shared', label: 'Shared sections' }, { key: 'lessons', label: 'Learn lessons' },
        { key: 'common', label: 'Platform facts' }, { key: 'flags', label: 'Import flags' }]} />

      {tab === 'modules' ? (
        <Grid cols={3}>
          <Card title="Modules">
            <Stack gap={2}>
              {modules.map(function (m) {
                var opts = pgArr(lib.options).filter(function (o) { return o.module === m.code }).sort(pgByOrder)
                return (
                  <div key={m.code}>
                    <div className="text-sm font-medium">{m.code}. {m.name}</div>
                    <div className="ml-3 flex flex-col items-start">
                      {opts.map(function (o) {
                        return <button key={o.option_id} type="button" onClick={function () { setOptionId(o.option_id) }}
                          className={`text-left text-sm hover:underline ${o.option_id === optionId ? 'font-semibold text-primary' : ''}`}>
                          {o.name} <span className="text-xs text-muted-foreground">{o.option_id}</span></button>
                      })}
                    </div>
                  </div>
                )
              })}
            </Stack>
          </Card>
          <div className="col-span-2">
            {option ? <OptionDetail app={app} lib={lib} option={option} programs={programs} progRecords={progRecords} onSaved={refresh} />
              : <Empty>Pick an option to read it.</Empty>}
          </div>
        </Grid>
      ) : null}

      {tab === 'standards' ? (
        <Stack gap={2}>{pgArr(lib.standards).slice().sort(pgByOrder).map(function (s) {
          return <Card key={s.code} title={s.code + '. ' + s.title}
            actions={<>{s.locked ? <Badge>has fixed text</Badge> : null}{!s.decided ? <Badge tone="warning">to confirm</Badge> : null}</>}>
            <PgEditableText app={app} action="update_standards" record={s.id} field="text" value={s.text} onSaved={refresh} />
          </Card>
        })}</Stack>
      ) : null}

      {tab === 'shared' ? (
        <Stack gap={2}>{pgArr(lib.shared_sections).slice().sort(pgByOrder).map(function (h) {
          return <Card key={h.code} title={h.code + '. ' + h.title}>
            <PgEditableText app={app} action="update_shared_sections" record={h.id} field="text" value={h.text} onSaved={refresh} />
          </Card>
        })}</Stack>
      ) : null}

      {tab === 'lessons' ? (
        <Stack gap={2}>{pgArr(lib.lessons).slice().sort(pgByOrder).map(function (l) {
          return <details key={l.lesson_id + (l.program || '')} className="rounded-lg border border-border bg-card p-3">
            <summary className="cursor-pointer text-sm font-medium">{l.title} <span className="text-xs text-muted-foreground">{l.lesson_id} · {l.role_label || l.role} · {l.tags}</span></summary>
            <div className="mt-2"><PgEditableText app={app} action="update_lessons" record={l.id} field="text" value={l.text} rows={16} onSaved={refresh} /></div>
          </details>
        })}</Stack>
      ) : null}

      {tab === 'common' ? (
        <Card title="Platform facts (common build document, section 1)">
          {(function () {
            var t = pgArr(lib.library_texts).find(function (x) { return x.key === 'common.platform_facts' })
            return t ? <PgEditableText app={app} action="update_library_texts" record={t.id} field="text" value={t.text} rows={20} onSaved={refresh} /> : <Empty>Not loaded.</Empty>
          })()}
        </Card>
      ) : null}

      {tab === 'flags' ? (
        flags === null ? <Loading /> : (
          <Card title="What the import could not settle">
            <Table rows={flags} empty="No flags." columns={[
              { key: 'source', label: 'Source' }, { key: 'location', label: 'Where' }, { key: 'issue', label: 'Issue' },
              { key: 'status', label: 'Status', render: function (f) {
                return pgCanEdit(app) && f.status !== 'settled'
                  ? <Button size="sm" onClick={async function () {
                    await app.act('update_import_flags', { record: f.id, input: { status: 'settled' } })
                    setFlags(flags.map(function (x) { return x.id === f.id ? Object.assign({}, x, { status: 'settled' }) : x }))
                  }}>Mark settled</Button>
                  : <Badge tone={f.status === 'settled' ? 'success' : 'warning'}>{f.status || 'open'}</Badge>
              } }]} />
          </Card>
        )
      ) : null}
    </Stack>
  )
}

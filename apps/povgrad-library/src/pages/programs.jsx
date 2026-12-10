// Programs: every program built from the library, and a new one made by copying an existing
// program's choices, settings, wording, criteria, lessons and specifics (its curriculum is its
// own and is not copied).

var PG_COPY_ORDER = ['program_choices', 'program_settings', 'program_texts', 'criteria', 'script_uses', 'program_lessons', 'specifics']

function NewProgram({ app, programs, onDone, onCancel }) {
  var [from, setFrom] = useState(programs[0] ? programs[0].key : '')
  var [f, setF] = useState({ name: '', short_name: '', key: '', version: 'v0.1' })
  var [busy, setBusy] = useState(null)
  var [err, setErr] = useState(null)
  var set = function (k) { return function (v) { setF(function (x) { var o = Object.assign({}, x); o[k] = v; return o }) } }
  var key = f.key || String(f.name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
  var source = programs.find(function (p) { return p.key === from })

  async function create() {
    setErr(null)
    if (!f.name.trim()) { setErr('Give the program a name.'); return }
    if (programs.some(function (p) { return p.key === key })) { setErr('A program with the key "' + key + '" already exists.'); return }
    setBusy('Creating the program…')
    try {
      var src = source || {}
      var rec = await app.act('create_programs', { input: {
        key: key, name: f.name.trim(), display_name: f.name.trim(), short_name: (f.short_name || f.name).trim(),
        version: f.version, generated: '', replaces: '', prior_version: '', prior_apps: '', status: 'draft', published: false,
        coach_display_name: src.coach_display_name || 'Coach', group_display_name: src.group_display_name || '',
        curriculum_title: '', copied_from: from || '', notes: '' } })
      if (source) {
        var recs = await pgLoadProgramRecords(app, source.key)
        var plan = planProgramCopy(recs, source.key, { key: key })
        var total = PG_COPY_ORDER.reduce(function (n, c) { return n + pgArr(plan[c]).length }, 0)
        var done = 0
        for (var c of PG_COPY_ORDER) {
          for (var r of pgArr(plan[c])) {
            await app.act('create_' + c, { input: r })
            done += 1
            if (done % 10 === 0) setBusy('Copying from ' + source.name + ': ' + done + ' of ' + total + ' records…')
          }
        }
      }
      onDone(rec && rec.id != null ? rec.id : key)
    } catch (e) { setErr(pgErr(e)); setBusy(null) }
  }

  return (
    <Card title="New program">
      <Form onSubmit={create}>
        <Stack gap={2}>
          <Input label="Name" value={f.name} onChange={set('name')} placeholder="e.g. Trickle Up Uganda" required />
          <Input label='Short name (used as "<short name> value" in settings tables)' value={f.short_name} onChange={set('short_name')} />
          <Input label="Key (never changes)" value={key} onChange={set('key')} />
          <Input label="Version" value={f.version} onChange={set('version')} />
          <Select label="Copy choices, settings and wording from" value={from} onChange={setFrom}
            options={[{ value: '', label: 'Nothing (start empty)' }].concat(programs.map(function (p) { return { value: p.key, label: p.name + ' ' + (p.version || '') } }))} />
          {err ? <div className="text-sm text-destructive">{err}</div> : null}
          {busy ? <div className="text-sm text-muted-foreground">{busy}</div> : null}
          <div className="flex gap-2">
            <Button tone="primary" type="submit" disabled={!!busy}>Create</Button>
            <Button onClick={onCancel} disabled={!!busy}>Cancel</Button>
          </div>
        </Stack>
      </Form>
    </Card>
  )
}

function View({ app, data }) {
  var lib = pgLibFromData(data)
  var programs = pgArr(lib.programs).slice().sort(function (a, b) { return String(a.name).localeCompare(String(b.name)) })
  var [adding, setAdding] = useState(false)
  var [choices, setChoices] = useState(null)
  useEffect(function () { app.query('program_choices', { limit: 2000 }).then(setChoices).catch(function () { setChoices([]) }) }, [])
  var used = function (p) {
    return choices === null ? '…' : pgArr(choices).filter(function (c) { return c.program === p.key && c.option }).length + ' of ' + pgArr(lib.modules).length
  }
  return (
    <Stack gap={3}>
      <Card title="Programs" actions={pgCanEdit(app) && !adding ? <Button tone="primary" size="sm" onClick={function () { setAdding(true) }}>New program</Button> : null}>
        <Table rows={programs} empty="No programs yet." columns={[
          { key: 'name', label: 'Program', render: function (p) {
            return <button type="button" className="font-medium text-primary hover:underline" onClick={function () { app.go('program', { program: p.id }) }}>{p.name}</button>
          } },
          { key: 'version', label: 'Version' },
          { key: 'status', label: 'Status', render: function (p) { return <Badge tone={p.status === 'published' ? 'success' : 'default'}>{p.status || 'draft'}</Badge> } },
          { key: 'modules', label: 'Modules used', render: used },
          { key: 'copied_from', label: 'Copied from' },
        ]} />
      </Card>
      {adding ? <NewProgram app={app} programs={programs} onCancel={function () { setAdding(false) }}
        onDone={function (id) { setAdding(false); app.go('program', { program: id }) }} /> : null}
    </Stack>
  )
}

// Programs: every program saved from the library (a configuration of its components), and a new
// one made by copying an existing program's configuration: components on/off, variants, choice
// values, wording, criteria, lessons and specifics. Its curriculum and block revisions follow the
// source program.

var PG_COPY_ORDER = ['program_components', 'program_overrides', 'criteria', 'script_uses', 'program_lessons', 'specifics']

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
        version: f.version, generated: '', replaces: '', prior_version: src.prior_version || '', prior_apps: src.prior_apps || '',
        status: 'draft', published: false,
        coach_display_name: src.coach_display_name || 'Coach', group_display_name: src.group_display_name || '',
        curriculum_title: src.curriculum_title || '', curriculum: src.curriculum || src.key || '',
        copied_from: from || '', based_on: src.based_on || src.key || '', block_revisions: pgJson(src.block_revisions, {}),
        summary: source ? 'Copied from ' + src.name + ' ' + (src.version || '') + '.' : '', notes: '' } })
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
          <Input label='Short name (used as "<short name> value" in choices tables)' value={f.short_name} onChange={set('short_name')} />
          <Input label="Key (never changes)" value={key} onChange={set('key')} />
          <Input label="Version" value={f.version} onChange={set('version')} />
          <Select label="Start from" value={from} onChange={setFrom}
            options={[{ value: '', label: 'Nothing (every component off)' }].concat(programs.map(function (p) { return { value: p.key, label: p.name + ' ' + (p.version || '') } }))} />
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
  var programs = pgArr(lib.programs).slice().sort(function (a, b) { return (String(a.name).localeCompare(String(b.name))) || String(a.version).localeCompare(String(b.version)) })
  var [adding, setAdding] = useState(false)
  var [pcs, setPcs] = useState(null)
  useEffect(function () { app.query('program_components', { limit: 2000 }).then(setPcs).catch(function () { setPcs([]) }) }, [])
  var used = function (p) {
    return pcs === null ? '…' : pgArr(pcs).filter(function (c) { return c.program === p.key && c.enabled && c.variant }).length + ' of ' + pgArr(lib.components).length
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
          { key: 'components', label: 'Components on', render: used },
          { key: 'based_on', label: 'Based on' },
        ]} />
      </Card>
      {adding ? <NewProgram app={app} programs={programs} onCancel={function () { setAdding(false) }}
        onDone={function (id) { setAdding(false); app.go('program', { program: id }) }} /> : null}
    </Stack>
  )
}

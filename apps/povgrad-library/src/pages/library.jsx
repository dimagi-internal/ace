// Library: browse the PovGrad component catalogue — phases and their components; each component's
// variants (when to choose it, what it adds, its typed choices with every program's value, its
// PDD sections); the building blocks (forms, lessons, scripts, coaching sessions, instruments,
// Standards, shared sections), editable in place; the open questions; and the import's flags.

function VariantDetail({ lib, variant, programs, pcs }) {
  var adds = pgJson(variant.adds, {})
  var users = programs.filter(function (p) { return pcs.some(function (c) { return c.program === p.key && c.enabled && c.variant === variant.key }) })
  var choices = pgArr(lib.choices).filter(function (c) { return c.variant === variant.key }).sort(function (a, b) { return (a.table - b.table) || pgByOrder(a, b) })
  var valueOf = function (p, key) {
    var pc = pcs.find(function (c) { return c.program === p.key && c.variant === variant.key })
    var v = pc ? pgJson(pc.values, {})[key] : null
    return v ? pgValueText(pgArr(lib.choices).find(function (c) { return c.key === key }), v) : ''
  }
  function choicesTable(n) {
    var rows = [['Choice', 'Kind', 'Allowed values'].concat(users.map(function (p) { return p.name + ' ' + (p.version || '') }))]
    choices.filter(function (c) { return Number(c.table || 0) === n }).forEach(function (c) {
      rows.push([c.label, c.kind.replace('_', ' ') + (c.unit ? ' (' + c.unit + ')' : ''), c.allowed_values].concat(users.map(function (p) { return valueOf(p, c.key) })))
    })
    return pgTable(rows)
  }
  var sections = pgArr(pgJson(variant.sections, []))
  return (
    <Card title={variant.name + ' (' + variant.key + ')'}>
      <Stack gap={3}>
        <div className="text-sm">{variant.when_to_choose}</div>
        <div className="text-xs text-muted-foreground">
          Forms: {pgArr(adds.forms).join(', ') || 'none'}. Who: {pgArr(adds.roles).join(', ') || '—'}. Lessons: {pgArr(adds.lessons).join(', ') || 'none'}.
          {' '}Used by: {users.length ? users.map(function (p) { return p.name + ' ' + (p.version || '') }).join(', ') : 'no program yet'}.
        </div>
        {!sections.length ? <Empty>No program document specifies this variant yet.</Empty> : null}
        {sections.map(function (s, i) {
          var text = pgSectionText(lib, s).replace(/\{\{settings:(\d+)\}\}/g, function (m, n) { return choicesTable(Number(n)) })
          return <div key={i}>{s.block ? <div className="text-xs text-muted-foreground">Building block {s.block}</div> : null}<Markdown text={text} /></div>
        })}
      </Stack>
    </Card>
  )
}

function View({ app, data }) {
  var lib = pgLibFromData(data)
  var [tab, setTab] = useState(app.params.tab || 'components')
  var [variantKey, setVariantKey] = useState(app.params.variant || '')
  var [blockType, setBlockType] = useState('form')
  var [pcs, setPcs] = useState([])
  var [flags, setFlags] = useState(null)
  useEffect(function () { app.query('program_components', { limit: 2000 }).then(setPcs).catch(function () {}) }, [])
  useEffect(function () {
    if (tab === 'flags' && flags === null) app.query('import_flags', { limit: 2000 }).then(setFlags).catch(function () { setFlags([]) })
  }, [tab])
  var programs = pgArr(lib.programs)
  var comps = pgArr(lib.components)
  var variant = pgArr(lib.variants).find(function (v) { return v.key === variantKey })
  var refresh = function () { app.refresh() }
  var blocks = pgArr(lib.blocks)

  return (
    <Stack gap={3}>
      <div>
        <div className="text-lg font-semibold">PovGrad component library</div>
        <div className="text-sm text-muted-foreground">
          {pgArr(lib.phases).length} phases, {comps.length} components, {pgArr(lib.variants).length} variants, {pgArr(lib.choices).length} choices,
          {' '}{blocks.length} building blocks. Programs are saved configurations of these; open one under Programs.
        </div>
      </div>
      <PgTabs value={tab} onChange={setTab} tabs={[
        { key: 'components', label: 'Components' }, { key: 'blocks', label: 'Building blocks' },
        { key: 'questions', label: 'Open questions' }, { key: 'flags', label: 'Import flags' }]} />

      {tab === 'components' ? (
        <Grid cols={3}>
          <Card title="Phases and components">
            <Stack gap={3}>
              {pgArr(lib.phases).slice().sort(pgByOrder).map(function (ph) {
                return (
                  <div key={ph.key}>
                    <div className="text-sm font-semibold">{ph.name}</div>
                    {comps.filter(function (c) { return c.phase === ph.key }).sort(pgByOrder).map(function (c) {
                      var vs = pgArr(lib.variants).filter(function (v) { return v.component === c.key }).sort(pgByOrder)
                      return (
                        <div key={c.key} className="ml-2 mt-1">
                          <div className="text-sm font-medium">{c.name} {!c.required_confirmed ? <Badge tone="warning">on/off to confirm</Badge> : null}</div>
                          <div className="text-xs text-muted-foreground">{c.purpose}</div>
                          <div className="ml-3 flex flex-col items-start">
                            {vs.map(function (v) {
                              return <button key={v.key} type="button" onClick={function () { setVariantKey(v.key) }}
                                className={`text-left text-sm hover:underline ${v.key === variantKey ? 'font-semibold text-primary' : ''}`}>{v.name}</button>
                            })}
                          </div>
                        </div>
                      )
                    })}
                  </div>
                )
              })}
            </Stack>
          </Card>
          <div className="col-span-2">
            {variant ? <VariantDetail lib={lib} variant={variant} programs={programs} pcs={pcs} /> : <Empty>Pick a variant to read it.</Empty>}
          </div>
        </Grid>
      ) : null}

      {tab === 'blocks' ? (
        <Stack gap={2}>
          <div className="max-w-xs">
            <Select label="Type" value={blockType} onChange={setBlockType}
              options={Object.keys(PG_BLOCK_TYPES).map(function (k) { return { value: k, label: PG_BLOCK_TYPES[k] + ' (' + blocks.filter(function (b) { return b.type === k }).length + ')' } })} />
          </div>
          {blocks.filter(function (b) { return b.type === blockType }).sort(pgByOrder).map(function (b) {
            return <details key={b.key} className="rounded-lg border border-border bg-card p-3">
              <summary className="cursor-pointer text-sm font-medium">{b.title} <span className="text-xs text-muted-foreground">{b.key}{b.program ? ' · ' + b.program : ''}</span>
                {' '}{/^reconstructed/.test(String(b.status)) ? <Badge tone="warning">{b.status}</Badge> : b.status && b.status !== 'baseline' ? <Badge>{b.status}</Badge> : null}</summary>
              <div className="mt-1 text-xs text-muted-foreground">{b.summary}{b.revision_of ? ' Revision of ' + b.revision_of + '.' : ''} Used by: {pgArr(pgJson(b.used_by, [])).join(', ') || 'every program'}.</div>
              <div className="mt-2"><PgEditableText app={app} action="update_blocks" record={b.id} field="body" value={b.body} rows={16} onSaved={refresh} /></div>
            </details>
          })}
        </Stack>
      ) : null}

      {tab === 'questions' ? (
        <Stack gap={2}>{pgArr(lib.open_questions).slice().sort(pgByOrder).map(function (q) {
          return <Card key={q.key} title={q.key + '. ' + q.title}
            actions={pgCanEdit(app) && q.status !== 'settled' ? <Button size="sm" onClick={async function () { await app.act('update_open_questions', { record: q.id, input: { status: 'settled' } }); refresh() }}>Mark settled</Button>
              : <Badge tone={q.status === 'settled' ? 'success' : 'warning'}>{q.status || 'open'}</Badge>}>
            <div className="text-xs text-muted-foreground">{q.group}. Components: {pgArr(pgJson(q.components, [])).join(', ') || '—'}. Blocks: {pgArr(pgJson(q.blocks, [])).join(', ') || '—'}.</div>
            <Markdown text={q.body} />
          </Card>
        })}</Stack>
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

// ---- PovGrad library: shared page helpers (built into every page after generator.js) ----------

var PG_LIBRARY = ['modules', 'options', 'setting_defs', 'library_texts', 'scripts', 'lessons', 'standards',
  'shared_sections', 'programs']
var PG_PROGRAM = ['program_choices', 'program_settings', 'program_texts', 'criteria', 'script_uses',
  'program_lessons', 'sessions', 'specifics']

function pgCanEdit(app) { return !!(app && Array.isArray(app.roles) && app.roles.indexOf('editor') >= 0) }

// The library-wide records the page's sources loaded.
function pgLibFromData(data) {
  var lib = {}
  PG_LIBRARY.forEach(function (k) { lib[k] = pgArr(data && data[k]) })
  PG_PROGRAM.forEach(function (k) { lib[k] = [] })
  return lib
}

// Every program-scoped record of one program (or of every program when key is null).
async function pgLoadProgramRecords(app, key) {
  var out = {}
  await Promise.all(PG_PROGRAM.map(async function (c) {
    out[c] = pgArr(await app.query(c, key ? { where: { program: key }, limit: 2000 } : { limit: 2000 }))
  }))
  return out
}

function pgFindProgram(lib, param) {
  var ps = pgArr(lib.programs)
  if (param == null || param === '') return null
  return ps.find(function (p) { return String(p.id) === String(param) }) ||
    ps.find(function (p) { return p.key === param }) || null
}

function PgInline({ text }) {
  return <>{pgInline(text).map(function (r, i) { return r.bold ? <strong key={i}>{r.text}</strong> : <span key={i}>{r.text}</span> })}</>
}

// Minimal markdown: headings, tables, lists, paragraphs, **bold**.
function Markdown({ text }) {
  var blocks = useMemo(function () { return pgMarkdownBlocks(text) }, [text])
  var size = { 1: 'text-xl', 2: 'text-lg', 3: 'text-base', 4: 'text-sm', 5: 'text-sm', 6: 'text-sm' }
  return (
    <div className="space-y-2 text-sm leading-relaxed">
      {blocks.map(function (b, i) {
        if (b.type === 'heading') return <div key={i} className={`${size[b.level]} mt-3 font-semibold`}><PgInline text={b.text} /></div>
        if (b.type === 'table') {
          return (
            <div key={i} className="overflow-x-auto">
              <table className="w-full border-collapse text-xs">
                <thead><tr>{b.rows[0].map(function (c, j) { return <th key={j} className="border border-border bg-muted px-2 py-1 text-left align-top">{c}</th> })}</tr></thead>
                <tbody>{b.rows.slice(1).map(function (r, k) {
                  return <tr key={k}>{r.map(function (c, j) { return <td key={j} className="border border-border px-2 py-1 align-top"><PgInline text={c} /></td> })}</tr>
                })}</tbody>
              </table>
            </div>
          )
        }
        if (b.type === 'list') {
          var items = b.items.map(function (it, j) { return <li key={j}><PgInline text={it} /></li> })
          return b.ordered ? <ol key={i} className="ml-5 list-decimal space-y-1">{items}</ol> : <ul key={i} className="ml-5 list-disc space-y-1">{items}</ul>
        }
        return <p key={i}><PgInline text={b.text} /></p>
      })}
    </div>
  )
}

function PgTabs({ tabs, value, onChange }) {
  return (
    <div className="flex flex-wrap gap-1 border-b border-border pb-1">
      {tabs.map(function (t) {
        var on = t.key === value
        return (
          <button key={t.key} type="button" onClick={function () { onChange(t.key) }}
            className={`rounded-md px-2 py-1 text-sm ${on ? 'bg-primary text-primary-foreground' : 'text-foreground hover:bg-muted'}`}>
            {t.label}
          </button>
        )
      })}
    </div>
  )
}

// One text field shown as markdown, editable in place by an editor.
function PgEditableText({ app, action, record, field, value, rows, onSaved }) {
  var [editing, setEditing] = useState(false)
  var [draft, setDraft] = useState(value || '')
  var [busy, setBusy] = useState(false)
  var [err, setErr] = useState(null)
  async function save() {
    setBusy(true); setErr(null)
    try {
      var input = {}; input[field] = draft
      await app.act(action, { record: record, input: input })
      setEditing(false)
      if (onSaved) onSaved(draft)
    } catch (e) { setErr(String((e && e.message) || e)) } finally { setBusy(false) }
  }
  if (!editing) {
    return (
      <div>
        <Markdown text={value || ''} />
        {pgCanEdit(app) && record != null ? <div className="mt-1"><Button size="sm" onClick={function () { setDraft(value || ''); setEditing(true) }}>Edit</Button></div> : null}
      </div>
    )
  }
  return (
    <Stack gap={2}>
      <TextArea value={draft} onChange={setDraft} rows={rows || 10} />
      {err ? <div className="text-sm text-destructive">{err}</div> : null}
      <div className="flex gap-2">
        <Button tone="primary" size="sm" disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save'}</Button>
        <Button size="sm" onClick={function () { setEditing(false) }}>Cancel</Button>
      </div>
    </Stack>
  )
}

function pgErr(e) { return String((e && e.message) || e) }
// ---- end of shared page helpers ----

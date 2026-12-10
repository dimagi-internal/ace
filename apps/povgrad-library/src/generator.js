// ---- PovGrad library: the shared generator ----------------------------------------------------
// One source for every page of the app AND for the offline scripts (scripts/povgrad-generate.ts
// loads this file with `new Function`). Plain functions only: no imports, no JSX, no network,
// no clock. Given the same records it always writes the same markdown.
//
// `lib` is an object of record arrays, one per collection, as the pages read them
// (app.query) and as apps/povgrad-library/data/*.json holds them. References are natural keys
// (program.key, module.code, option.option_id, setting_def.key, lesson.lesson_id), never ids,
// so the same records load into any workspace without remapping.

var PG_SHORT_VALUE_MISSING = 'No {{short}} value in the library. ACE: flag it; do not fill it in.'

function pgArr(x) { return Array.isArray(x) ? x : [] }
function pgByOrder(a, b) { return (Number(a.order) || 0) - (Number(b.order) || 0) }
function pgJson(v, fallback) {
  if (v == null || v === '') return fallback
  if (typeof v === 'string') { try { return JSON.parse(v) } catch (e) { return fallback } }
  return v
}

// Escape a table cell; table cells are single lines.
function pgCell(s) { return String(s == null ? '' : s).replace(/\|/g, '\\|').replace(/\n+/g, ' ') }

// A markdown table: first row is the header.
function pgTable(rows) {
  if (!rows.length) return ''
  var width = rows.reduce(function (w, r) { return Math.max(w, r.length) }, 0)
  var pad = function (r) { var o = r.slice(); while (o.length < width) o.push(''); return o }
  var line = function (r) { return '| ' + pad(r).map(pgCell).join(' | ') + ' |' }
  var out = [line(rows[0]), '|' + pad(rows[0]).map(function () { return ' --- ' }).join('|') + '|']
  for (var i = 1; i < rows.length; i++) out.push(line(rows[i]))
  return out.join('\n')
}

// Fill {{token}}s (double braces; the scripts' own {single brace} words are left alone).
function pgFill(text, tokens) {
  return String(text == null ? '' : text).replace(/\{\{([a-z_]+)\}\}/g, function (m, k) {
    return Object.prototype.hasOwnProperty.call(tokens, k) ? String(tokens[k]) : m
  })
}

function pgTokens(p) {
  return {
    program: p.name || '', display_name: p.display_name || p.name || '', short: p.short_name || p.name || '',
    version: p.version || '', generated: p.generated || '', replaces: p.replaces || '',
    prior_version: p.prior_version || '', prior_apps: p.prior_apps || '',
    coach: p.coach_display_name || 'Coach', group: p.group_display_name || '',
  }
}

// Index a library once: every lookup the generators need.
function pgIndex(lib) {
  var ix = { lib: lib }
  ix.programs = {}; pgArr(lib.programs).forEach(function (p) { ix.programs[p.key] = p })
  ix.modules = pgArr(lib.modules).slice().sort(pgByOrder)
  ix.options = {}; pgArr(lib.options).forEach(function (o) { ix.options[o.option_id] = o })
  ix.optionsByModule = {}
  pgArr(lib.options).slice().sort(pgByOrder).forEach(function (o) {
    (ix.optionsByModule[o.module] = ix.optionsByModule[o.module] || []).push(o)
  })
  ix.settingDefs = {}
  pgArr(lib.setting_defs).forEach(function (d) {
    var k = d.option + '#' + (d.form || 0); (ix.settingDefs[k] = ix.settingDefs[k] || []).push(d)
  })
  Object.keys(ix.settingDefs).forEach(function (k) { ix.settingDefs[k].sort(pgByOrder) })
  ix.libTexts = {}; pgArr(lib.library_texts).forEach(function (t) { ix.libTexts[t.key] = t.text })
  ix.lessons = {}; pgArr(lib.lessons).forEach(function (l) { ix.lessons[l.lesson_id + (l.program ? '@' + l.program : '')] = l })
  ix.scripts = pgArr(lib.scripts)
  return ix
}

// Everything one program has chosen, by natural key.
function pgProgramView(ix, programKey) {
  var lib = ix.lib
  var p = ix.programs[programKey]
  if (!p) throw new Error('No program "' + programKey + '" in the library.')
  var mine = function (rows) { return pgArr(rows).filter(function (r) { return r.program === programKey }) }
  var v = { program: p, tokens: pgTokens(p) }
  v.choices = {}; mine(lib.program_choices).forEach(function (c) { v.choices[c.module] = c })
  v.settings = {}; mine(lib.program_settings).forEach(function (s) { v.settings[s.setting] = s.value })
  v.texts = {}; mine(lib.program_texts).forEach(function (t) { v.texts[t.key] = t.text })
  v.criteria = mine(lib.criteria).sort(function (a, b) { return a.number - b.number })
  v.uses = mine(lib.script_uses).sort(pgByOrder)
  v.lessons = mine(lib.program_lessons).sort(pgByOrder)
  v.sessions = mine(lib.sessions).sort(pgByOrder)
  v.specifics = mine(lib.specifics).sort(pgByOrder)
  return v
}

// A text: the program's own wording if it has one, else the library's, with its tokens filled.
function pgText(ix, v, key) {
  if (Object.prototype.hasOwnProperty.call(v.texts, key)) return pgFill(v.texts[key], v.tokens)
  return pgFill(ix.libTexts[key] || '', v.tokens)
}

function pgSettingsTable(ix, v, optionId, form) {
  var defs = ix.settingDefs[optionId + '#' + form] || []
  var rows = [['Setting', 'Allowed values', v.tokens.short + ' value']]
  defs.forEach(function (d) {
    var val = Object.prototype.hasOwnProperty.call(v.settings, d.key) ? v.settings[d.key]
      : pgFill(PG_SHORT_VALUE_MISSING, v.tokens)
    rows.push([d.name, d.allowed_values, val])
  })
  return pgTable(rows)
}

function pgCriteriaTable(v) {
  var rows = [['#', 'Criterion', 'Question read to her', 'Evidence used instead, where it exists']]
  v.criteria.forEach(function (c) { rows.push([String(c.number), c.criterion, c.question, c.evidence]) })
  return pgTable(rows)
}

// The option's segments for this program: the library's, with this program's own wording where
// the two programs' documents differ (program_texts "option:<id>:<segment>").
function pgSegments(o, v) {
  var whole = v.texts['option:' + o.option_id + ':__segments']
  var segs = pgJson(whole, null) || pgJson(o.segments, [])
  return segs.map(function (s) {
    var k = 'option:' + o.option_id + ':' + s.key
    return Object.prototype.hasOwnProperty.call(v.texts, k) ? { key: s.key, label: s.label, text: v.texts[k] } : s
  })
}

function pgRenderSegment(ix, v, o, text) {
  return pgFill(text, v.tokens)
    .replace(/\{\{settings:(\d+)\}\}/g, function (m, n) { return pgSettingsTable(ix, v, o.option_id, Number(n)) })
}

// Modules this program uses, in order, with their chosen option.
function pgUsedModules(ix, v) {
  return ix.modules.map(function (m) {
    var c = v.choices[m.code]
    var o = c && c.option ? ix.options[c.option] : null
    return { module: m, choice: c || null, option: o }
  })
}

// The scripts of section 2.1, in the program's order (program_texts "scripts.order", a JSON list
// of keys). A key resolves to the program's own wording, else the shared script, else the wording
// of the program it was copied from.
function pgProgramScripts(ix, v) {
  var keys = pgJson(v.texts['scripts.order'], [])
  var from = v.program.copied_from || ''
  return keys.map(function (k) {
    var pick = function (prog) { return ix.scripts.filter(function (s) { return s.key === k && (s.program || '') === prog })[0] }
    return pick(v.program.key) || pick('') || (from ? pick(from) : null)
  }).filter(Boolean)
}

// ---- The PDD ------------------------------------------------------------------------------------
function generatePdd(lib, programKey) {
  var ix = pgIndex(lib)
  var v = pgProgramView(ix, programKey)
  var t = v.tokens
  var out = []
  var para = function (s) { if (s != null && String(s).trim() !== '') out.push(String(s).trim()) }
  out.push('# ' + pgText(ix, v, 'pdd.title'))
  for (var i = 1; i <= 5; i++) para(pgText(ix, v, 'pdd.header.' + i))

  out.push('## 1. Instructions to ACE')
  para(pgText(ix, v, 'pdd.instructions'))

  out.push('## 2. Scripts Dimagi writes (S12): status')
  para(pgText(ix, v, 'pdd.scripts.intro'))
  var rows = [['Script or text', 'Used in', 'Status']]
  v.uses.forEach(function (u) { rows.push([u.label, u.used_in, u.status]) })
  out.push(pgTable(rows))
  out.push('### 2.1 Script text')
  para(pgText(ix, v, 'pdd.scripts.text_intro'))
  pgProgramScripts(ix, v).forEach(function (s, n) {
    out.push('#### 2.1.' + (n + 1) + ' ' + s.heading)
    para(pgFill(s.text, t).replace(/\{\{criteria\}\}/g, pgCriteriaTable(v)))
  })

  out.push('## 3. Modules')
  var used = pgUsedModules(ix, v)
  var notUsed = []
  used.forEach(function (u) {
    pgArr(ix.optionsByModule[u.module.code]).forEach(function (o) {
      if (!u.option || u.option.option_id !== o.option_id) notUsed.push(o.not_used_label || o.name)
    })
  })
  para(pgText(ix, v, 'pdd.modules.intro') + (notUsed.length ? ' Options not used: ' + notUsed.join(', ') + '.' : ''))
  rows = [['Module', 'Option ID']]
  used.forEach(function (u) {
    rows.push([u.module.name, u.option ? (u.choice.table_label || u.option.option_id) : 'Not used'])
  })
  out.push(pgTable(rows))
  var n = 0
  used.forEach(function (u) {
    if (!u.option) return
    n += 1
    var o = u.option
    out.push('### 3.' + n + ' ' + u.module.name)
    var intro = u.choice.intro != null && u.choice.intro !== '' ? u.choice.intro : u.module.intro
    para(pgFill(intro, t))
    out.push('Option: ' + o.name)
    out.push('ID: ' + o.option_id + (o.id_note ? ' ' + o.id_note : ''))
    pgSegments(o, v).forEach(function (s) { para(pgRenderSegment(ix, v, o, s.text)) })
  })

  out.push('## 4. Learn')
  para(pgText(ix, v, 'pdd.learn.intro'))
  ;[['coach', pgText(ix, v, 'pdd.learn.coach_heading')], ['enum', 'Enumerator lessons, in order']].forEach(function (r, k) {
    out.push('### 4.' + (k + 1) + ' ' + r[1])
    var tr = [['#', 'Lesson', 'Included because the program uses', 'Source in the ' + t.prior_version + ' build']]
    v.lessons.filter(function (l) { return l.role === r[0] }).forEach(function (l, j) {
      tr.push([String(j + 1), l.title, l.included_because, l.source])
    })
    out.push(pgTable(tr))
  })
  out.push('### 4.3 What changes from the ' + t.prior_version + ' build')
  para(pgText(ix, v, 'pdd.learn.changes'))

  out.push('## 5. ' + t.short + ' specifics and placeholders')
  rows = [['Item', 'Value']]
  v.specifics.forEach(function (s) { rows.push([s.item, s.value]) })
  out.push(pgTable(rows))
  return out.join('\n\n') + '\n'
}

// ---- The common build document -------------------------------------------------------------------
function generateCommon(lib) {
  var ix = pgIndex(lib)
  var out = []
  var para = function (s) { if (s != null && String(s).trim() !== '') out.push(String(s).trim()) }
  out.push('# ' + (ix.libTexts['common.title'] || 'PovGrad common build document'))
  para(ix.libTexts['common.front'])
  out.push('## 1. Platform facts')
  para(ix.libTexts['common.platform_facts'])
  out.push('## 2. Standards')
  para(ix.libTexts['common.standards_intro'])
  pgArr(lib.standards).slice().sort(pgByOrder).forEach(function (s) {
    out.push('### ' + s.code + '. ' + s.title); para(s.text)
  })
  out.push('## 3. Shared sections')
  para(ix.libTexts['common.shared_intro'])
  pgArr(lib.shared_sections).slice().sort(pgByOrder).forEach(function (h) {
    out.push('### ' + h.code + '. ' + h.title); para(h.text)
  })
  return out.join('\n\n') + '\n'
}

// ---- The Learn lesson text -----------------------------------------------------------------------
function generateLearn(lib) {
  var ix = pgIndex(lib)
  var out = []
  var para = function (s) { if (s != null && String(s).trim() !== '') out.push(String(s).trim()) }
  out.push('# ' + (ix.libTexts['learn.title'] || 'PovGrad Learn lesson text'))
  para(ix.libTexts['learn.front'])
  pgArr(lib.lessons).slice().sort(pgByOrder).forEach(function (l) {
    para(l.preface)
    out.push('### ' + l.title)
    para(l.lesson_id + ' · ' + (l.role_label || (l.role === 'enum' ? 'Enumerator' : 'Coach')) + ' · ' + l.tags)
    para(l.text)
  })
  para(ix.libTexts['learn.back'])
  return out.join('\n\n') + '\n'
}

// ---- A program's curriculum ------------------------------------------------------------------------
function generateCurriculum(lib, programKey) {
  var ix = pgIndex(lib)
  var v = pgProgramView(ix, programKey)
  var out = ['# ' + (v.program.curriculum_title || (v.program.name + ' curriculum'))]
  v.sessions.forEach(function (s) {
    if (s.kind !== 'front') out.push('### ' + s.title)
    if (s.text && s.text.trim()) out.push(s.text.trim())
  })
  return out.join('\n\n') + '\n'
}

// ---- The one-page plain-language summary ---------------------------------------------------------
function pgFirstSentence(text) {
  var s = String(text || '').replace(/^What it does\.\s*/, '').split('\n')[0]
  var m = s.match(/^(.+?[.!?])(\s|$)/)
  return m ? m[1] : s
}

function generateSummary(lib, programKey) {
  var ix = pgIndex(lib)
  var v = pgProgramView(ix, programKey)
  var p = v.program
  var used = pgUsedModules(ix, v)
  var out = ['# ' + p.name + ' at a glance']
  out.push(p.name + ' (' + (p.version || 'draft') + ') is a graduation program built from the PovGrad option library: '
    + used.filter(function (u) { return u.option }).length + ' of the ' + used.length + ' parts are switched on. '
    + 'A ' + (p.coach_display_name || 'coach').toLowerCase() + ' works with each woman; an independent enumerator runs the surveys.')
  out.push('## What happens, in order')
  var steps = []
  used.forEach(function (u) {
    if (!u.option) return
    var segs = pgSegments(u.option, v)
    var what = segs.filter(function (s) { return s.key === 'what_it_does' })[0]
    steps.push((steps.length + 1) + '. **' + u.module.name + '** (' + u.option.name + '): '
      + pgFill(pgFirstSentence(what ? what.text : ''), v.tokens))
  })
  out.push(steps.join('\n'))
  var off = used.filter(function (u) { return !u.option }).map(function (u) { return u.module.name })
  if (off.length) out.push('Not used in this program: ' + off.join(', ') + '.')
  if (v.criteria.length) {
    out.push('## Graduation')
    var gradDefs = []
    Object.keys(ix.settingDefs).forEach(function (k) {
      if (k.indexOf('graduation.') === 0) gradDefs = gradDefs.concat(ix.settingDefs[k])
    })
    var rule = gradDefs.filter(function (d) { return d.name === 'Rule' && v.settings[d.key] != null })[0]
    out.push('A woman graduates when she meets ' + (rule ? v.settings[rule.key] : 'the program\'s rule')
      + ', measured by the enumerator:')
    out.push(v.criteria.map(function (c) {
      return '- ' + c.criterion.replace(/\s*\(required\)\s*/i, '') + (c.required ? ' (required)' : '')
    }).join('\n'))
  }
  var open = v.specifics.filter(function (s) { return /placeholder|to be set|set before launch/i.test(s.value) })
  if (open.length) {
    out.push('## Still to settle before launch')
    out.push(open.map(function (s) { return '- ' + s.item }).join('\n'))
  }
  return out.join('\n\n') + '\n'
}

// ---- The start-run payload (the `start-run` host event) ----------------------------------------
function buildStartRunPayload(lib, programKey, opts) {
  opts = opts || {}
  var ix = pgIndex(lib)
  var p = ix.programs[programKey]
  if (!p) throw new Error('No program "' + programKey + '" in the library.')
  var title = p.name + ' PDD ' + (p.version || '')
  var docs = [
    { kind: 'pdd', title: title.trim(), markdown: generatePdd(lib, programKey) },
    { kind: 'common', title: 'PovGrad common build document', markdown: generateCommon(lib) },
    { kind: 'summary', title: p.name + ' at a glance', markdown: generateSummary(lib, programKey) },
    { kind: 'learn', title: 'PovGrad Learn lesson text', markdown: generateLearn(lib) },
  ]
  if (pgArr(lib.sessions).some(function (s) { return s.program === programKey })) {
    docs.push({ kind: 'curriculum', title: p.curriculum_title || (p.name + ' curriculum'),
      markdown: generateCurriculum(lib, programKey) })
  }
  return {
    program_id: opts.programId != null ? String(opts.programId) : p.key,
    program_name: p.name, program_version: p.version || '',
    library_version: opts.libraryVersion || '', documents: docs,
  }
}

// ---- Copying a program ----------------------------------------------------------------------------
// The records a new program needs, copied from `fromKey`: its choices, settings, program texts,
// criteria, script uses, lessons and specifics (curriculum sessions are not copied: each program
// writes its own). Returns {collection: [records]} for the page (or a script) to create.
function planProgramCopy(lib, fromKey, to) {
  var copy = function (rows, extra) {
    return pgArr(rows).filter(function (r) { return r.program === fromKey }).map(function (r) {
      var o = {}
      Object.keys(r).forEach(function (k) { if (['id', 'created_at', 'updated_at', 'created_by'].indexOf(k) < 0) o[k] = r[k] })
      o.program = to.key
      return Object.assign(o, extra || {})
    })
  }
  return {
    program_choices: copy(lib.program_choices), program_settings: copy(lib.program_settings),
    program_texts: copy(lib.program_texts), criteria: copy(lib.criteria), script_uses: copy(lib.script_uses),
    program_lessons: copy(lib.program_lessons), specifics: copy(lib.specifics),
  }
}

// ---- Minimal markdown → blocks, for the pages' preview -----------------------------------------
// Headings, tables, bullet and numbered lists, paragraphs; **bold** inside. Nothing else.
function pgMarkdownBlocks(md) {
  var lines = String(md || '').split('\n')
  var blocks = []
  var i = 0
  var splitRow = function (l) {
    var cells = []; var cur = ''; var s = l.trim().replace(/^\|/, '').replace(/\|$/, '')
    for (var k = 0; k < s.length; k++) {
      if (s[k] === '\\' && s[k + 1] === '|') { cur += '|'; k++; continue }
      if (s[k] === '|') { cells.push(cur.trim()); cur = ''; continue }
      cur += s[k]
    }
    cells.push(cur.trim()); return cells
  }
  while (i < lines.length) {
    var l = lines[i]
    if (!l.trim()) { i++; continue }
    var h = l.match(/^(#{1,6}) (.*)$/)
    if (h) { blocks.push({ type: 'heading', level: h[1].length, text: h[2] }); i++; continue }
    if (/^\|/.test(l)) {
      var rows = []
      while (i < lines.length && /^\|/.test(lines[i])) {
        if (!/^\|(\s*-{3,}\s*\|)+\s*$/.test(lines[i])) rows.push(splitRow(lines[i]))
        i++
      }
      blocks.push({ type: 'table', rows: rows }); continue
    }
    if (/^(- |\d+\. )/.test(l)) {
      var ordered = /^\d+\. /.test(l); var items = []
      while (i < lines.length && /^(- |\d+\. )/.test(lines[i])) { items.push(lines[i].replace(/^(- |\d+\. )/, '')); i++ }
      blocks.push({ type: 'list', ordered: ordered, items: items }); continue
    }
    blocks.push({ type: 'para', text: l }); i++
  }
  return blocks
}

// Split a line into [{text, bold}] runs for **bold**.
function pgInline(text) {
  var parts = String(text || '').split(/(\*\*[^*]+\*\*)/)
  return parts.filter(function (p) { return p !== '' }).map(function (p) {
    return /^\*\*[^*]+\*\*$/.test(p) ? { text: p.slice(2, -2), bold: true } : { text: p, bold: false }
  })
}

// The labels Sophie's option sections use, for the browse view.
var PG_SEGMENT_LABELS = ['What it does.', 'Who and when.', 'Records.', 'Gates.', 'Payment and verification.',
  'Settings.', 'Shared sections included.', 'Form content.', 'Off-platform.', 'Learn.', 'Indicators.', 'Open questions.']
// ---- end of the shared generator ----

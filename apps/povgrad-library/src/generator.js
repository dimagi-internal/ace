// ---- PovGrad library: the shared generator ----------------------------------------------------
// One source for every page of the app AND for the offline scripts (scripts/povgrad-generate.ts
// loads this file with `new Function`). Plain functions only: no imports, no JSX, no network,
// no clock. Given the same records it always writes the same markdown.
//
// `lib` is the component catalogue: an object of record arrays, one per collection, as the pages
// read them (app.query) and as apps/povgrad-library/data/*.json holds them (phases, components,
// variants, choices, blocks, doc_texts, programs, program_components, program_overrides, …; see
// apps/povgrad-library/DATA.md). References are natural keys (program.key, component.key,
// variant.key, choice.key, block.key), never ids, so the same records load into any workspace
// without remapping.
//
// The document generators below were written against Sophie's document-shaped layout (modules,
// options, setting_defs, library_texts, …). `pgDocLib(catalogue, program)` projects the catalogue
// onto that layout for one program (its block revisions, its own choices), and every generator
// calls it first, so the catalogue reproduces her documents byte for byte.

var PG_SHORT_VALUE_MISSING = 'No {{short}} value in the library. ACE: flag it; do not fill it in.'
// What a setting nobody has set reads in the design doc of a program made in the builder (pgIsBuilderMade):
// plain words a program designer reads, and that the PDD's instructions tell ACE to flag, never fill in. The
// imported originals and their revisions keep their source documents' sentence (PG_SHORT_VALUE_MISSING).
var PG_TO_DECIDE = 'To decide'

function pgArr(x) { return Array.isArray(x) ? x : [] }
function pgByOrder(a, b) { return (Number(a.order) || 0) - (Number(b.order) || 0) }
function pgJson(v, fallback) {
  if (v == null || v === '') return fallback
  if (typeof v === 'string') { try { return JSON.parse(v) } catch (e) { return fallback } }
  return v
}

// Escape a table cell; table cells are single lines.
function pgCell(s) { return String(s == null ? '' : s).replace(/\\/g, '\\\\').replace(/\|/g, '\\|').replace(/\n+/g, ' ') }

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

// Wording a change removed is struck (`~~…~~`). Strikethrough is formatting only: a plain-text
// read of the Google Doc (the default export) drops it and the removed rule reads as live
// (dimagi-internal/ace#3691). Frame each struck run in words that survive any export.
function pgFrameStruck(md) {
  return String(md).replace(/(\[Removed: )?~~([^~\n]+?)~~(\])?/g, function (m, open, text, close) {
    return open && close ? m : '[Removed: ~~' + text + '~~]'
  })
}

// ---- Readable markdown: structure for the documents of a program made in the builder ------------
// The library's wording was written as one paragraph per line: a label opens a paragraph ("Form content.
// [FIXED] In this order:"), the steps follow as paragraphs, a script's metadata runs on in one sentence
// chain. pgReadable gives that the markdown structure it implies, without changing a word: labels in bold,
// a run of steps as a list, a script read aloud as a quote, a short title line as a heading, a script's
// metadata as a list. Only the documents of a program made in the builder get it (pgFinish); the imported
// originals and Sophie's revisions keep their sources' layout line for line. Its one promise, tested:
// stripping the markup it adds gives back the same words in the same order (pgPlainWords).
var PG_LEAD_LABELS = ['What it does.', 'Who and when.', 'Records.', 'Gates.', 'Payment and verification.', 'Settings.',
  'Shared sections included.', 'Form content.', 'Off-platform.', 'Learn.', 'Indicators.', 'Open questions.', 'Curriculum.',
  'Setup (off-platform, before launch).', 'Settings it reads.', 'Practice question.', 'Read aloud:', 'Steps:', 'Goal:',
  'Key messages:', 'Option:', 'ID:', 'Program:', 'Status:', 'Read first:', 'Delivery:', 'Feedback:', 'Assessment bank.', 'Review note:']
// title lines whose paragraphs are a list: bullets, or numbered steps
var PG_LIST_TITLES = /^(Key messages|Discussion questions|Notes for the coach|Steps( \([^)]*\))?)$/
var PG_META_LABELS = ['Key', 'Used in', 'Programs', 'Read by', 'Status', 'Asked by', 'Shown when']
// a list item's text: its own line, with any later lines indented under it
function pgItem(marker, text) { return marker + String(text).replace(/\n/g, '\n   ') }
function pgLeadLabel(text) {
  for (var i = 0; i < PG_LEAD_LABELS.length; i++) {
    var l = PG_LEAD_LABELS[i]
    if (text === l || text.indexOf(l + ' ') === 0) return l
  }
  return ''
}
// A line that names what follows it: short, capitalised, no closing punctuation ("App structure", "Timeline").
function pgIsTitleLine(text) {
  var s = String(text).replace(/^([A-Z][a-z]+( [a-z]+){0,3}) \((?!right\))[^()]*\)$/, '$1')
  return s.length <= 70 && /^[A-Z]/.test(s) && !/[.:;,!?"”)\]*]$/.test(s) && !/[@·|\n]/.test(s) && s.split(/\s+/).length <= 9
}
// A short label run in before ". " ("Setup (off-platform, before launch).", "Curriculum."): where a run of steps stops.
function pgIsRunIn(text) { return !!pgLeadLabel(text) || /^[A-Z][a-z]+( [a-zA-Z-]+){0,3}( \([^)]{0,60}\))?\. /.test(text) }
function pgIsQuoteStart(text) { return /^["“]/.test(text) }
function pgQuoteCount(text) { return (String(text).match(/["“”]/g) || []).length }
function pgReadable(md) {
  var src = String(md).replace(/\n+$/, '').split('\n\n')
  var kind = function (b) {
    if (/^#{1,6} /.test(b)) return 'heading'
    if (/^\|/.test(b)) return 'table'
    if (/^(- |\d+\. |> )/.test(b)) return 'list'
    return 'para'
  }
  // a title line straight before a deeper heading names a group of them ("Coach lessons" before each lesson):
  // a heading one level above theirs
  // (only where the document has no heading of that level of its own)
  var group = {}
  var has = {}
  src.forEach(function (b) { var m = b.match(/^(#{1,6}) /); if (m) has[m[1].length] = true })
  src.forEach(function (b, n) {
    var nm = (src[n + 1] || '').match(/^(#{3,6}) /)
    if (nm && kind(b) === 'para' && pgIsTitleLine(b) && !has[nm[1].length - 1]) group[n] = nm[1].length - 1
  })
  var sub = 0
  src.forEach(function (b, n) { var m = b.match(/^(#{2,6}) /); var g = group[n] || (m ? m[1].length : 0); if (g && (!sub || g < sub)) sub = g })
  var out = []
  var level = 1
  var bold = function (b) {
    var l = pgLeadLabel(b)
    if (!l) return b
    var rest = b.slice(l.length)
    if (l === 'ID:') rest = rest.replace(/^ (\S+)/, ' `$1`')
    return '**' + l + '**' + rest
  }
  var i = 0
  while (i < src.length) {
    var b = src[i]
    var k = kind(b)
    var next = src[i + 1]
    if (k === 'heading') { level = b.match(/^#+/)[0].length; out.push(b); i++; continue }
    if (k !== 'para') { out.push(b); i++; continue }
    if (group[i]) { out.push(new Array(group[i] + 1).join('#') + ' ' + b); i++; continue }
    // a title line before more text: a heading one level under the section it is in
    // (two title lines in a row are a list of short items, such as answer options: neither is a heading)
    if (next != null && kind(next) !== 'heading' && !pgLeadLabel(b) && pgIsTitleLine(b) && !(kind(next) === 'para' && pgIsTitleLine(next))
      && !(i && kind(src[i - 1]) === 'para' && pgIsTitleLine(src[i - 1]))) {
      out.push(new Array(Math.min(level === 1 ? (sub || 2) : level + 1, 6) + 1).join('#') + ' ' + b); i++
      if (PG_LIST_TITLES.test(b)) {
        var items = []
        while (i < src.length && kind(src[i]) === 'para' && !pgIsTitleLine(src[i])) items.push(src[i++])
        if (items.length) out.push(items.map(function (t, n) { return pgItem(/^Steps/.test(b) ? (n + 1) + '. ' : '- ', t) }).join('\n'))
      }
      continue
    }
    // a screen of a Learn lesson: its number and title in bold
    if (/^Screen \d+\. /.test(b)) { out.push(b.replace(/^(Screen \d+\. [^.!?]{1,60}[.!?])( |$)/, '**$1**$2')); i++; continue }
    // a script's metadata ("Key: x. Used in: y. Programs: z. Status: w."): one line each
    if (/^Key: /.test(b)) {
      var parts = b.split(new RegExp('\\. (?=(?:' + PG_META_LABELS.join('|') + '): )'))
      if (parts.length > 1) {
        out.push(parts.map(function (p, n) {
          var t = n < parts.length - 1 ? p + '.' : p
          return '- ' + t.replace(/^([^:]+):/, '**$1:**')
        }).join('\n'))
        i++; continue
      }
    }
    // an inline list ("Companion documents …: - Curriculum: … - Learn lesson text: …")
    var inl = b.match(/^([^\n]*?:) - (.+)$/)
    if (inl) {
      var items = inl[2].split(/ - (?=[A-Z])/)
      if (items.length > 1) {
        out.push(inl[1]); out.push(items.map(function (t) { return pgItem('- ', t) }).join('\n')); i++; continue
      }
    }
    var label = pgLeadLabel(b)
    out.push(bold(b))
    i++
    // a practice question's answers, and each question of an assessment bank with its answers, as lists
    if (label === 'Practice question.' || label === 'Assessment bank.') {
      while (i < src.length && kind(src[i]) === 'para' && !pgIsRunIn(src[i]) && !/^Feedback: /.test(src[i])) {
        if (/\?$/.test(src[i]) && label === 'Assessment bank.') { out.push(src[i++]); continue }
        var opts = []
        while (i < src.length && kind(src[i]) === 'para' && !pgIsRunIn(src[i]) && !/^Feedback: /.test(src[i]) && !/\?$/.test(src[i])) opts.push(src[i++])
        if (!opts.length) break
        out.push(opts.map(function (t) { return pgItem('- ', t) }).join('\n'))
      }
      continue
    }
    // what a paragraph introduces with a colon, or a label opens: a quote, a list of steps, a list of items
    var opensRun = /:$/.test(b) || label === 'Form content.' || label === 'Open questions.'
    if (!opensRun || i >= src.length || kind(src[i]) !== 'para') continue
    if (pgIsQuoteStart(src[i])) {
      var q = []; var open = false
      while (i < src.length && kind(src[i]) === 'para' && (open || pgIsQuoteStart(src[i]))) {
        if (pgQuoteCount(src[i]) % 2) open = !open
        q.push('> ' + src[i]); i++
      }
      out.push(q.join('\n>\n')); continue
    }
    var ordered = /\bIn (this|the) order\b|^Steps:$/i.test(b)
    var labelled = !label && /:$/.test(b)
    var run = []
    while (i < src.length && kind(src[i]) === 'para') {
      var t = src[i]
      if (label === 'Open questions.') { if (pgIsTitleLine(t) && run.length) break }
      else if (labelled) { if (!/^[A-Z][^:.\n]{0,50}: /.test(t)) break }
      else if (pgIsRunIn(t) || (pgIsTitleLine(t) && src[i + 1] != null)) break
      run.push(t); i++
    }
    if (labelled && run.length < 2) { i -= run.length; continue }
    if (!run.length) continue
    out.push(run.map(function (t, n) {
      return pgItem(ordered ? (n + 1) + '. ' : '- ', labelled ? t.replace(/^([^:]+):/, '**$1:**') : t)
    }).join('\n'))
  }
  return out.join('\n\n') + '\n'
}
// The words of a document with the markup pgReadable adds taken out: what it must leave unchanged (the
// punctuation that separated a run of items, "a; b; c.", is not a word: a list says it).
function pgPlainWords(md) {
  return String(md).split('\n').map(function (l) {
    return l.replace(/^#{1,6} /, '').replace(/^>\s?/, '').replace(/^\s*(?:- |\d+\. )/, '')
  }).join(' ').replace(/\*\*/g, '').replace(/`/g, '').replace(/(^|\s)- /g, ' ').replace(/[;.](?=\s|$)/g, '').replace(/\s+/g, ' ').trim()
}
// A generator's last step: the struck wording framed, and, for a program made in the builder, readable markdown.
function pgFinish(md, program, renames) {
  var out = pgFrameStruck(md)
  return pgIsBuilderMade(program) ? pgReadable(pgModuleRefs(out, renames)) : out
}
// A program made in the builder names its modules as the builder does: the module headings come from
// lib.modules, and a reference to a module in the library's text ("(Coaching, every visit)", "(Training and
// coaching sessions module)", a table cell "| Outcome measurement: rounds") is renamed with them. `renames`: [[pdd name, name]].
function pgModuleRefs(md, renames) {
  var out = String(md)
  pgArr(renames).forEach(function (r) {
    out = out.replace(new RegExp('\\(' + r[0] + '(?= module\\)|[,):])', 'g'), '(' + r[1])
      .replace(new RegExp('\\| ' + r[0] + '(?=: )', 'g'), '| ' + r[1])
  })
  return out
}

// "shared sections H1 to H7" in the PDD header: the range this program actually uses.
function pgSharedRange(text, sections) {
  var nums = pgArr(sections).map(function (h) { return Number(String(h.code || '').replace(/^H/, '')) }).filter(function (n) { return n > 0 })
  if (!nums.length) return text
  var lo = Math.min.apply(null, nums), hi = Math.max.apply(null, nums)
  return String(text).replace(/shared sections H(\d+) to H(\d+)/g, function (m, a, b) {
    return Number(a) === lo && Number(b) === hi ? m : 'shared sections H' + lo + ' to H' + hi
  })
}

function pgTokens(p) {
  return {
    program: p.name || '', display_name: p.display_name || p.name || '', short: p.short_name || p.name || '',
    version: p.version || '', generated: p.generated || '', replaces: p.replaces || '',
    prior_version: p.prior_version || '', prior_apps: p.prior_apps || '',
    coach: p.coach_display_name || 'Coach', group: p.group_display_name || '', curriculum_title: p.curriculum_title || '',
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
      : pgIsBuilderMade(v.program) ? PG_TO_DECIDE : pgFill(PG_SHORT_VALUE_MISSING, v.tokens)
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
  var chain = []
  for (var p = v.program; p && chain.indexOf(p.key) < 0; p = ix.programs[p.copied_from || '']) chain.push(p.key)
  pgArr(v.program.__wording).forEach(function (k) { if (chain.indexOf(k) < 0) chain.push(k) })
  return keys.map(function (k) {
    var pick = function (prog) { return ix.scripts.filter(function (s) { return s.key === k && (s.program || '') === prog })[0] }
    var hit = pick(v.program.key) || pick('')
    for (var i = 1; !hit && i < chain.length; i++) hit = pick(chain[i])
    return hit || null
  }).filter(Boolean)
}

// ---- The PDD ------------------------------------------------------------------------------------
function generatePdd(lib, programKey) {
  lib = pgAsDoc(lib, programKey)
  var ix = pgIndex(lib)
  var v = pgProgramView(ix, programKey)
  var t = v.tokens
  var out = []
  var para = function (s) { if (s != null && String(s).trim() !== '') out.push(String(s).trim()) }
  out.push('# ' + pgText(ix, v, 'pdd.title'))
  for (var i = 1; i <= 5; i++) para(pgSharedRange(pgText(ix, v, 'pdd.header.' + i), lib.shared_sections))

  out.push('## 1. Instructions to ACE')
  var instr = pgText(ix, v, 'pdd.instructions')
  if (pgIsBuilderMade(v.program)) instr = instr.split('"' + pgFill(PG_SHORT_VALUE_MISSING, t) + '"').join('"' + PG_TO_DECIDE + '"')
  para(instr)

  out.push('## 2. Scripts Dimagi writes (S12): status')
  para(pgText(ix, v, 'pdd.scripts.intro'))
  var rows = [['Script or text', 'Used in', 'Status']]
  v.uses.forEach(function (u) { rows.push([u.label, u.used_in, u.status]) })
  out.push(pgTable(rows))
  out.push('### 2.1 Script text')
  para(pgText(ix, v, 'pdd.scripts.text_intro'))
  pgProgramScripts(ix, v).forEach(function (s, n) {
    out.push('#### 2.1.' + (n + 1) + ' ' + s.heading)
    // a script read from the program's wording family carries that program's change marks; a new program has no v0.6
    var text = s.program && pgArr(v.program.__wording).indexOf(s.program) >= 0 ? pgUnlineage(s.text) : s.text
    para(pgFill(text, t).replace(/\{\{criteria\}\}/g, pgCriteriaTable(v)))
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
    var tr = [['#', 'Lesson', 'Included because the program uses', t.prior_version ? 'Source in the ' + t.prior_version + ' build' : 'Lesson ID']]
    v.lessons.filter(function (l) { return l.role === r[0] }).forEach(function (l, j) {
      tr.push([String(j + 1), l.title, l.included_because, t.prior_version ? l.source : l.lesson])
    })
    out.push(pgTable(tr))
  })
  if (t.prior_version) {
    out.push('### 4.3 What changes from the ' + t.prior_version + ' build')
    para(pgText(ix, v, 'pdd.learn.changes'))
  }

  out.push('## 5. ' + t.short + ' specifics and placeholders')
  rows = [['Item', 'Value']]
  v.specifics.forEach(function (s) { var val = pgFill(s.value, t); rows.push([s.item, String(s.value).indexOf('{{') >= 0 && !val.trim() ? 'Not set' : val]) })
  out.push(pgTable(rows))
  return pgFinish(out.join('\n\n') + '\n', v.program, lib.module_renames)
}

// ---- The common build document -------------------------------------------------------------------
function generateCommon(lib, programKey) {
  lib = pgAsDoc(lib, programKey)
  var ix = pgIndex(lib)
  var v = programKey && ix.programs[programKey] ? pgProgramView(ix, programKey) : { texts: {}, tokens: {} }
  var lt = function (key) { return pgText(ix, v, key) }
  var out = []
  var para = function (s) { if (s != null && String(s).trim() !== '') out.push(String(s).trim()) }
  out.push('# ' + (lt('common.title') || 'PovGrad common build document'))
  para(lt('common.front'))
  out.push('## 1. Platform facts')
  para(lt('common.platform_facts'))
  out.push('## 2. Standards')
  para(lt('common.standards_intro'))
  pgArr(lib.standards).slice().sort(pgByOrder).forEach(function (s) {
    out.push('### ' + s.code + '. ' + s.title); para(s.text)
  })
  out.push('## 3. Shared sections')
  para(lt('common.shared_intro'))
  pgArr(lib.shared_sections).slice().sort(pgByOrder).forEach(function (h) {
    out.push('### ' + h.code + '. ' + h.title); para(h.text)
  })
  return pgFinish(out.join('\n\n') + '\n', v.program, lib.module_renames)
}

// ---- The Learn lesson text -----------------------------------------------------------------------
function generateLearn(lib, programKey) {
  lib = pgAsDoc(lib, programKey)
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
  return pgFinish(out.join('\n\n') + '\n', programKey ? ix.programs[programKey] : null, lib.module_renames)
}

// ---- A program's curriculum ------------------------------------------------------------------------
function generateCurriculum(lib, programKey) {
  lib = pgAsDoc(lib, programKey)
  var ix = pgIndex(lib)
  var v = pgProgramView(ix, programKey)
  var out = ['# ' + (v.program.curriculum_title || (v.program.name + ' curriculum'))]
  v.sessions.forEach(function (s) {
    if (s.kind !== 'front') out.push('### ' + s.title)
    if (s.text && s.text.trim()) out.push(s.text.trim())
  })
  return pgFinish(out.join('\n\n') + '\n', v.program, lib.module_renames)
}

// ---- The catalogue → document projection -------------------------------------------------------
function pgIsCatalogue(lib) { return !!(lib && Array.isArray(lib.components)) }
function pgAsDoc(lib, programKey) { return pgIsCatalogue(lib) ? pgDocLib(pgResolve(lib, programKey), programKey) : lib }
function pgKeyed(rows) { var m = {}; pgArr(rows).forEach(function (r) { m[r.key] = r }); return m }

// The library blocks of one type as a program sees them: each baseline block, or the revision the
// program picked (programs.block_revisions: {family key: revision key}); a picked revision of a
// family with no baseline block (a new block, e.g. H8) is added.
function pgEffectiveBlocks(cat, type, programKey) {
  var prog = programKey ? pgArr(cat.programs).filter(function (p) { return p.key === programKey })[0] : null
  var revs = prog ? pgJson(prog.block_revisions, {}) : {}
  var byKey = pgKeyed(cat.blocks)
  var base = pgArr(cat.blocks).filter(function (b) { return b.type === type && !b.revision_of })
  var out = base.map(function (b) { return revs[b.key] && byKey[revs[b.key]] ? byKey[revs[b.key]] : b })
  Object.keys(revs).forEach(function (fam) {
    var r = byKey[revs[fam]]
    if (r && r.type === type && !byKey[fam]) out.push(r)
  })
  return out.slice().sort(pgByOrder)
}

// A typed value as plain words, for a choice whose value has no `text`.
function pgFormatValue(choice, value) {
  if (value == null || value === '') return ''
  var c = choice || {}
  var opts = pgArr(pgJson(c.options, []))
  var label = function (v) { var o = opts.filter(function (x) { return x.value === v })[0]; return o ? o.label : String(v) }
  if (c.kind === 'yes_no') return label(value === true || value === 'true' || value === 'on' || value === 'yes')
  if (c.kind === 'single_select') return label(value)
  if (c.kind === 'multi_select') return pgArr(value).map(label).join('; ')
  if (c.kind === 'number' && value && typeof value === 'object') {
    return value.min != null && value.max != null ? value.min + ' to ' + value.max : value.max != null ? 'up to ' + value.max : 'at least ' + value.min
  }
  if (c.kind === 'money' && value && typeof value === 'object') {
    return (value.currency === 'NGN' ? '₦' : value.currency ? value.currency + ' ' : '') + Number(value.amount).toLocaleString('en-US')
  }
  return String(value) + (c.kind === 'number' && c.unit ? ' ' + c.unit : '')
}
// What the PDD prints for a program's value: its own words if it has them, else the typed value.
// Given the program record, a program that is not one of the imported originals gets its words tidied
// (pgTidyValueText); an imported original prints them exactly as its source document did.
function pgValueText(choice, v, program) {
  if (!v) return ''
  var t = v.text != null && v.text !== '' ? String(v.text) : pgFormatValue(choice, v.value)
  if (!program || pgIsImportedOriginal(program)) return t
  // Words the builder wrote from the value (the option's label) print as the source documents print a
  // chosen value: "farming", "mobile money", "every session" (the Allowed values column keeps the labels).
  if (choice && t === pgFormatValue(choice, v.value)) t = pgDocValue(choice, v.value)
  return pgTidyValueText(t)
}
// A typed value as a design doc prints it in a value cell: each option label with a lower-case first
// letter (an acronym or a label that opens with one, "PPI …", keeps its case).
function pgDocValue(choice, value) {
  var c = choice || {}
  if (['single_select', 'multi_select', 'yes_no'].indexOf(c.kind) < 0) return pgFormatValue(choice, value)
  return pgFormatValue(choice, value).split('; ').map(pgLowerFirst).join('; ')
}
function pgLowerFirst(s) {
  s = String(s)
  return /^[A-Z][a-z]/.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s
}
// A program made in the builder: started from scratch or copied, not an imported original or Sophie's
// revision of one (v0.7, v0.5), whose documents keep their sources' wording line for line.
// The revisions name the document they replace; a program the builder makes replaces nothing.
function pgIsBuilderMade(p) { return !!p && !pgIsImportedOriginal(p) && !p.replaces }
// An imported original: a published program copied from nothing (its documents round-trip byte for byte).
function pgIsImportedOriginal(p) { return !!p && !p.based_on && !p.copied_from && (p.status === 'published' || p.published === true) }
// Words carried over from a source table cell, made to read as a value: no trailing list punctuation,
// and "placeholder until X is known" said as what to set ("To set before launch: X").
function pgTidyValueText(t) {
  var s = String(t || '').trim().replace(/\s*[;,]+$/, '')
  var m = s.match(/^placeholder\s+until\s+(.+?)\s+(?:is|are)\s+known\.?$/i)
  return m ? 'To set before launch: ' + m[1] : s
}
// Words that still need a value before launch.
var PG_PLACEHOLDER_RE = /placeholder|to be set|set before launch/i

// ---- The library's rules: what a program has without rows of its own ------------------------------
// A program started from scratch has only its component configuration (and the display names, focus,
// curriculum and any criteria or section 5 wording its editor set). Everything else a design doc needs comes
// from `library_rules` (scripts/povgrad/promote.ts writes them from the latest programs): Learn lessons and
// scripts keyed to the variants it uses, its graduation option's criteria, the current wording of Standards,
// shared sections and variant sections, and section numbers computed from its own modules. Where Smallholder
// Seasonal and Kaduna-adjacent word a thing differently, the walk's focus choice picks which. A program's own
// rows always win; the imported originals take no rules (they reproduce their sources byte for byte).
var PG_FOCUS_CHOICE = 'community-entry.walk#0/focus'
// Lineage a new program does not have ("since v0.6"), said as what it is (as scripts/povgrad/promote.ts `unlineage`).
function pgUnlineage(text) {
  return String(text == null ? '' : text).replace(/\*\*(Changed|Added|Removed) since v0\.\d+ \[/g, '**$1 in Sophie\'s 10 Dec changes, not yet confirmed by her [')
}
function pgFocus(cat, programKey) {
  var pc = pgArr(cat.program_components).filter(function (r) { return r.program === programKey && r.component === 'community-entry' })[0]
  var v = pc ? pgJson(pc.values, {})[PG_FOCUS_CHOICE] : null
  return v && v.value ? String(v.value) : 'farming'
}
function pgRuleApplies(r, focus, on) {
  if (r.focus && r.focus !== focus) return false
  var when = pgArr(pgJson(r.when, []))
  if (!when.length) return true
  return r.match === 'all' ? when.every(function (k) { return on[k] }) : when.some(function (k) { return on[k] })
}
function pgFirstVariant(cat, componentKey) {
  var v = pgArr(cat.variants).filter(function (x) { return x.component === componentKey }).sort(pgByOrder)[0]
  return v ? v.key : ''
}
var PG_COMPARE_WITH = 'Before building, compare this document with the {{replaces}} build ({{prior_apps}}). List, before any build work: (a) anything this document leaves unspecified; (b) anything that conflicts within this document, with the common build document, or with the {{prior_version}} build; (c) for each form, the shared sections you will include and the settings you will apply; (d) the Learn lessons for each role.'
var PG_COMPARE_NONE = 'Before any build work, list: (a) anything this document leaves unspecified; (b) anything that conflicts within this document or with the common build document; (c) for each form, the shared sections you will include and the settings you will apply; (d) the Learn lessons for each role.'

function pgResolve(cat, programKey) {
  if (!pgIsCatalogue(cat) || !programKey || cat.__resolvedFor === programKey) return cat
  var p = pgArr(cat.programs).filter(function (x) { return x.key === programKey })[0]
  if (!p) return cat
  var out = {}
  Object.keys(cat).forEach(function (k) { out[k] = cat[k] })
  Object.defineProperty(out, '__resolvedFor', { value: programKey, enumerable: false })
  var isMine = function (r) { return r.program === programKey }
  // Every component has a configuration: one the program never saved is off, or on when it is always on.
  var comps = pgArr(cat.components)
  var have = {}
  pgArr(cat.program_components).filter(isMine).forEach(function (r) { have[r.component] = true })
  var missing = comps.filter(function (c) { return !have[c.key] }).map(function (c) {
    return { program: programKey, component: c.key, enabled: !!c.required, variant: pgFirstVariant(cat, c.key), values: {}, table_label: '', intro: '', note: '' }
  })
  if (missing.length) out.program_components = pgArr(cat.program_components).concat(missing)
  var rules = pgArr(cat.library_rules)
  if (pgIsImportedOriginal(p) || !rules.length) return out

  var focus = pgFocus(out, programKey)
  var pcs = pgArr(out.program_components).filter(isMine)
  var on = {}
  pcs.forEach(function (pc) { if (pc.enabled && pc.variant) on[pc.variant] = true })
  var ok = rules.filter(function (r) { return pgRuleApplies(r, focus, on) })
  var kind = function (k) { return ok.filter(function (r) { return r.kind === k }).sort(pgByOrder) }
  var own = function (c) { return pgArr(cat[c]).some(isMine) }

  // the program record: curriculum, block revisions (the library's current wording), the wording family
  var np = Object.assign({}, p)
  var curRules = rules.filter(function (r) { return r.kind === 'curriculum' })
  var cur = kind('curriculum')[0]
  if (!np.curriculum && cur) np.curriculum = cur.target
  if (np.curriculum && !np.curriculum_title) {
    var named = curRules.filter(function (r) { return r.target === np.curriculum })[0]
    if (named) np.curriculum_title = named.label
  }
  var revs = Object.assign({}, pgJson(p.block_revisions, {}))
  kind('block').forEach(function (r) { if (!revs[r.target]) revs[r.target] = r.text })
  np.block_revisions = revs
  var fam = kind('family')[0]
  var chain = fam ? pgArr(pgJson(fam.extra, {}).programs) : []
  Object.defineProperty(np, '__wording', { value: chain, enumerable: false })
  out.programs = pgArr(cat.programs).map(function (x) { return x.key === programKey ? np : x })

  // section numbers from the program's own modules; a reference to a module it does not use is dropped
  var used = comps.filter(function (c) { return c.code }).sort(function (a, b) { return a.library_order - b.library_order })
    .filter(function (c) { return pcs.some(function (pc) { return pc.component === c.key && pc.enabled && pc.variant }) })
  var sec = {}
  used.forEach(function (c, i) { sec[c.key] = '3.' + (i + 1) })
  var secFill = function (s) {
    return String(s == null ? '' : s).replace(/\{\{sec:([a-z-]+)\}\}/g, function (m, k) { return sec[k] || '\u0000' })
      .replace(/\u0000[^;,]*([;,]\s*)?/g, '').replace(/[;,]\s*$/, '').trim()
  }

  // module intros and module-table labels
  out.program_components = pgArr(out.program_components).map(function (pc) {
    if (!isMine(pc) || !pc.enabled || !pc.variant) return pc
    var intro = pc.intro || (kind('intro').filter(function (r) { return r.target === pc.variant })[0] || {}).text || ''
    var label = pc.table_label || (kind('table_label').filter(function (r) { return r.target === pc.variant })[0] || {}).text || ''
    return intro === (pc.intro || '') && label === (pc.table_label || '') ? pc : Object.assign({}, pc, { intro: intro, table_label: label })
  })

  // Learn lessons per role, in the library's order; the program's own first lesson is generated
  if (!own('program_lessons')) {
    var lessons = []
    ;['coach', 'enum'].forEach(function (role) {
      kind('lesson').filter(function (r) { return r.role === role }).forEach(function (r, i) {
        lessons.push({ program: programKey, role: role, order: i + 1, title: r.label, lesson: r.target, included_because: r.text, source: '' })
      })
    })
    out.program_lessons = pgArr(cat.program_lessons).concat(lessons)
  }

  // the scripts and texts Dimagi writes (PDD section 2), and the order of their text (section 2.1)
  var scriptRules = kind('script_use')
  if (!own('script_uses')) {
    out.script_uses = pgArr(cat.script_uses).concat(scriptRules.map(function (r, i) {
      var x = pgJson(r.extra, {})
      return { program: programKey, order: i + 1, label: r.label, used_in: secFill(x.used_in), status: secFill(r.text), script: r.target || '' }
    }))
  }

  // graduation criteria: the graduation option's list
  if (!own('criteria')) {
    out.criteria = pgArr(cat.criteria).concat(kind('criterion').map(function (r, i) {
      var x = pgJson(r.extra, {})
      return { program: programKey, number: i + 1, criterion: r.label, question: r.text, evidence: x.evidence || '', required: !!x.required, alone_only: !!x.alone_only }
    }))
  }

  // section 5: the program's display names, then the family's items (placeholders to set)
  if (!own('specifics')) {
    out.specifics = pgArr(cat.specifics).concat(kind('specific').map(function (r, i) {
      return { program: programKey, order: i + 1, item: r.label, value: r.text }
    }))
  }

  // wording: variant sections, the generic document texts generated from the program's settings
  var ownKeys = {}
  pgArr(cat.program_overrides).filter(isMine).forEach(function (r) { ownKeys[r.key] = true })
  var adds = []
  var put = function (k, text) { if (!ownKeys[k] && text != null) { adds.push({ program: programKey, key: k, text: text, source: 'library rule' }); ownKeys[k] = true } }
  kind('wording').forEach(function (r) {
    var text = r.text
    if (r.target === 'pdd.instructions') text = text.replace('{{compare}}', np.replaces ? PG_COMPARE_WITH : PG_COMPARE_NONE)
    if (r.target === 'common.platform_facts') text = pgRolesRow(text, np)
    put(r.target, text)
  })
  if (!np.replaces) {
    put('pdd.header.1', 'Program: {{display_name}}. Version: {{version}}' + (np.generated ? ', generated {{generated}}' : '') + ', from the PovGrad option spec library v2.')
  }
  var derivedUses = pgArr(out.script_uses).filter(isMine).sort(pgByOrder)
  var outstanding = derivedUses.filter(function (u) { return !u.script && /^(placeholder|outlines|curriculum doc|in the curriculum doc)/i.test(String(u.status)) })
    .map(function (u) { var l = String(u.label).replace(/\s*\([^)]*\)\s*$/, ''); return l.charAt(0).toLowerCase() + l.slice(1) })
  put('pdd.header.3', 'Status: ready for ACE\'s first pass, with placeholders. Every S12 script is drafted (section 2.1). '
    + (outstanding.length ? 'Still outstanding: ' + outstanding.join('; ') + '; each is marked where it is used. ' : '')
    + 'Placeholder values are flagged in each module and in section 5.')
  put('pdd.header.5', 'Companion documents (generated from the library; do not edit them):'
    + (np.curriculum_title && np.curriculum !== 'none' ? ' - Curriculum: {{curriculum_title}}.' : '') + ' - Learn lesson text: PovGrad Learn lesson text')
  var coach = String(np.coach_display_name || 'Coach')
  var learnIntro = pgArr(cat.doc_texts).filter(function (t) { return t.key === 'pdd.learn.intro' })[0]
  if (learnIntro && coach.toLowerCase() !== 'coach') {
    put('pdd.learn.intro', String(learnIntro.text).replace(/The lesson text writes "coach"[^\n]*$/, 'The lesson text writes "coach"; in this program every lesson, screen and message shows ' + coach + ' instead (common build document, Roles).'))
  }
  if (!ownKeys['scripts.order']) {
    var order = scriptRules.filter(function (r) { return r.target && pgJson(r.extra, {}).text_order })
      .sort(function (a, b) { return pgJson(a.extra, {}).text_order - pgJson(b.extra, {}).text_order })
      .map(function (r) { return r.target }).filter(function (k, i, a) { return a.indexOf(k) === i })
    put('scripts.order', JSON.stringify(order))
  }
  if (adds.length) out.program_overrides = pgArr(cat.program_overrides).concat(adds)
  if (!own('program_lessons')) out.blocks = pgArr(cat.blocks).concat(pgProgramLessons(cat, np, out))
  return out
}

// The common build document's Roles table names each program's coach role: a new program adds its row.
function pgRolesRow(text, p) {
  var lines = String(text).split('\n')
  var head = lines.findIndex(function (l) { return /^\| Program \| Coach role shown in the apps as \|/.test(l) })
  if (head < 0 || lines.some(function (l) { return l.indexOf('| ' + p.name + ' |') === 0 })) return text
  var j = head + 1
  while (j < lines.length && /^\|/.test(lines[j])) j++
  lines.splice(j, 0, '| ' + p.name + ' | ' + (p.coach_display_name || 'Coach') + ' |')
  return lines.join('\n')
}

// The program's own first lesson for each role ("The program and your role"), from its settings.
function pgProgramLessons(cat, p, out) {
  var spec = function (item) { var s = pgArr(out.specifics).filter(function (x) { return x.program === p.key && x.item === item })[0]; return s ? String(s.value) : '' }
  var firsts = pgArr(cat.blocks).filter(function (b) { return b.type === 'lesson' && /\.program$/.test(String(pgJson(b.meta, {}).lesson_id || '')) })
  var coach = p.coach_display_name || 'Coach'
  var gets = ['Consumption transfer', 'Grant'].map(function (k) { var v = spec(k); return v && !/^Not set$/.test(v) ? k + ': ' + v.replace(/\s*\*\*[^*]+\*\*[^]*$/, '') : '' }).filter(Boolean)
  var grad = spec('Graduation').replace(/\s*\*\*[^*]+\*\*[^]*$/, '')
  return ['coach', 'enum'].map(function (role) {
    var base = firsts.filter(function (b) { return pgJson(b.meta, {}).role === role }).sort(pgByOrder)[0] || { order: 0 }
    var lines = ['Screen 1. What ' + p.name + ' is. ' + p.name + ' is a graduation program: it works with women in the poorest households until each can earn a steady living.']
    if (gets.length) lines.push('Screen 2. What each woman gets. ' + gets.join(' '))
    if (grad) lines.push('Screen 3. How she graduates. ' + grad)
    lines.push('Screen ' + (lines.length + 1) + '. Your role. ' + (role === 'coach'
      ? 'You are the ' + coach.toLowerCase() + '. The lessons that follow teach your work in the order it happens.'
      : 'You are the enumerator: you run the surveys and the graduation assessment. The lessons that follow teach them.'))
    lines.push('Review note: generated from this program\'s settings (its PDD section 5). Dimagi writes the final text before a build (S11).')
    return { key: 'lesson.' + role + '.program@' + p.key, type: 'lesson', title: 'The program and your role', summary: '', body: lines.join('\n\n'),
      used_by: [], program: p.key, revision_of: '', status: 'generated', source: 'Generated from the program\'s settings', order: (Number(base.order) || 0) - 0.5,
      meta: { lesson_id: role + '.program', role: role, role_label: role === 'coach' ? coach : 'Enumerator', tags: p.name, preface: '' } }
  })
}

// Project the catalogue onto the document layout the generators read, as `programKey` sees it.
function pgDocLib(cat, programKey) {
  cat = pgResolve(cat, programKey)
  // a component with no code prints no module of its own (Escalation and referral, Learn)
  var comps = pgArr(cat.components).filter(function (c) { return c.code })
  var compByKey = pgKeyed(comps)
  var blockByKey = pgKeyed(cat.blocks)
  var choiceByKey = pgKeyed(cat.choices)
  var programs = pgArr(cat.programs)
  var progByKey = pgKeyed(programs)
  var body = function (k) { return blockByKey[k] ? blockByKey[k].body : '' }
  var lib = {}
  // module names: a program made in the builder uses the names the builder shows (Sophie's 15 Dec list,
  // components.name); the imported originals and her revisions keep their PDDs' names (pdd_name)
  var builderMade = pgIsBuilderMade(progByKey[programKey])
  lib.modules = comps.map(function (c) { return { code: c.code, name: builderMade ? c.name : (c.pdd_name || c.name), order: c.library_order, intro: c.intro || '' } })
  lib.module_renames = builderMade ? comps.filter(function (c) { return c.pdd_name && c.pdd_name !== c.name }).map(function (c) { return [c.pdd_name, c.name] }) : []
  lib.options = pgArr(cat.variants).filter(function (v) { return compByKey[v.component] }).map(function (v) {
    return {
      option_id: v.key, module: (compByKey[v.component] || {}).code, name: v.name, id_note: v.id_note || '',
      not_used_label: v.not_used_label || '', order: v.order,
      segments: pgArr(pgJson(v.sections, [])).map(function (s) {
        return { key: s.key, label: s.label, text: s.text != null ? s.text : body(s.block) }
      }),
    }
  })
  var pcs = pgArr(cat.program_components)
  var setBy = {}
  pcs.forEach(function (pc) { Object.keys(pgJson(pc.values, {})).forEach(function (k) { setBy[pc.program + '|' + k] = true }) })
  lib.setting_defs = pgArr(cat.choices).filter(function (c) { return !c.only_if_set || (programKey && setBy[programKey + '|' + c.key]) })
    .map(function (c) { return { key: c.key, option: c.variant, form: c.table, name: c.label, allowed_values: c.allowed_values, order: c.order } })
  lib.library_texts = pgArr(cat.doc_texts)
  lib.programs = programs
  lib.program_choices = pcs.map(function (pc) {
    return { program: pc.program, module: (compByKey[pc.component] || {}).code, option: pc.enabled ? (pc.variant || '') : '',
      table_label: pc.table_label || '', intro: pc.intro || '' }
  })
  lib.program_settings = []
  pcs.forEach(function (pc) {
    var vals = pgJson(pc.values, {})
    Object.keys(vals).forEach(function (k) {
      lib.program_settings.push({ program: pc.program, setting: k, value: pgValueText(choiceByKey[k], vals[k], progByKey[pc.program]) })
    })
  })
  lib.program_texts = pgArr(cat.program_overrides)
  lib.scripts = pgArr(cat.blocks).filter(function (b) { return b.type === 'script' && !b.revision_of }).map(function (b) {
    var m = pgJson(b.meta, {})
    return { key: m.script_key, program: b.program || '', heading: b.title, text: b.body, programs: m.programs || '' }
  })
  lib.lessons = pgEffectiveBlocks(cat, 'lesson', programKey).map(function (b) {
    var m = pgJson(b.meta, {})
    return { lesson_id: m.lesson_id, program: b.program || '', role: m.role, role_label: m.role_label, title: b.title,
      tags: m.tags, text: b.body, preface: m.preface || '', order: b.order }
  })
  lib.sessions = []
  programs.forEach(function (p) {
    pgArr(cat.blocks).filter(function (b) {
      var m = pgJson(b.meta, {}); return (b.type === 'coaching_session' || b.type === 'curriculum_intro') && m.curriculum === (p.curriculum || p.key)
    }).forEach(function (b) {
      var m = pgJson(b.meta, {})
      lib.sessions.push({ program: p.key, order: b.order, kind: m.kind, number: m.number, title: b.type === 'curriculum_intro' ? '' : b.title, text: b.body })
    })
  })
  lib.standards = pgEffectiveBlocks(cat, 'standard', programKey).map(function (b) {
    var m = pgJson(b.meta, {}); return { code: m.code, title: m.title, text: b.body, order: b.order }
  })
  lib.shared_sections = pgEffectiveBlocks(cat, 'shared_section', programKey).map(function (b) {
    var m = pgJson(b.meta, {}); return { code: m.code, title: m.title, text: b.body, order: b.order }
  })
  ;['criteria', 'script_uses', 'program_lessons', 'specifics'].forEach(function (c) { lib[c] = pgArr(cat[c]) })
  return lib
}

function pgFirstSentence(text) {
  var s = String(text || '').replace(/^What it does\.\s*/, '').split('\n')[0]
  var m = s.match(/^(.+?[.!?])(\s|$)/)
  return m ? m[1] : s
}

// ---- One program, as plain records ---------------------------------------------------------------
function pgProgram(cat, programKey) {
  var p = pgArr(cat.programs).filter(function (x) { return x.key === programKey })[0]
  if (!p) throw new Error('No program "' + programKey + '" in the library.')
  return p
}
function pgFamilyOf(p) { return String(p.based_on || p.key).split('-')[0] }

// Everything still to decide for a program: open questions that concern it, reconstructed content
// it uses, placeholder values, section 5 placeholders, and changes that could not be applied.
function pgUndecided(cat, programKey) {
  cat = pgResolve(cat, programKey)
  var p = pgProgram(cat, programKey)
  var out = []
  pgArr(cat.open_questions).slice().sort(pgByOrder).forEach(function (q) {
    var progs = pgArr(pgJson(q.programs, []))
    var family = pgArr(p.__wording)
    if (q.status !== 'settled' && (progs.indexOf(programKey) >= 0 || progs.indexOf(p.based_on) >= 0 || family.some(function (f) { return progs.indexOf(f) >= 0 }))) {
      out.push({ kind: 'open-question', key: q.key, title: q.title, components: pgJson(q.components, []), blocks: pgJson(q.blocks, []) })
    }
  })
  var revs = pgJson(p.block_revisions, {})
  pgArr(cat.blocks).forEach(function (b) {
    var mine = (b.program === programKey) || Object.keys(revs).some(function (f) { return revs[f] === b.key })
    if (mine && /^reconstructed/.test(String(b.status || ''))) {
      out.push({ kind: 'reconstructed', key: b.key, title: b.title + ': reconstructed, confirm with Sophie', detail: b.source || '' })
    }
  })
  var choiceByKey = pgKeyed(cat.choices)
  pgArr(cat.program_components).filter(function (pc) { return pc.program === programKey && pc.enabled }).forEach(function (pc) {
    var vals = pgJson(pc.values, {})
    Object.keys(vals).forEach(function (k) {
      var t = pgValueText(choiceByKey[k], vals[k], p)
      if (PG_PLACEHOLDER_RE.test(t)) out.push({ kind: 'placeholder', key: k, title: ((choiceByKey[k] || {}).label || k) + ': ' + t })
    })
  })
  pgArr(cat.specifics).filter(function (s) { return s.program === programKey && PG_PLACEHOLDER_RE.test(String(s.value)) })
    .forEach(function (s) { out.push({ kind: 'placeholder', key: 'specifics:' + s.item, title: s.item }) })
  pgArr(cat.program_changes).filter(function (c) { return c.program === programKey && c.result === 'skipped' })
    .forEach(function (c) { out.push({ kind: 'not-applied', key: c.delta_id, title: c.delta_id + ' was not applied', detail: c.reason }) })
  return out
}

// ---- The one-page plain-language summary ---------------------------------------------------------
// It leads with what the program is (who works with whom, what she receives and when, its components),
// then the graduation rule, what is still to decide, and last where this version comes from.
var PG_SUMMARY_TERMS = ['Consumption transfer', 'Grant', 'Graduation']
function generateSummary(cat, programKey) {
  cat = pgResolve(cat, programKey)
  if (!pgIsCatalogue(cat)) throw new Error('generateSummary needs the component catalogue.')
  var p = pgProgram(cat, programKey)
  var comps = pgArr(cat.components).slice().sort(function (a, b) { return a.library_order - b.library_order })
  var vars = pgKeyed(cat.variants)
  var pcs = {}; pgArr(cat.program_components).filter(function (c) { return c.program === programKey }).forEach(function (c) { pcs[c.component] = c })
  var on = comps.filter(function (c) { return pcs[c.key] && pcs[c.key].enabled && pcs[c.key].variant })
  var coach = String(p.coach_display_name || 'coach').toLowerCase()
  var phases = pgArr(cat.phases).slice().sort(pgByOrder)
  var out = ['# ' + p.name + ' ' + (p.version || '') + ' at a glance']
  out.push(p.name + ' is a graduation program. A ' + coach + ' works with each woman; an independent enumerator runs the surveys. It uses '
    + on.length + ' of the ' + comps.length + ' components in the PovGrad library, in ' + phases.length + ' phases: '
    + phases.map(function (ph) { return ph.name.charAt(0).toLowerCase() + ph.name.slice(1) }).join('; ') + '.')
  var terms = pgArr(cat.specifics).filter(function (s) { return s.program === programKey && PG_SUMMARY_TERMS.indexOf(s.item) >= 0 && !/^placeholder/i.test(String(s.value)) })
    .sort(function (a, b) { return PG_SUMMARY_TERMS.indexOf(a.item) - PG_SUMMARY_TERMS.indexOf(b.item) })
  if (terms.length) {
    out.push('## What she receives and when')
    out.push(terms.map(function (s) { return '- **' + s.item + ':** ' + String(s.value).replace(/\s*\*\*(Changed|Added|Removed) since[^]*$/, '').trim() }).join('\n'))
  }
  phases.forEach(function (ph) {
    var mine = comps.filter(function (c) { return c.phase === ph.key }).sort(pgByOrder)
    var lines = mine.filter(function (c) { return on.indexOf(c) >= 0 }).map(function (c) {
      var v = vars[pcs[c.key].variant] || {}
      return '- **' + c.name + '** (' + (v.name || pcs[c.key].variant) + '): ' + c.purpose
    })
    var off = mine.filter(function (c) { return on.indexOf(c) < 0 }).map(function (c) { return c.name })
    out.push('## ' + ph.name)
    if (lines.length) out.push(lines.join('\n'))
    if (off.length) out.push('Not used: ' + off.join(', ') + '.')
  })
  var crit = pgArr(cat.criteria).filter(function (c) { return c.program === programKey }).sort(function (a, b) { return a.number - b.number })
  if (crit.length) {
    var gradPc = pcs.graduation || {}
    var vals = pgJson(gradPc.values, {})
    var ruleKey = Object.keys(vals).filter(function (k) { return /\/rule$/.test(k) })[0]
    out.push('## Graduation')
    out.push('A woman graduates when she meets ' + (ruleKey ? pgValueText(null, vals[ruleKey]) : 'the program\'s rule') + ', measured by the enumerator:')
    out.push(crit.map(function (c) {
      return '- ' + String(c.criterion).replace(/\s*\(required\)\s*/i, '').replace(/\s*\*\*(Changed|Added|Removed) since.*$/, '') + (c.required ? ' (required)' : '')
    }).join('\n'))
  }
  var und = pgUndecided(cat, programKey)
  var blockByKey = pgKeyed(cat.blocks)
  if (und.length) {
    out.push('## Still to decide')
    var groups = [['open-question', 'Open questions'], ['reconstructed', 'Wording to confirm with Sophie Feintuch'], ['placeholder', 'Placeholders to set before launch'], ['not-applied', 'Changes not applied']]
    groups.forEach(function (g) {
      var items = und.filter(function (u) { return u.kind === g[0] })
      if (!items.length) return
      var words = items.map(function (u) {
        if (u.kind === 'open-question') return u.title.replace(/[.:\s]+$/, '')
        if (u.kind === 'reconstructed') return (blockByKey[u.key] || {}).title || u.key
        if (u.kind === 'not-applied') return u.key
        return u.title.replace(/:.*$/, '')
      })
      // a program made in the builder lists them one per line; the others keep their one-sentence run
      if (pgIsBuilderMade(p)) out.push('**' + g[1] + '** (' + items.length + '):', words.map(function (w) { return '- ' + w }).join('\n'))
      else out.push('**' + g[1] + '** (' + items.length + '): ' + words.join('; ') + '.')
    })
  }
  var changes = pgArr(cat.program_changes).filter(function (c) { return c.program === programKey })
  out.push('## Where this version comes from')
  if (p.based_on) {
    var base = pgArr(cat.programs).filter(function (x) { return x.key === p.based_on })[0] || {}
    var n = function (r) { return changes.filter(function (c) { return c.result === r }).length }
    out.push((base.name || p.based_on) + ' ' + (base.version || '') + ' with Sophie Feintuch\'s changes since then: ' + n('applied') + ' applied, '
      + n('reconstructed') + ' rebuilt from her emails (to confirm with her) and ' + n('skipped') + ' not applied. The design doc marks each change where it lands.')
  } else if (pgIsImportedOriginal(p)) {
    out.push('Imported from the PovGrad option spec library v2' + (p.generated ? ' as generated on ' + p.generated : '') + '.')
  } else if (p.copied_from) {
    var from = pgArr(cat.programs).filter(function (x) { return x.key === p.copied_from })[0] || {}
    out.push('Started from ' + ((from.name || p.copied_from) + ' ' + (from.version || '')).trim() + '.')
  } else {
    var fam = pgArr(cat.programs).filter(function (x) { return x.key === pgArr(p.__wording)[0] })[0]
    out.push('Started from scratch in the PovGrad library: the components, options and settings chosen here, with the library\'s rules for everything else'
      + (fam ? ' (where the latest programs word a thing differently, ' + fam.name + '\'s wording, from its focus)' : '')
      + '. Wording from Sophie Feintuch\'s 10 Dec changes is not yet confirmed by her.')
  }
  return pgFinish(out.join('\n\n') + '\n', p)
}

// ---- program.json: the machine-readable build input ------------------------------------------------
function buildProgramJson(cat, programKey, opts) {
  opts = opts || {}
  cat = pgResolve(cat, programKey)
  var p = pgProgram(cat, programKey)
  var doc = pgDocLib(cat, programKey)
  var choices = pgArr(cat.choices)
  var choiceByKey = pgKeyed(choices)
  var vars = pgKeyed(cat.variants)
  var blocksUsed = {}
  var use = function (k) { if (k) blocksUsed[k] = true }
  pgEffectiveBlocks(cat, 'standard', programKey).forEach(function (b) { use(b.key) })
  pgEffectiveBlocks(cat, 'shared_section', programKey).forEach(function (b) { use(b.key) })
  var pcs = pgArr(cat.program_components).filter(function (c) { return c.program === programKey })
  var components = pgArr(cat.components).slice().sort(function (a, b) { return a.library_order - b.library_order }).map(function (c) {
    var pc = pcs.filter(function (x) { return x.component === c.key })[0] || {}
    var v = pc.enabled && pc.variant ? vars[pc.variant] : null
    var vals = pgJson(pc.values, {})
    if (v) {
      pgArr(pgJson(v.sections, [])).forEach(function (s) { use(s.block) })
      pgArr(cat.blocks).filter(function (b) { return b.type === 'instrument' && pgArr(pgJson(b.used_by, [])).indexOf(v.key) >= 0 }).forEach(function (b) { use(b.key) })
    }
    var others = pgArr(cat.variants).filter(function (x) { return x.component === c.key && (!v || x.key !== v.key) }).sort(pgByOrder)
      .map(function (x) { return { key: x.key, name: x.not_used_label || x.name, forms: pgArr(pgJson(x.adds, {}).forms) } })
    return {
      key: c.key, name: c.name, phase: c.phase, enabled: !!v, pdd_module: !!c.code,
      variant: v ? { key: v.key, name: v.name, adds: pgVariantAdds(v) } : null,
      options_not_used: others,
      choices: v ? choices.filter(function (ch) { return ch.variant === v.key && (!ch.only_if_set || vals[ch.key]) }).sort(function (a, b) { return (a.table - b.table) || pgByOrder(a, b) })
        .map(function (ch) {
          var val = vals[ch.key]
          return { key: ch.key, label: ch.label, kind: ch.kind, unit: ch.unit || '', value: val ? (val.value === undefined ? null : val.value) : null,
            text: val ? pgValueText(ch, val, p) : '', set: !!val }
        }) : [],
    }
  })
  // scripts in the program's order, lessons it lists, its curriculum
  var ix = pgIndex(doc); var view = pgProgramView(ix, programKey)
  pgProgramScripts(ix, view).forEach(function (s) { use('script.' + s.key + (s.program ? '@' + s.program : '')) })
  pgArr(doc.program_lessons).filter(function (l) { return l.program === programKey && l.lesson }).forEach(function (l) {
    var hit = pgEffectiveBlocks(cat, 'lesson', programKey).filter(function (b) { return pgJson(b.meta, {}).lesson_id === l.lesson && (!b.program || b.program === (p.based_on || p.key)) })[0]
    if (hit) use(hit.key)
  })
  pgArr(cat.blocks).filter(function (b) { var m = pgJson(b.meta, {}); return (b.type === 'coaching_session' || b.type === 'curriculum_intro') && m.curriculum === (p.curriculum || p.key) })
    .forEach(function (b) { use(b.key) })
  var lessonRows = pgArr(doc.program_lessons).filter(function (l) { return l.program === programKey }).sort(function (a, b) { return a.role < b.role ? -1 : a.role > b.role ? 1 : pgByOrder(a, b) })
  var sessions = pgArr(cat.blocks).filter(function (b) { var m = pgJson(b.meta, {}); return b.type === 'coaching_session' && m.curriculum === (p.curriculum || p.key) }).sort(pgByOrder)
  return {
    format: 'povgrad-program/1',
    source: 'povgrad-library',
    library_version: opts.libraryVersion || '',
    program: { key: p.key, name: p.name, version: p.version || '', status: p.status || '', based_on: p.based_on || '',
      generated: p.generated || '', replaces: p.replaces || '', coach_role: p.coach_display_name || 'Coach', savings_group_name: p.group_display_name || '',
      block_revisions: pgJson(p.block_revisions, {}) },
    components: components,
    blocks: Object.keys(blocksUsed).sort(),
    criteria: pgArr(cat.criteria).filter(function (c) { return c.program === programKey }).sort(function (a, b) { return a.number - b.number })
      .map(function (c) { return { number: c.number, criterion: c.criterion, required: !!c.required, alone_only: !!c.alone_only } }),
    changes: pgArr(cat.program_changes).filter(function (c) { return c.program === programKey }).sort(pgByOrder)
      .map(function (c) { return { id: c.delta_id, result: c.result, change: c.change, target: c.target, location: c.location, source: c.source } }),
    undecided: pgUndecided(cat, programKey),
    // What a reader of program.json alone needs to check a build against the library (library 2.3.0).
    lessons: lessonRows.map(function (l) { return { role: l.role, order: Number(l.order), title: l.title, lesson: l.lesson || '' } }),
    curriculum: { title: p.curriculum_title || '', sessions: sessions.map(function (b) { var m = pgJson(b.meta, {}); return { kind: m.kind, number: m.number, title: b.title.replace(/^(Session|Financial education) \d+\.\s*/, '') } }) },
    standards: pgEffectiveBlocks(cat, 'standard', programKey).map(function (b) { var m = pgJson(b.meta, {}); return { code: m.code, title: m.title, locked: !!m.locked, decided: !!m.decided } }),
    shared_sections: pgEffectiveBlocks(cat, 'shared_section', programKey).map(function (b) { var m = pgJson(b.meta, {}); return { code: m.code, title: m.title } }),
    brace_words: pgBraceWords(cat, programKey),
    source_files: pgSourceFiles(cat, Object.keys(blocksUsed)),
  }
}

// The published files behind the instruments a program uses (an instrument block's meta.source_file:
// {drive_file_id, name, mime_type, published_by}). A [FIXED] instrument is digitised from its published file,
// and ACE checks the build against that file, not against the PDD's prose (pdd-to-deliver-app Step 4k), so
// the start-run payload names each one and ace-web copies it into the opp's inputs/ beside the documents.
function pgSourceFiles(cat, blockKeys) {
  var used = {}
  pgArr(blockKeys).forEach(function (k) { used[k] = true })
  return pgArr(cat.blocks).filter(function (b) { return b.type === 'instrument' && used[b.key] }).sort(pgByOrder)
    .map(function (b) { var f = pgJson(b.meta, {}).source_file; return f && f.drive_file_id ? { block: b.key, title: b.title, drive_file_id: String(f.drive_file_id), name: String(f.name || b.title), mime_type: String(f.mime_type || ''), published_by: String(f.published_by || '') } : null })
    .filter(Boolean)
}

// What a variant adds (forms, roles, payments, lessons), as program.json carries it.
function pgVariantAdds(v) {
  var a = pgJson(v.adds, {})
  return { forms: pgArr(a.forms), roles: pgArr(a.roles), payments: pgArr(a.payments), lessons: pgArr(a.lessons) }
}

// The {words} the program's PDD leaves for the build to fill ("Words in {braces} come from the
// Settings table"), each with the library record that supplies it, or null where no record names
// it. Bound only on literal evidence: a choice that prints the {word}, a choice label or a section 5
// item that contains the words, or the program's display names. Never guessed: null means ACE
// flags it and lists it, it does not fill it.
function pgBraceWords(cat, programKey) {
  cat = pgResolve(cat, programKey)
  var p = pgProgram(cat, programKey)
  var pdd = generatePdd(cat, programKey)
  var seen = {}
  var re = /(^|[^{])\{([a-z][a-z \-]{1,40})\}(?!\})/g
  var m
  while ((m = re.exec(pdd))) { if (m[2] !== 'braces') seen[m[2]] = true }
  var lc = function (x) { return String(x || '').toLowerCase() }
  var pcs = pgArr(cat.program_components).filter(function (c) { return c.program === programKey && c.enabled })
  var myVariants = pcs.map(function (c) { return c.variant })
  var choices = pgArr(cat.choices).filter(function (c) { return myVariants.indexOf(c.variant) >= 0 })
  var valueText = {}
  pcs.forEach(function (pc) { var vals = pgJson(pc.values, {}); Object.keys(vals).forEach(function (k) { valueText[k] = (vals[k] || {}).text || '' }) })
  var specifics = pgArr(cat.specifics).filter(function (s) { return s.program === programKey })
  return Object.keys(seen).sort().map(function (w) {
    if (w === 'coach') return { word: w, source: 'program.coach_display_name' }
    if (w === 'savings group' && p.group_display_name) return { word: w, source: 'program.group_display_name' }
    var c = choices.filter(function (ch) {
      return [ch.allowed_values, ch.typing_note, ch.help, valueText[ch.key]].some(function (t) { return lc(t).indexOf('{' + w + '}') >= 0 }) || lc(ch.label).indexOf(w) >= 0
    })[0]
    if (c) return { word: w, source: 'choice:' + c.key }
    var s = specifics.filter(function (x) { return lc(x.item).indexOf(w) >= 0 })[0]
    if (s) return { word: w, source: 'specifics:' + s.item }
    return { word: w, source: null }
  })
}

// ---- The build input pack: everything ACE needs for one program ------------------------------------
function buildInputPack(cat, programKey, opts) {
  opts = opts || {}
  cat = pgResolve(cat, programKey)
  var p = pgProgram(cat, programKey)
  var json = buildProgramJson(cat, programKey, opts)
  var pack = {
    program_summary: generateSummary(cat, programKey),
    pdd: generatePdd(cat, programKey),
    common: generateCommon(cat, programKey),
    learn: generateLearn(cat, programKey),
    curriculum: generateCurriculum(cat, programKey),
    program_json: json,
    undecided: json.undecided,
  }
  pack.documents = [
    { kind: 'pdd', title: (p.name + ' PDD ' + (p.version || '')).trim(), markdown: pack.pdd },
    { kind: 'common', title: 'PovGrad common build document', markdown: pack.common },
    { kind: 'summary', title: p.name + ' ' + (p.version || '') + ' at a glance', markdown: pack.program_summary },
    { kind: 'learn', title: 'PovGrad Learn lesson text', markdown: pack.learn },
  ]
  if (pack.curriculum.split('\n').filter(function (l) { return l.trim() }).length > 1) {
    pack.documents.push({ kind: 'curriculum', title: p.curriculum_title || (p.name + ' curriculum'), markdown: pack.curriculum })
  }
  pack.documents.push({ kind: 'program-json', title: p.name + ' ' + (p.version || '') + ' program.json', markdown: JSON.stringify(json, null, 2) + '\n' })
  return pack
}

// ---- The start-run payload (the `start-run` host event) ----------------------------------------
function buildStartRunPayload(cat, programKey, opts) {
  opts = opts || {}
  var p = pgProgram(cat, programKey)
  var pack = buildInputPack(cat, programKey, opts)
  return {
    program_id: opts.programId != null ? String(opts.programId) : p.key,
    program_name: p.name, program_version: p.version || '',
    library_version: opts.libraryVersion || '', documents: pack.documents,
    // The published files behind the program's instruments: ace-web copies each into the opp's inputs/.
    source_files: pack.program_json.source_files.map(function (f) { return { block: f.block, title: f.title, drive_file_id: f.drive_file_id, name: f.name } }),
  }
}

// ---- Copying a program ----------------------------------------------------------------------------
// The records a new program needs, copied from `fromKey`: its component configuration (on/off,
// variant, choice values), wording overrides, criteria, script status rows, lessons and section 5
// specifics. The new program record itself should carry copied_from = fromKey (scripts and the
// curriculum resolve through it) and the source's block_revisions and curriculum. Returns
// {collection: [records]} for the page (or a script) to create.
var PG_PROGRAM_COLLECTIONS = ['program_components', 'program_overrides', 'criteria', 'script_uses', 'program_lessons', 'specifics']
function planProgramCopy(cat, fromKey, to) {
  var out = {}
  PG_PROGRAM_COLLECTIONS.forEach(function (c) {
    out[c] = pgArr(cat[c]).filter(function (r) { return r.program === fromKey }).map(function (r) {
      var o = {}
      Object.keys(r).forEach(function (k) { if (['id', 'created_at', 'updated_at', 'created_by'].indexOf(k) < 0) o[k] = r[k] })
      o.program = to.key
      return JSON.parse(JSON.stringify(o))
    })
  })
  return out
}

// ---- The in-memory library the pages work with (DATA.md § loadLibrary) ------------------------------
// From the raw records: phases with their components, components with their variants, variants
// with their choices and blocks, programs with their component configuration; plus `byKey` maps.
function pgLibrary(records) {
  var r = records || {}
  var sorted = function (rows, f) { return pgArr(rows).slice().sort(f || pgByOrder) }
  var lib = {
    phases: sorted(r.phases).map(function (p) { return Object.assign({}, p, { components: [] }) }),
    components: sorted(r.components, function (a, b) { return a.library_order - b.library_order }).map(function (c) { return Object.assign({}, c, { variants: [] }) }),
    variants: sorted(r.variants).map(function (v) { return Object.assign({}, v, { sections: pgJson(v.sections, []), adds: pgJson(v.adds, {}), choices: [] }) }),
    choices: sorted(r.choices, function (a, b) { return (a.table - b.table) || pgByOrder(a, b) }).map(function (c) { return Object.assign({}, c, { options: pgJson(c.options, []) }) }),
    blocks: sorted(r.blocks).map(function (b) { return Object.assign({}, b, { used_by: pgJson(b.used_by, []), meta: pgJson(b.meta, {}) }) }),
    programs: pgArr(r.programs).map(function (p) { return Object.assign({}, p, { block_revisions: pgJson(p.block_revisions, {}), components: {} }) }),
    openQuestions: sorted(r.open_questions).map(function (q) { return Object.assign({}, q, { components: pgJson(q.components, []), blocks: pgJson(q.blocks, []), programs: pgJson(q.programs, []) }) }),
  }
  var byKey = {}
  ;['phases', 'components', 'variants', 'choices', 'blocks', 'programs', 'openQuestions'].forEach(function (k) { byKey[k] = pgKeyed(lib[k]) })
  lib.components.forEach(function (c) { if (byKey.phases[c.phase]) byKey.phases[c.phase].components.push(c.key) })
  lib.variants.forEach(function (v) { if (byKey.components[v.component]) byKey.components[v.component].variants.push(v.key) })
  lib.choices.forEach(function (c) { if (byKey.variants[c.variant]) byKey.variants[c.variant].choices.push(c.key) })
  pgArr(r.program_components).forEach(function (pc) {
    var p = byKey.programs[pc.program]
    if (p) p.components[pc.component] = Object.assign({}, pc, { values: pgJson(pc.values, {}) })
  })
  // a component a program never saved is off, or on when it is always on (as pgResolve reads it)
  lib.programs.forEach(function (p) {
    lib.components.forEach(function (c) {
      if (!p.components[c.key]) p.components[c.key] = { program: p.key, component: c.key, enabled: !!c.required, variant: c.variants[0] || '', values: {}, table_label: '', intro: '', note: '' }
    })
  })
  lib.byKey = byKey
  return lib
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

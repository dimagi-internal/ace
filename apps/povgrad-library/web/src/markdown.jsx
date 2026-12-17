// A small markdown renderer for the generated documents and the building blocks' bodies:
// headings (with ids for a table of contents), tables, lists (one level of nesting), block quotes,
// code fences, rules and paragraphs; inline **bold**, *italic*, ~~struck~~, `code`, [links](https://…)
// and {{tokens}}. "**Changed|Added|Removed since …:**" and "… in Sophie's 10 Dec changes …" markers render as change
// pills, "[Removed: ~~…~~]" as a struck run with its own pill, a status tag ("[FIXED]", "[ACE]", "[SCRIPT NOT YET
// WRITTEN]") as a small badge, and a table cell that reads "To decide" or "Not set" as a neutral pill. A paragraph
// that opens with one of the library's section labels ("What it does.", "Form content.") shows the label as an
// eyebrow above its text, for every program (the markdown of a program made in the builder bolds it as well).
// The words stay the markdown's: a badge shows the tag's own words, in sentence case.
import { h } from 'preact'

export function slug(text, used) {
  let s = String(text).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'section'
  if (used) {
    let k = s; let i = 2
    while (used.has(k)) k = s + '-' + i++
    used.add(k)
    s = k
  }
  return s
}

function splitRow(l) {
  const cells = []; let cur = ''
  const s = l.trim().replace(/^\|/, '').replace(/\|$/, '')
  for (let k = 0; k < s.length; k++) {
    if (s[k] === '\\' && s[k + 1] === '|') { cur += '|'; k++; continue }
    if (s[k] === '|') { cells.push(cur.trim()); cur = ''; continue }
    cur += s[k]
  }
  cells.push(cur.trim())
  return cells
}

/** Markdown → [{type, …}] blocks, with heading ids. */
export function parseMarkdown(md) {
  const lines = String(md || '').replace(/\r\n/g, '\n').split('\n')
  const used = new Set()
  const blocks = []
  let i = 0
  const isList = (l) => /^\s*(?:[-*+] |\d+[.)] )/.test(l)
  while (i < lines.length) {
    const l = lines[i]
    if (!l.trim()) { i++; continue }
    const fence = l.match(/^```(\w*)/)
    if (fence) {
      const body = []; i++
      while (i < lines.length && !/^```/.test(lines[i])) body.push(lines[i++])
      i++
      blocks.push({ type: 'code', lang: fence[1], text: body.join('\n') }); continue
    }
    const hm = l.match(/^(#{1,6})\s+(.*)$/)
    if (hm) {
      const text = hm[2].replace(/\s+#+\s*$/, '')
      blocks.push({ type: 'heading', level: hm[1].length, text, id: slug(text.replace(/[*_~`]/g, ''), used) }); i++; continue
    }
    if (/^(\*\s*\*\s*\*|-{3,}|_{3,})\s*$/.test(l)) { blocks.push({ type: 'rule' }); i++; continue }
    if (/^\s*\|/.test(l)) {
      const rows = []
      while (i < lines.length && /^\s*\|/.test(lines[i])) {
        if (!/^\s*\|(\s*:?-{2,}:?\s*\|)+\s*$/.test(lines[i])) rows.push(splitRow(lines[i]))
        i++
      }
      blocks.push({ type: 'table', rows }); continue
    }
    if (/^>/.test(l)) {
      const body = []
      while (i < lines.length && /^>/.test(lines[i])) body.push(lines[i++].replace(/^>\s?/, ''))
      blocks.push({ type: 'quote', children: parseMarkdown(body.join('\n')) }); continue
    }
    if (isList(l)) {
      const ordered = /^\s*\d+[.)] /.test(l)
      const items = []
      const base = l.match(/^\s*/)[0].length
      while (i < lines.length && (isList(lines[i]) || (/^\s{2,}\S/.test(lines[i]) && items.length))) {
        const cur = lines[i]
        const indent = cur.match(/^\s*/)[0].length
        if (isList(cur) && indent <= base + 1) items.push({ text: cur.replace(/^\s*(?:[-*+] |\d+[.)] )/, ''), children: [] })
        else if (isList(cur)) items[items.length - 1].children.push(cur.replace(/^\s*(?:[-*+] |\d+[.)] )/, ''))
        else items[items.length - 1].text += ' ' + cur.trim()
        i++
      }
      blocks.push({ type: 'list', ordered, items }); continue
    }
    const para = [l]; i++
    while (i < lines.length && lines[i].trim() && !/^(#{1,6}\s|```|\s*\||>)/.test(lines[i]) && !isList(lines[i])) para.push(lines[i++])
    blocks.push({ type: 'para', text: para.join('\n') })
  }
  return blocks
}

/** The headings of a document, for a table of contents. */
export function outline(blocks, maxLevel = 3) {
  return blocks.filter((b) => b.type === 'heading' && b.level <= maxLevel).map((b) => ({ id: b.id, level: b.level, text: b.text.replace(/[*_~`]/g, '') }))
}

const INLINE = /(\[Removed: ~~[^~]+?~~\]|\*\*[^*]+?\*\*|~~[^~]+?~~|`[^`]+`|\[[^\]]+\]\([^)\s]+\)|\[[A-Z][A-Z0-9 —–-]{1,40}[A-Z]\]|\{\{[^}]+\}\}|(?<![\w*])\*[^*\s][^*]*?\*(?![\w*]))/g

// A change marker's text: "Changed since v0.6 [SH-1]:" or "Changed in Sophie's 10 Dec changes, not yet confirmed by her [SH-1]:".
const CHANGE = /^(Changed|Added|Removed) (since\b|in\b)/
// The library's section labels, as a paragraph opens with them (generator.js PG_LEAD_LABELS, the section ones).
const LEAD_LABELS = ['What it does.', 'Who and when.', 'Records.', 'Gates.', 'Payment and verification.', 'Settings.',
  'Shared sections included.', 'Form content.', 'Off-platform.', 'Learn.', 'Indicators.', 'Open questions.', 'Curriculum.',
  'Setup (off-platform, before launch).', 'Settings it reads.', 'Practice question.', 'Assessment bank.', 'Read aloud:',
  'Steps:', 'Goal:', 'Key messages:', 'Delivery:', 'Feedback:', 'Review note:']
const CELL_PILLS = /^(To decide|Not set)$/

// a tag's words in sentence case; an acronym ("ACE") keeps its capitals
function sentenceCase(t) { if (t.length <= 4 && !/\s/.test(t)) return t; const s = t.toLowerCase(); return s.charAt(0).toUpperCase() + s.slice(1) }
const TAG_TONE = { FIXED: 'fixed', ACE: 'ace' }
function tagBadge(tag, k) {
  const words = tag.slice(1, -1)
  const tone = TAG_TONE[words] || (/NOT YET|CONFIRM|RECONSTRUCTED|TO DO|TODO/.test(words) ? 'warn' : 'neutral')
  return h('span', { key: k, class: 'md-tag md-tag-' + tone, title: words }, sentenceCase(words))
}

/** The label a paragraph opens with, if it is one of the library's section labels: [label, rest]. */
export function leadLabel(text) {
  const t = String(text || '')
  for (const l of LEAD_LABELS) {
    if (t === l || t === '**' + l + '**') return [l, '']
    if (t.startsWith(l + ' ')) return [l, t.slice(l.length + 1)]
    if (t.startsWith('**' + l + '** ')) return [l, t.slice(l.length + 5)]
  }
  return null
}

export function inline(text, key = 0) {
  const parts = String(text == null ? '' : text).split(INLINE)
  const out = []
  parts.forEach((p, i) => {
    if (!p) return
    const k = key + '-' + i
    if (p.startsWith('[Removed: ~~') && p.endsWith('~~]')) {
      out.push(h('span', { key: k, class: 'md-removed' }, h('span', { class: 'md-change md-change-removed' }, 'Removed'), h('del', null, inline(p.slice(12, -3), k))))
    } else if (p.startsWith('**') && p.endsWith('**') && p.length > 4) {
      const t = p.slice(2, -2)
      if (CHANGE.test(t)) {
        const kind = t.split(' ')[0].toLowerCase()
        const m = t.replace(/:$/, '').match(/^(\S+) (.*?)(?: \[([^\]]+)\])?$/)
        out.push(h('span', { key: k, class: 'md-change-mark' },
          h('span', { class: 'md-change md-change-' + kind }, m[1]),
          h('span', { class: 'md-change-note' }, m[2] + (m[3] ? ' · ' + m[3] : ''))))
      } else out.push(h('strong', { key: k }, inline(t, k)))
    } else if (/^\[[A-Z][A-Z0-9 —–-]{1,40}[A-Z]\]$/.test(p)) out.push(tagBadge(p, k))
    else if (p.startsWith('~~') && p.endsWith('~~')) out.push(h('del', { key: k }, inline(p.slice(2, -2), k)))
    else if (p.startsWith('`') && p.endsWith('`')) out.push(h('code', { key: k }, p.slice(1, -1)))
    else if (p.startsWith('{{') && p.endsWith('}}')) out.push(h('span', { key: k, class: 'md-token', title: 'Filled in per program' }, p.slice(2, -2)))
    else if (p.startsWith('[')) {
      const m = p.match(/^\[([^\]]+)\]\(([^)\s]+)\)$/)
      const safe = m && /^https:\/\//.test(m[2])
      out.push(safe ? h('a', { key: k, href: m[2], target: '_blank', rel: 'noopener noreferrer' }, m[1]) : (m ? m[1] : p))
    } else if (p.startsWith('*') && p.endsWith('*') && p.length > 2) out.push(h('em', { key: k }, inline(p.slice(1, -1), k)))
    else {
      const lines = p.split('\n')
      lines.forEach((ln, j) => { if (j) out.push(h('br', { key: k + 'br' + j })); if (ln) out.push(ln) })
    }
  })
  return out
}

// A paragraph or list item that carries a change marker gets an accent bar.
const changed = (text) => /\*\*(Changed|Added|Removed) (since|in)\b|\[Removed: ~~/.test(text)

function cell(c, k) {
  return CELL_PILLS.test(c) ? h('span', { class: 'md-pill' }, c) : inline(c, k)
}

function para(text, i) {
  const lead = leadLabel(text)
  const cls = changed(text) ? 'md-changed' : /^(\*\*)?ID:/.test(text) ? 'md-meta' : undefined
  if (!lead) return h('p', { key: i, class: cls }, inline(text, i))
  return h('p', { key: i, class: 'md-lead' + (cls ? ' ' + cls : '') },
    h('span', { class: 'md-label' }, lead[0].replace(/[.:]$/, '')), lead[1] ? inline(lead[1], i) : null)
}

function renderBlock(b, i) {
  switch (b.type) {
    case 'heading': return h('h' + Math.min(b.level + 1, 6), { key: i, id: b.id, class: 'md-h md-h' + b.level }, inline(b.text, i))
    case 'rule': return h('hr', { key: i })
    case 'code': return h('pre', { key: i, class: 'md-pre' }, h('code', null, b.text))
    case 'quote': return h('blockquote', { key: i }, b.children.map(renderBlock))
    case 'table': {
      const [head, ...body] = b.rows
      return h('div', { key: i, class: 'md-table-wrap' }, h('table', { class: 'md-table' },
        head ? h('thead', null, h('tr', null, head.map((c, j) => h('th', { key: j }, inline(c, i + '-' + j))))) : null,
        h('tbody', null, body.map((r, ri) => h('tr', { key: ri }, r.map((c, j) => h('td', { key: j }, cell(c, i + '-' + ri + '-' + j))))))))
    }
    case 'list': return h(b.ordered ? 'ol' : 'ul', { key: i, class: b.ordered ? 'md-steps' : undefined }, b.items.map((it, j) => h('li', { key: j, class: changed(it.text) ? 'md-changed' : undefined }, inline(it.text, i + '-' + j),
      it.children.length ? h('ul', null, it.children.map((c, ci) => h('li', { key: ci }, inline(c, i + '-' + j + '-' + ci)))) : null)))
    default: return para(b.text, i)
  }
}

export function Markdown({ blocks, text, class: cls }) {
  const bs = blocks || parseMarkdown(text)
  return h('div', { class: 'md ' + (cls || '') }, bs.map(renderBlock))
}

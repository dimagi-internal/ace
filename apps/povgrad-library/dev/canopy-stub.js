/*
 * Dev harness for the PovGrad library bundle: a stand-in for canopy's injected client
 * (canopy-web apps/workspace_apps/bundle_client.js) so the UI runs and can be screenshot offline.
 *
 * Serve apps/povgrad-library/ over HTTP (scripts/povgrad-screens.ts does) and open
 *   dev/index.html?page=programs | program&program=<key>[&view=preview&doc=pdd] | library[&tab=components]
 * Options in the query string:
 *   role=viewer   read-only (default: editor)
 *   host=1        framed by a host: canopy.host.available, emits recorded
 *   pagesize=N    app.query returns at most N rows (exercises the page's split reads)
 *   delay=ms      latency of every call
 *   fail=act      every app.act and app.createMany rejects (error toasts)
 *   theme=dark    canopy's dark theme (the client sets <html class="dark">)
 *   standalone=1  not inside canopy: the app draws its own top bar and follows the system theme
 * Everything the page asks is recorded on window.__canopyCalls ({type, ...}).
 */
(function () {
  'use strict'
  var q = new URLSearchParams(location.search)
  // canopy injects window.CANOPY_DV before any page script, and its client sets <html class="dark"> from canopy's theme.
  if (q.get('standalone') !== '1') window.CANOPY_DV = { origins: [] }
  if (q.get('theme') === 'dark') document.documentElement.classList.add('dark')
  var page = q.get('page') || 'programs'
  document.addEventListener('DOMContentLoaded', function () { document.body.setAttribute('data-page', page) })
  var RESERVED = ['page', 'role', 'host', 'pagesize', 'delay', 'fail', 'theme', 'standalone', 'scratch']
  var params = {}
  q.forEach(function (v, k) { if (RESERVED.indexOf(k) < 0) params[k] = v })
  var role = q.get('role') || 'editor'
  var pageSize = Number(q.get('pagesize') || 2000)
  var delay = Number(q.get('delay') || 0)
  var COLLECTIONS = ['phases', 'components', 'variants', 'choices', 'blocks', 'doc_texts', 'programs', 'open_questions', 'import_flags', 'library_rules',
    'program_components', 'program_overrides', 'criteria', 'script_uses', 'program_lessons', 'specifics', 'program_changes']
  var store = {}
  var nextId = 1
  var calls = window.__canopyCalls = []
  var wait = function (v) { return new Promise(function (r) { setTimeout(function () { r(v) }, delay) }) }
  var clone = function (x) { return JSON.parse(JSON.stringify(x)) }
  var stamp = function (c, r) {
    var latest = /-v0[57]$/.test(r.program || r.key || '')
    var when = latest ? '2026-12-10T15:00:00.000Z' : '2026-11-18T12:00:00.000Z'
    return Object.assign({ id: nextId++, created_at: when, updated_at: when }, r)
  }

  function load() {
    return Promise.all(COLLECTIONS.map(function (c) {
      return fetch('../data/' + c + '.json').then(function (r) { return r.json() }).then(function (rows) { store[c] = rows.map(function (r) { return stamp(c, r) }) })
    })).then(function () { if (q.get('scratch')) addScratch() })
  }

  // &scratch=1: a program just made with New Program, From scratch (as planNewProgram writes it), named Scratch demo.
  function addScratch() {
    store.programs.push(stamp('programs', { key: 'scratch-demo', name: 'Scratch demo', display_name: 'Scratch demo', short_name: 'Scratch', version: 'v0.1',
      status: 'draft', published: false, generated: '', replaces: '', changed_on: '2026-12-16', prior_version: '', prior_apps: '', coach_display_name: 'Coach',
      group_display_name: '', curriculum_title: '', curriculum: '', copied_from: '', based_on: '', block_revisions: {}, summary: 'Scratch demo v0.1, started from scratch.', notes: '' }))
    store.components.forEach(function (c) {
      var v = store.variants.filter(function (x) { return x.component === c.key }).sort(function (a, b) { return a.order - b.order })[0]
      store.program_components.push(stamp('program_components', { program: 'scratch-demo', component: c.key, enabled: !!c.required, variant: v ? v.key : '', values: {}, table_label: '', intro: '', note: '' }))
    })
  }

  function matches(r, where) {
    return Object.keys(where || {}).every(function (k) {
      var v = where[k]
      return Array.isArray(v) ? v.indexOf(r[k]) >= 0 : r[k] === v
    })
  }

  var app = {
    key: 'povgrad-library', name: 'PovGrad content library', page: page, params: params,
    roles: role === 'viewer' ? ['viewer'] : ['editor', 'viewer'], dataModel: {}, draft: false,
    settings: { library_version: 'v2+2026-12-10', run_from_hint: '' },
    query: function (collection, opts) {
      opts = opts || {}
      calls.push({ type: 'query', collection: collection, opts: clone(opts) })
      var rows = (store[collection] || []).filter(function (r) { return matches(r, opts.where) })
      var order = opts.order || '-created_at'
      var desc = order.charAt(0) === '-'
      var f = order.replace(/^-/, '')
      rows = rows.slice().sort(function (a, b) { var x = a[f], y = b[f]; var c = x < y ? -1 : x > y ? 1 : (a.id - b.id); return desc ? -c : c })
      return wait(clone(rows.slice(0, Math.min(opts.limit || 100, pageSize))))
    },
    act: function (action, opts) {
      opts = opts || {}
      calls.push({ type: 'act', action: action, record: opts.record, input: clone(opts.input || {}) })
      if (q.get('fail') === 'act') return wait(null).then(function () { throw new Error('The action failed: the server did not answer') })
      if (role === 'viewer') return wait(null).then(function () { throw new Error("'" + action + "' needs the 'editor' role") })
      var m = action.match(/^(create|update|delete)_(.+)$/)
      if (!m) return Promise.reject(new Error('no action ' + action))
      var rows = store[m[2]] = store[m[2]] || []
      var now = new Date().toISOString()
      if (m[1] === 'create') { var rec = Object.assign({ id: nextId++, created_at: now, updated_at: now }, clone(opts.input)); rows.push(rec); return wait(clone(rec)) }
      var i = rows.findIndex(function (r) { return r.id === opts.record })
      if (i < 0) return Promise.reject(new Error('record ' + opts.record + ' not found'))
      if (m[1] === 'delete') { rows.splice(i, 1); return wait({ deleted: opts.record }) }
      rows[i] = Object.assign({}, rows[i], clone(opts.input), { updated_at: now })
      return wait(clone(rows[i]))
    },
    // canopy-web services.create_many: 1 to 200 rows of one create action, all or none
    createMany: function (action, inputs) {
      calls.push({ type: 'createMany', action: action, inputs: clone(inputs) })
      if (q.get('fail') === 'act') return wait(null).then(function () { throw new Error('row 1: the server did not answer. Nothing was saved') })
      if (role === 'viewer') return wait(null).then(function () { throw new Error("'" + action + "' needs the 'editor' role") })
      var m = action.match(/^create_(.+)$/)
      if (!m || !inputs.length || inputs.length > 200) return Promise.reject(new Error('give 1 to 200 rows of a create action'))
      var now = new Date().toISOString()
      var made = inputs.map(function (input) { return Object.assign({ id: nextId++, created_at: now, updated_at: now }, clone(input)) })
      store[m[1]] = (store[m[1]] || []).concat(made)
      return wait(clone(made))
    },
    go: function (p, ps) { canopy.open(p, ps) },
  }

  var canopy = window.canopy = {
    app: null,
    ready: null,
    open: function (target, ps) {
      calls.push({ type: 'open', page: target, params: ps })
      var u = new URLSearchParams()
      u.set('page', target)
      ;['role', 'host', 'pagesize', 'delay', 'fail', 'theme', 'standalone'].forEach(function (k) { if (q.get(k)) u.set(k, q.get(k)) })
      Object.keys(ps || {}).forEach(function (k) { if (ps[k] != null && ps[k] !== '') u.set(k, ps[k]) })
      location.search = u.toString()
      return Promise.resolve(null)
    },
    page: {
      setParams: function (ps) {
        calls.push({ type: 'params', params: ps })
        var u = new URLSearchParams()
        u.set('page', page)
        ;['role', 'host', 'pagesize', 'delay', 'fail', 'theme', 'standalone'].forEach(function (k) { if (q.get(k)) u.set(k, q.get(k)) })
        Object.keys(ps || {}).forEach(function (k) { u.set(k, ps[k]) })
        history.replaceState(null, '', '?' + u.toString())
        app.params = ps
        return Promise.resolve(ps)
      },
    },
    download: function (name, mime, data) {
      var size = typeof data === 'string' ? data.length : (data && data.byteLength) || 0
      calls.push({ type: 'download', name: name, mime: mime, size: size })
      return Promise.resolve({ name: name })
    },
    host: {
      get available() { return q.get('host') === '1' },
      emit: function (name, payload) {
        calls.push({ type: 'host-emit', name: name, payload: payload })
        if (q.get('host') !== '1') return Promise.reject(new Error('This page is not framed by a host site.'))
        return wait(null)
      },
    },
  }
  canopy.ready = load().then(function () {
    canopy.app = app
    return { app: app }
  })
})()

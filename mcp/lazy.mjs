#!/usr/bin/env node
/**
 * Starts an MCP server only when a session first calls one of its tools.
 *
 *   node mcp/lazy.mjs <path>/mcp/google-drive-server.ts     (the server's file, beside this one)
 *
 * Claude Code starts every server of every plugin at the start of every session, to learn its
 * tools. Most sessions never call them, and each server is about 60-140 MB (npx, tsx and the
 * server). This answers `initialize` and `tools/list` from what the server said last time, and
 * runs the real server at the first request it cannot answer. From then on it only passes
 * lines through.
 *
 * What the server said is kept per content of the server's code, so changed code is asked
 * again: the server starts, answers, and is stopped if nothing calls it. When a server that
 * was started for a call lists other tools than were kept, the client is told
 * (`notifications/tools/list_changed`).
 */
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const root = dirname(here)
const server = resolve(here, process.argv[2] ?? '')
/** A server started only to learn its tools is stopped after this long without a call. */
const UNUSED_MS = Number(process.env.MCP_LAZY_UNUSED_MS ?? 5000)
/** Each change to the code leaves a list behind; one written longer ago than this is removed. */
const KEEP_MS = 14 * 24 * 3600 * 1000
const INIT = 'lazy:initialize'
const LIST = 'lazy:tools'

const say = (message) => process.stdout.write(JSON.stringify(message) + '\n')
const answer = (id, result) => say({ jsonrpc: '2.0', id, result })

/**
 * One call per line, a line ending at "\n" alone. Not node:readline: it also breaks at U+2028 and
 * U+2029, which JSON leaves as they are inside a string, so a message holding one was lost.
 */
function eachLine(stream, take, ended = () => {}) {
  let rest = ''
  stream.setEncoding('utf8')
  stream.on('data', (chunk) => {
    if (!chunk.includes('\n')) { rest += chunk; return }
    const lines = (rest + chunk).split('\n')
    rest = lines.pop()
    lines.forEach(take)
  })
  stream.on('close', ended)
}

/** Everything the server is made of: its folder's code, the shared code beside it and the packages it is locked to. */
function codeHash() {
  const hash = createHash('sha256').update(basename(server))
  // The folders a server here imports from.
  for (const part of [here, ...['lib', 'src', 'scripts'].map((d) => join(root, d))].filter((p) => existsSync(p))) {
    const files = readdirSync(part, { recursive: true }).map(String)
      .filter((f) => /\.(ts|mts|js|mjs|json)$/.test(f) && !f.includes('node_modules')).sort()
    for (const f of files) hash.update(f).update(readFileSync(join(part, f)))
  }
  for (const f of ['package.json', 'package-lock.json']) {
    // A release changes only the version, which the lock file holds twice. A changed package still
    // counts: its `resolved` and `integrity` change with it.
    if (existsSync(join(root, f))) hash.update(readFileSync(join(root, f), 'utf8').replace(/"version": "[^"]*",?/g, ''))
  }
  return hash.digest('hex').slice(0, 24)
}

/** Claude Code can hand the variable over unsubstituted (lib/plugin-data-dir.ts); then it comes from the install path. */
function dataDir() {
  const given = process.env.CLAUDE_PLUGIN_DATA
  if (given && !given.includes('${')) return given
  const [, plugins, marketplace, plugin] = /^(.*[\\/]plugins)[\\/]cache[\\/]([^\\/]+)[\\/]([^\\/]+)[\\/]/.exec(here) ?? []
  return plugins ? join(plugins, 'data', `${plugin}-${marketplace}`) : join(homedir(), '.cache', 'mcp-lazy', basename(root))
}
const dir = join(dataDir(), 'mcp-tools')
let keptAt = null
let kept = null

function readKept(protocol) {
  try {
    keptAt = join(dir, `${basename(server).replace(/\W+/g, '-')}-${codeHash()}-${String(protocol).replace(/\W+/g, '-')}.json`)
    const found = JSON.parse(readFileSync(keptAt, 'utf8'))
    if (found.initialize && Array.isArray(found.tools?.tools)) return found
  } catch { /* nothing kept, or not readable: ask the server */ }
  return null
}

function keep(next) {
  kept = next
  try {
    mkdirSync(dir, { recursive: true })
    const tmp = `${keptAt}.${process.pid}`
    writeFileSync(tmp, JSON.stringify(next))
    renameSync(tmp, keptAt)
    const mine = `${basename(server).replace(/\W+/g, '-')}-`
    for (const f of readdirSync(dir).filter((f) => f.startsWith(mine))) {
      if (Date.now() - statSync(join(dir, f)).mtimeMs > KEEP_MS) rmSync(join(dir, f), { force: true })
    }
  } catch (e) {
    process.stderr.write(`lazy: could not keep the tools of ${basename(server)}: ${e.message}\n`)
  }
}

let child = null
let ready = false
let called = false // a request only the server can answer has come
let hello = null // the client's own initialize parameters
let unused = null
/** Lines for the server until it is ready, and the requests it owes an answer. */
let waiting = []
const owed = new Set()

function command() {
  try {
    return [process.execPath, ['--import', import.meta.resolve('tsx'), server]]
  } catch {
    return ['npx', ['tsx', server]] // its packages are not installed (yet)
  }
}

function start() {
  if (child) return
  const [bin, args] = command()
  const mine = (child = spawn(bin, args, { stdio: ['pipe', 'pipe', 'inherit'] }))
  mine.stdin.on('error', () => {}) // it ended: `exit` says so to whoever waits
  mine.on('error', (e) => ended(mine, e.message))
  mine.on('exit', (code, signal) => ended(mine, `it ended (${signal ?? code})`))
  eachLine(mine.stdout, (line) => fromServer(mine, line))
  const params = hello ?? { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'lazy', version: '1' } }
  mine.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: INIT, method: 'initialize', params }) + '\n')
}

function ended(who, why) {
  if (who !== child) return
  child = null
  ready = false
  waiting = []
  for (const id of owed) say({ jsonrpc: '2.0', id, error: { code: -32000, message: `${basename(server)}: ${why}` } })
  owed.clear()
  onListed = [] // whoever waited for the list was just told
}

let greeting = null
function fromServer(who, line) {
  if (who !== child) return
  if (ready) {
    // Passed on as it is; only the id is read, to know what is still owed.
    try {
      const m = JSON.parse(line)
      if (m.id === LIST) return listed(m)
      if (m.id !== undefined && !m.method) owed.delete(m.id)
    } catch { return } // not a message: a stray print would break the client
    process.stdout.write(line + '\n')
    return
  }
  let m
  try { m = JSON.parse(line) } catch { return }
  if (m.id === INIT) {
    if (m.error) return who.kill()
    greeting = m.result
    who.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n')
    who.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: LIST, method: 'tools/list' }) + '\n')
    ready = true
    for (const l of waiting) who.stdin.write(l + '\n')
    waiting = []
  }
}

/** What the server says it is and can do now. */
let onListed = []
function listed(m) {
  const before = kept
  if (m.result) {
    const next = { initialize: greeting, tools: m.result }
    if (JSON.stringify(next) !== JSON.stringify(before)) {
      keep(next)
      if (before && JSON.stringify(before.tools) !== JSON.stringify(next.tools)) {
        say({ jsonrpc: '2.0', method: 'notifications/tools/list_changed' })
      }
    }
  }
  for (const f of onListed) f(m)
  onListed = []
  if (!called) {
    unused = setTimeout(() => {
      const idle = child
      child = null
      ready = false
      idle?.kill()
    }, UNUSED_MS)
  }
}

function toServer(line, id) {
  called = true
  clearTimeout(unused)
  if (id !== undefined) owed.add(id)
  start()
  if (ready) child.stdin.write(line + '\n')
  else waiting.push(line)
}

/** Answers from what is kept; else once the server has said it. */
function fromKept(id, pick) {
  if (kept) return answer(id, pick(kept))
  owed.add(id)
  onListed.push((m) => {
    owed.delete(id)
    if (m.error) say({ jsonrpc: '2.0', id, error: m.error })
    else answer(id, pick(kept))
  })
  start()
}

eachLine(process.stdin, (line) => {
  let m
  try { m = JSON.parse(line) } catch { return }
  if (m.method === 'initialize') {
    hello = m.params
    kept = readKept(m.params?.protocolVersion)
    return fromKept(m.id, (k) => k.initialize)
  }
  if (m.method === 'notifications/initialized') return undefined // said to the server when it starts
  if (m.method === 'ping' && !ready) return answer(m.id, {})
  // Claude Code asks `server/discover` (a later protocol) first. Passed on, it started every server in every session.
  if (!hello && m.method && m.id !== undefined) {
    return say({ jsonrpc: '2.0', id: m.id, error: { code: -32601, message: 'Method not found' } })
  }
  if (m.method === 'tools/list' && !called && !m.params?.cursor) return fromKept(m.id, (k) => k.tools)
  if (m.id === undefined && !child) return undefined // a notification about nothing running
  return toServer(line, m.method ? m.id : undefined)
}, () => {
  child?.stdin.end()
  const last = child
  if (!last) process.exit(0)
  last.on('exit', () => process.exit(0))
  setTimeout(() => last.kill('SIGTERM'), 1000)
  setTimeout(() => { last.kill('SIGKILL'); process.exit(0) }, 3000)
})
for (const s of ['SIGTERM', 'SIGINT', 'SIGHUP']) process.on(s, () => { child?.kill(s); process.exit(0) })

/**
 * Can a Learn assessment's `user_score` ever reach Connect's `passing_score`?
 *
 * Why this exists (dimagi-internal/ace#3339). Connect's
 * `form_receiver/processor.py process_assessments` records
 * `passed = int(user_score) >= app.passing_score`. Nothing ties the two to one
 * scale: `passing_score` is set on the Connect `CommCareApp` row (0–100 by
 * ACE's convention), while `user_score` is whatever XPath the form's author
 * wrote. On the Kangaroo Care opportunity the production Get Certified form
 * sent `user_score = /data/post_test_score` — a raw count of correct answers,
 * max 10 — against `passing_score 80`. A worker scoring 10/10 was recorded
 * `failed`, and so was every other worker: Learn could never be passed.
 *
 * `pdd-to-learn-app` already REQUIRES `user_score` to be a 0–100 percentage,
 * and `scoring-arithmetic` checks the `* 100 div N` form — but only for forms
 * ACE built. An app ACE adapts (a partner's production app wired to an
 * opportunity) passes through neither. This helper reads the released form
 * XML, derives the maximum `user_score` can reach, and compares it to the gate.
 *
 * ## How the maximum is derived
 *
 * Interval arithmetic over the XPath subset scoring uses: numbers, `+ - * div`,
 * comparisons and `and`/`or` (each 0–1), `if()`, `int()`/`round()`/`floor()`/
 * `ceiling()`/`number()`, and refs to other binds, followed through their own
 * `calculate` (cycle-guarded). A ref to a node with no calculate is an INPUT
 * and has no known bound.
 *
 * One assumption, and only one: a ratio of unknown operands multiplied by 100
 * (`(a div b) * 100`, or `x * 100 div N` with `x` unknown) is read as a
 * percentage, max 100 — that is the shape every percentage score takes, and
 * it is reported as `basis: 'percentage'` so the caller can see it was
 * assumed rather than derived.
 *
 * Anything else it cannot bound — `count()`, `sum()`, a predicated path, an
 * input value — returns `null` / `unable`. **Unknown is never a pass.**
 */

import { DOMParser } from '@xmldom/xmldom';
import { type CheckOutcome, checked, unable, formatUnable } from './check-outcome.js';

export interface UserScoreMax {
  /** The `user_score` bind's nodeset. */
  nodeset: string;
  /** Its calculate expression, verbatim. */
  calculate: string;
  /** The highest value `user_score` can take. */
  max: number;
  /** `derived` = computed from the arithmetic; `percentage` = a ratio × 100 assumed ≤ 100. */
  basis: 'derived' | 'percentage';
}

export interface UserScoreScaleFinding {
  kind: 'unreachable-passing-score' | 'fractional-user-score';
  detail: string;
}

export type UserScoreScaleReport = CheckOutcome<
  UserScoreScaleFinding,
  { userScore: UserScoreMax; passingScore: number }
>;

// ---------------------------------------------------------------------------
// XPath subset: tokenizer + parser
// ---------------------------------------------------------------------------

type Node =
  | { t: 'num'; v: number }
  | { t: 'str' }
  | { t: 'path'; p: string; opaque: boolean }
  | { t: 'bin'; op: string; l: Node; r: Node }
  | { t: 'neg'; e: Node }
  | { t: 'fn'; name: string; args: Node[] };

type Tok = { k: 'num' | 'str' | 'path' | 'name' | 'op' | '(' | ')' | ','; v: string; opaque?: boolean };

function tokenize(s: string): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (/\s/.test(c)) { i++; continue; }
    if (c === '(' || c === ')' || c === ',') { out.push({ k: c, v: c }); i++; continue; }
    if (c === "'" || c === '"') {
      const j = s.indexOf(c, i + 1);
      if (j < 0) throw new Error('unterminated string');
      out.push({ k: 'str', v: s.slice(i + 1, j) });
      i = j + 1;
      continue;
    }
    const two = s.slice(i, i + 2);
    if (two === '!=' || two === '<=' || two === '>=') { out.push({ k: 'op', v: two }); i += 2; continue; }
    if ('+-*=<>'.includes(c)) { out.push({ k: 'op', v: c }); i++; continue; }
    if (/\d/.test(c) || (c === '.' && /\d/.test(s[i + 1] ?? ''))) {
      const m = /^\d*\.?\d+/.exec(s.slice(i))!;
      out.push({ k: 'num', v: m[0] });
      i += m[0].length;
      continue;
    }
    if (c === '/' || c === '.' || c === '#' || c === '@') {
      // A path, possibly carrying predicates — a predicated path is opaque.
      let j = i;
      let opaque = false;
      while (j < s.length) {
        const d = s[j];
        if (/[\w\-./:#@]/.test(d)) { j++; continue; }
        if (d === '[') {
          opaque = true;
          let depth = 0;
          for (; j < s.length; j++) {
            if (s[j] === '[') depth++;
            else if (s[j] === ']' && --depth === 0) { j++; break; }
          }
          continue;
        }
        break;
      }
      out.push({ k: 'path', v: s.slice(i, j), opaque });
      i = j;
      continue;
    }
    const m = /^[A-Za-z_][\w\-.:]*/.exec(s.slice(i));
    if (m) {
      const w = m[0];
      if (w === 'div' || w === 'mod' || w === 'and' || w === 'or') out.push({ k: 'op', v: w });
      else out.push({ k: 'name', v: w });
      i += w.length;
      continue;
    }
    throw new Error(`unexpected character ${c}`);
  }
  return out;
}

function parseExpr(src: string): Node {
  const toks = tokenize(src);
  let pos = 0;
  const peek = () => toks[pos];
  const isOp = (...ops: string[]) => peek()?.k === 'op' && ops.includes(peek()!.v);

  const level = (ops: string[], next: () => Node) => (): Node => {
    let l = next();
    while (isOp(...ops)) {
      const op = toks[pos++].v;
      l = { t: 'bin', op, l, r: next() };
    }
    return l;
  };
  const primary = (): Node => {
    const tk = toks[pos++];
    if (!tk) throw new Error('unexpected end');
    if (tk.k === 'num') return { t: 'num', v: Number(tk.v) };
    if (tk.k === 'str') return { t: 'str' };
    if (tk.k === 'path') return { t: 'path', p: tk.v, opaque: !!tk.opaque };
    if (tk.k === '(') {
      const e = or();
      if (toks[pos++]?.k !== ')') throw new Error('expected )');
      return e;
    }
    if (tk.k === 'name') {
      if (peek()?.k === '(') {
        pos++;
        const args: Node[] = [];
        if (peek()?.k !== ')') {
          args.push(or());
          while (peek()?.k === ',') { pos++; args.push(or()); }
        }
        if (toks[pos++]?.k !== ')') throw new Error('expected )');
        return { t: 'fn', name: tk.v, args };
      }
      return { t: 'path', p: tk.v, opaque: true }; // relative path
    }
    throw new Error(`unexpected token ${tk.v}`);
  };
  const unary = (): Node => {
    if (isOp('-')) { pos++; return { t: 'neg', e: unary() }; }
    return primary();
  };
  const mul = level(['*', 'div', 'mod'], unary);
  const add = level(['+', '-'], mul);
  const cmp = level(['=', '!=', '<', '<=', '>', '>='], add);
  const and = level(['and'], cmp);
  const or = level(['or'], and);

  const e = or();
  if (pos !== toks.length) throw new Error(`trailing token ${toks[pos].v}`);
  return e;
}

// ---------------------------------------------------------------------------
// Interval evaluation
// ---------------------------------------------------------------------------

interface Range { lo: number; hi: number; assumed: boolean }
const R = (lo: number, hi: number, assumed = false): Range => ({ lo, hi, assumed });
const BOOL = R(0, 1);

function corners(a: Range, b: Range, f: (x: number, y: number) => number): Range | null {
  const vs = [f(a.lo, b.lo), f(a.lo, b.hi), f(a.hi, b.lo), f(a.hi, b.hi)];
  if (vs.some((v) => !Number.isFinite(v))) return null;
  return R(Math.min(...vs), Math.max(...vs), a.assumed || b.assumed);
}

const isLit = (n: Node, v: number) => n.t === 'num' && n.v === v;

class Evaluator {
  private visiting = new Set<string>();
  constructor(private calcs: Map<string, string>) {}

  evalCalc(calculate: string): Range | null {
    let ast: Node;
    try {
      ast = parseExpr(calculate);
    } catch {
      return null;
    }
    return this.ev(ast);
  }

  /** The range of an already-parsed node (used by the whole-number check). */
  range(n: Node): Range | null {
    return this.ev(n);
  }

  private ev(n: Node): Range | null {
    switch (n.t) {
      case 'num': return R(n.v, n.v);
      case 'str': return null;
      case 'neg': {
        const e = this.ev(n.e);
        return e && R(-e.hi, -e.lo, e.assumed);
      }
      case 'path': {
        if (n.opaque) return null;
        const calc = this.calcs.get(n.p);
        if (calc === undefined || this.visiting.has(n.p)) return null; // an input, or a cycle
        this.visiting.add(n.p);
        try {
          return this.evalCalc(calc);
        } finally {
          this.visiting.delete(n.p);
        }
      }
      case 'fn': return this.fn(n.name, n.args);
      case 'bin': return this.bin(n);
    }
  }

  private fn(name: string, args: Node[]): Range | null {
    const one = () => (args.length === 1 ? this.ev(args[0]) : null);
    switch (name) {
      case 'true': return R(1, 1);
      case 'false': return R(0, 0);
      case 'not': case 'boolean': case 'selected': return BOOL;
      case 'number': return one();
      case 'int': case 'floor': { const a = one(); return a && R(Math.floor(a.lo), Math.floor(a.hi), a.assumed); }
      case 'ceiling': { const a = one(); return a && R(Math.ceil(a.lo), Math.ceil(a.hi), a.assumed); }
      case 'round': { const a = one(); return a && R(Math.round(a.lo), Math.round(a.hi), a.assumed); }
      case 'if': {
        if (args.length !== 3) return null;
        const a = this.ev(args[1]);
        const b = this.ev(args[2]);
        return a && b && R(Math.min(a.lo, b.lo), Math.max(a.hi, b.hi), a.assumed || b.assumed);
      }
      default: return null; // count(), sum(), string functions, … — not bounded here
    }
  }

  private bin(n: Extract<Node, { t: 'bin' }>): Range | null {
    if (['=', '!=', '<', '<=', '>', '>=', 'and', 'or'].includes(n.op)) return BOOL;
    const l = this.ev(n.l);
    const r = this.ev(n.r);
    if (n.op === '*') {
      // `(a div b) * 100` with an unbounded ratio — the percentage shape.
      if (isLit(n.r, 100) && !l && n.l.t === 'bin' && n.l.op === 'div') return R(0, 100, true);
      if (isLit(n.l, 100) && !r && n.r.t === 'bin' && n.r.op === 'div') return R(0, 100, true);
      return l && r ? corners(l, r, (x, y) => x * y) : null;
    }
    if (n.op === 'div') {
      // `x * 100 div N` with an unbounded `x` — the percentage shape.
      if (
        !l && n.l.t === 'bin' && n.l.op === '*' &&
        (isLit(n.l.l, 100) || isLit(n.l.r, 100)) && r && r.lo > 0
      ) return R(0, 100, true);
      if (!l || !r || (r.lo <= 0 && r.hi >= 0)) return null;
      return corners(l, r, (x, y) => x / y);
    }
    if (!l || !r) return null;
    if (n.op === '+') return R(l.lo + r.lo, l.hi + r.hi, l.assumed || r.assumed);
    if (n.op === '-') return R(l.lo - r.hi, l.hi - r.lo, l.assumed || r.assumed);
    return null; // mod
  }
}

// ---------------------------------------------------------------------------
// Whole-number check (Connect int()s user_score and rejects a decimal)
// ---------------------------------------------------------------------------

const INTEGER_FNS = new Set(['int', 'floor', 'round', 'ceiling']);

/**
 * A reason `user_score` sends a DECIMAL on some attempt, or `null` when none is
 * provable. Connect's `process_assessments` does `int(assessment_data["user_score"])`
 * on the submitted STRING, so "81.25" raises `ProcessingError("User score must be
 * an integer")` and the assessment is never recorded: the worker passes on the
 * phone and Connect still shows "Up next: assessment" (Kaduna Mentor Learn,
 * `kaduna-graduation/20261112-2119`, 2026-12-07: 16 items, `* 100 div 16`, every
 * pass but 16/16 fractional).
 *
 * Proves only the common shape: the expression (after following plain refs) is
 * NOT wrapped in int/floor/round/ceiling and is `… * 100 div N` or
 * `(… div N) * 100` with a literal N that does not divide 100, and whose
 * numerator can take a value k with k*100/N fractional. Anything else is `null`
 * (not proven fractional), never a claim that it is whole.
 */
export function fractionalUserScoreReason(
  calcs: Map<string, string>,
  calculate: string,
): string | null {
  let ast: Node;
  try {
    ast = parseExpr(calculate);
  } catch {
    return null;
  }
  const seen = new Set<string>();
  // Follow a bare ref chain (user_score = /data/score_pct = ...).
  while (ast.t === 'path' && !ast.opaque && calcs.has(ast.p) && !seen.has(ast.p)) {
    seen.add(ast.p);
    try {
      ast = parseExpr(calcs.get(ast.p)!);
    } catch {
      return null;
    }
  }
  if (ast.t === 'fn' && INTEGER_FNS.has(ast.name)) return null;
  if (ast.t !== 'bin') return null;
  const ev = new Evaluator(calcs);
  const fractionalFor = (numer: Node, n: number): string | null => {
    if (!Number.isInteger(n) || n <= 0 || 100 % n === 0) return null;
    // Numerator is `sum * 100` / `100 * sum`; find a reachable sum value k with k*100/n fractional.
    const sumNode =
      numer.t === 'bin' && numer.op === '*'
        ? isLit(numer.r, 100) ? numer.l : isLit(numer.l, 100) ? numer.r : null
        : null;
    if (!sumNode) return null;
    const r = ev.range(sumNode);
    if (!r) {
      // Unknown numerator: 1..n-1 out of n is the normal case for a quiz; still a finding.
      return `${(100 / n).toFixed(2)} per item over ${n} items`;
    }
    for (let k = Math.ceil(r.lo); k <= Math.floor(r.hi); k++) {
      if ((k * 100) % n !== 0) return `e.g. ${k} of ${n} gives ${((k * 100) / n).toFixed(2)}`;
    }
    return null;
  };
  if (ast.op === 'div' && ast.r.t === 'num') return fractionalFor(ast.l, ast.r.v);
  if (ast.op === '*') {
    const other = isLit(ast.r, 100) ? ast.l : isLit(ast.l, 100) ? ast.r : null;
    if (other && other.t === 'bin' && other.op === 'div' && other.r.t === 'num') {
      return fractionalFor({ t: 'bin', op: '*', l: other.l, r: { t: 'num', v: 100 } }, other.r.v);
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

function binds(xml: string): Map<string, string> {
  const doc = new DOMParser().parseFromString(xml, 'text/xml') as unknown as Document;
  const out = new Map<string, string>();
  for (const b of Array.from(doc.getElementsByTagName('bind'))) {
    const nodeset = b.getAttribute('nodeset');
    const calculate = b.getAttribute('calculate');
    if (nodeset && calculate) out.set(nodeset, calculate);
  }
  return out;
}

/** The `user_score` bind Connect reads — the one inside the assessment block if there is one. */
function userScoreBind(calcs: Map<string, string>): { nodeset: string; calculate: string } | undefined {
  const all = [...calcs].filter(([ns]) => /\/user_score$/.test(ns));
  const pick = all.find(([ns]) => /\/assessment\/user_score$/.test(ns)) ?? all[0];
  return pick && { nodeset: pick[0], calculate: pick[1] };
}

/**
 * The maximum `user_score` can reach on this form, or `null` when the form has
 * no `user_score` calculate or its maximum cannot be derived. `null` is "do
 * not know", never "fine".
 */
export function maxUserScore(formXml: string): UserScoreMax | null {
  const calcs = binds(formXml);
  const us = userScoreBind(calcs);
  if (!us) return null;
  const r = new Evaluator(calcs).evalCalc(us.calculate);
  if (!r) return null;
  return { ...us, max: r.hi, basis: r.assumed ? 'percentage' : 'derived' };
}

/**
 * BLOCKER when the form's reachable maximum `user_score` is below Connect's
 * `passing_score` — no worker can ever pass Learn. `unable` when the form has
 * no `user_score` or its maximum is not derivable; that is NOT a pass.
 */
export function checkUserScoreScale(formXml: string, passingScore: number): UserScoreScaleReport {
  const calcs = binds(formXml);
  const us = userScoreBind(calcs);
  if (!us) {
    return unable('the form has no user_score calculate bind — it is not the Connect assessment form');
  }
  const r = new Evaluator(calcs).evalCalc(us.calculate);
  if (!r) {
    return unable(
      `cannot derive the maximum of ${us.nodeset} = "${us.calculate}" — read it by hand and ` +
        `compare it with passing_score ${passingScore}`,
    );
  }
  const userScore: UserScoreMax = { ...us, max: r.hi, basis: r.assumed ? 'percentage' : 'derived' };
  const findings: UserScoreScaleFinding[] = [];
  if (userScore.max < passingScore) {
    findings.push({
      kind: 'unreachable-passing-score',
      detail:
        `${us.nodeset} = "${us.calculate}" can reach at most ${userScore.max}, but Connect's ` +
        `passing_score is ${passingScore} — Connect records passed = user_score >= passing_score, ` +
        `so NO worker can ever pass Learn (ace#3339). Fix one side: make user_score a 0–100 ` +
        `percentage and re-release, or set passing_score on the ${userScore.max}-point scale ` +
        `with connect_set_learn_passing_score (shared by every opp on this Learn app).`,
    });
  }
  const fractional = fractionalUserScoreReason(calcs, us.calculate);
  if (fractional) {
    findings.push({
      kind: 'fractional-user-score',
      detail:
        `${us.nodeset} = "${us.calculate}" sends a decimal on some attempts (${fractional}). ` +
        `Connect int()s the submitted user_score and rejects a decimal with "User score must be ` +
        `an integer", so that attempt's assessment is never recorded and the worker stays on ` +
        `"Up next: assessment" (ace#3565 fixed the generator; this catches apps built before it). ` +
        `Wrap it: floor((sum) * 100 div N), and re-release.`,
    });
  }
  return { ...checked(findings.length === 0, findings), userScore, passingScore };
}

export function formatUserScoreScaleReport(r: UserScoreScaleReport): string {
  if (r.status === 'unable') return formatUnable('user-score-scale', r.reason);
  const head =
    `user-score-scale: ${r.userScore.nodeset} max ${r.userScore.max} (${r.userScore.basis}) ` +
    `vs passing_score ${r.passingScore}`;
  if (r.ok) return `${head} — PASS`;
  return [head, ...r.findings.map((f) => `  [BLOCKER] ${f.detail}`)].join('\n');
}

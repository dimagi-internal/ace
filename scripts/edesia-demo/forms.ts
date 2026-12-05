/**
 * Driving a Formplayer form through connect-web's `connect_web_form_*` tools,
 * as the checked-out worker: navigate menus by label, answer what the caller
 * names, and work through Learn checks (whose constraints accept only the
 * right choice) by trying each choice in turn.
 *
 * The pure parts (`matchAnswer`, `nextRequired`, `findItem`) are unit-tested;
 * `FormSession` is the thin I/O wrapper around them.
 */
import type { LabsClient } from './clients.js';

export interface Choice { value: number; label: string }
export interface Question {
  ix: string;
  label: string;
  type: string;
  required?: boolean;
  answer?: unknown;
  choices?: Choice[];
  repeat?: boolean;
}
export interface Screen {
  screen: 'menu' | 'case_list' | 'form' | string;
  path?: string[];
  title?: string;
  items?: Array<{ select: string; label: string }>;
  rows?: Array<{ select: string; [k: string]: unknown }>;
  actions?: Array<{ select: string; label: string }>;
  session_id?: string;
  questions?: Question[];
  required_unanswered?: string[];
  repeats?: Array<{ ix: string; label?: string }>;
  [k: string]: unknown;
}

/** An answer rule: the first rule whose `match` hits a question's label answers it. */
export interface AnswerRule {
  /** Case-insensitive substring of the question label, or a RegExp. */
  match: string | RegExp;
  /** The answer, or a function of the question (e.g. pick a choice by label). */
  answer: unknown | ((q: Question) => unknown);
  /** Answer even when the question is optional (default: only required ones, plus any rule marked `always`). */
  always?: boolean;
}

/** Strip markdown emphasis and collapse whitespace, for matching labels. */
export function plainLabel(label: string): string {
  return label.replace(/[*_#`]/g, '').replace(/\s+/g, ' ').trim();
}

export function matchAnswer(q: Question, rules: AnswerRule[]): AnswerRule | undefined {
  const text = plainLabel(q.label ?? '');
  return rules.find((r) =>
    typeof r.match === 'string' ? text.toLowerCase().includes(r.match.toLowerCase()) : r.match.test(text),
  );
}

/** The 1-based value of the first choice whose label contains `needle` (case-insensitive). */
export function choiceByLabel(q: Question, needle: string | RegExp): number {
  const c = (q.choices ?? []).find((ch) =>
    typeof needle === 'string' ? plainLabel(ch.label).toLowerCase().includes(needle.toLowerCase()) : needle.test(plainLabel(ch.label)),
  );
  if (!c) {
    throw new Error(`no choice matching ${String(needle)} on "${plainLabel(q.label)}" (choices: ${(q.choices ?? []).map((x) => x.label).join(' | ')})`);
  }
  return c.value;
}

/** "You have scored 7 /10. …" → {score: 7, total: 10}. */
export function parseScore(label: string | undefined): { score: number; total: number } | null {
  const m = /scored\s+(\d+)\s*\/\s*(\d+)/i.exec(label ?? '');
  return m ? { score: Number(m[1]), total: Number(m[2]) } : null;
}

/** The menu item (or case-list action) whose label contains `label`. */
export function findItem(screen: Screen, label: string | RegExp): { select: string; label: string } {
  const pool = [...(screen.items ?? []), ...(screen.actions ?? [])];
  const hit = pool.find((i) => (typeof label === 'string' ? i.label.toLowerCase().includes(label.toLowerCase()) : label.test(i.label)));
  if (!hit) throw new Error(`no menu item "${String(label)}" on "${screen.title}" (have: ${pool.map((i) => i.label).join(' | ')})`);
  return hit;
}

export class FormError extends Error {}

/** HQ's receiver timing out or a gateway error: worth one more try. A form-level refusal is not. */
export function isTransientSubmitError(res: { message?: unknown; status?: unknown }): boolean {
  return /timeout|timed out|I\/O error|\b50[234]\b|connection reset/i.test(String(res.message ?? ''));
}

export class FormSession {
  questions = new Map<string, Question>();
  required: string[] = [];
  tried = new Map<string, Set<number>>();

  constructor(private labs: LabsClient, public sessionId: string, screen: Screen) {
    this.absorb(screen.questions ?? []);
    this.required = screen.required_unanswered ?? [];
  }

  private absorb(qs: Question[] | undefined) {
    for (const q of qs ?? []) this.questions.set(q.ix, q);
  }

  async answer(ix: string, answer: unknown): Promise<any> {
    const res = await this.labs.call('connect_web_form_answer', { session_id: this.sessionId, ix, answer });
    if (res.question) this.questions.set(res.question.ix, res.question);
    this.absorb(res.appeared);
    this.absorb(res.changed);
    for (const g of [...(res.gone ?? []), ...(res.went ?? [])]) this.questions.delete(typeof g === 'string' ? g : g.ix);
    if (Array.isArray(res.required_unanswered)) this.required = res.required_unanswered;
    return res;
  }

  /** Re-read the whole form (after a repeat add, or when the tracked state is in doubt). */
  async refresh(viaIx: string, value: unknown): Promise<void> {
    const res = await this.labs.call('connect_web_form_answer', { session_id: this.sessionId, ix: viaIx, answer: value, full_form: true });
    const form = res.form ?? res;
    if (Array.isArray(form.questions)) {
      this.questions = new Map();
      this.absorb(form.questions);
    }
    if (Array.isArray(form.required_unanswered)) this.required = form.required_unanswered;
  }

  /**
   * Answer every question a rule names (optional ones too when `always`), then
   * every required one still open: a rule's answer, else — for a select —
   * each choice in turn until the form's constraint accepts one.
   */
  async fill(rules: AnswerRule[], { maxSteps = 400 } = {}): Promise<void> {
    const done = new Set<string>();
    // Optional questions a rule asks for, in form order.
    for (const q of [...this.questions.values()]) {
      const rule = matchAnswer(q, rules);
      if (rule?.always && q.type !== 'label' && !done.has(q.ix)) {
        const value = typeof rule.answer === 'function' ? (rule.answer as (q: Question) => unknown)(q) : rule.answer;
        const res = await this.answer(q.ix, value);
        if (res.accepted === false) throw new FormError(`"${plainLabel(q.label)}" refused ${JSON.stringify(value)}: ${res.error}`);
        done.add(q.ix);
      }
    }
    for (let step = 0; step < maxSteps; step++) {
      // New optional questions a rule wants may have appeared.
      const optional = [...this.questions.values()].find((q) => !done.has(q.ix) && q.type !== 'label' && matchAnswer(q, rules)?.always);
      const ix = optional?.ix ?? this.required[0];
      if (!ix) return;
      const q = this.questions.get(ix);
      if (!q) throw new FormError(`required question ${ix} is not on the tracked form`);
      const rule = matchAnswer(q, rules);
      if (rule) {
        const value = typeof rule.answer === 'function' ? (rule.answer as (q: Question) => unknown)(q) : rule.answer;
        const res = await this.answer(ix, value);
        if (res.accepted === false) throw new FormError(`"${plainLabel(q.label)}" refused ${JSON.stringify(value)}: ${res.error}`);
        done.add(ix);
        continue;
      }
      if ((q.type === 'select' || q.type === 'multiselect') && q.choices?.length) {
        const tried = this.tried.get(ix) ?? new Set<number>();
        this.tried.set(ix, tried);
        const next = q.choices.find((c) => !tried.has(c.value));
        if (!next) throw new FormError(`no choice of "${plainLabel(q.label)}" was accepted`);
        tried.add(next.value);
        const res = await this.answer(ix, q.type === 'multiselect' ? [next.value] : next.value);
        if (res.accepted !== false) done.add(ix);
        continue;
      }
      throw new FormError(`no answer for required ${q.type} question "${plainLabel(q.label)}" (${ix})`);
    }
    throw new FormError('form did not finish within maxSteps');
  }

  /** The score the form shows now ("You have scored 7 /10"), or null when it shows none. */
  currentScore(): { score: number; total: number } | null {
    for (const q of this.questions.values()) {
      const s = parseScore(q.label);
      if (s) return s;
    }
    return null;
  }

  /**
   * An assessment whose questions are drawn at random from a pool and accept
   * any answer: for each question try the choices in turn and keep the one
   * that moves the form's own score up. Returns the final score.
   */
  async fillMaximizingScore(): Promise<{ score: number; total: number }> {
    const selects = [...this.questions.values()].filter((q) => q.type === 'select' && q.choices?.length);
    for (const q of selects) {
      const before = this.currentScore()?.score ?? 0;
      let kept = false;
      for (const c of q.choices!) {
        await this.answer(q.ix, c.value);
        if ((this.currentScore()?.score ?? 0) > before) { kept = true; break; }
      }
      if (!kept) throw new FormError(`no choice of "${plainLabel(q.label)}" raised the score`);
    }
    const final = this.currentScore();
    if (!final) throw new FormError('the assessment shows no score');
    return final;
  }

  /** The form's instance XML as Formplayer holds it now (never submits). */
  async instance(): Promise<string> {
    const r = await this.labs.call('connect_web_form_instance', { session_id: this.sessionId });
    if (typeof r.instance_xml !== 'string' || !r.instance_xml.includes('<')) throw new FormError(`no instance XML for session ${this.sessionId}`);
    return r.instance_xml;
  }

  /** Drop the connect-web form session without submitting it. */
  async discard(): Promise<void> {
    await this.labs.call('connect_web_form_discard', { session_id: this.sessionId });
  }

  /**
   * Submit, retrying when HQ's receiver timed out. A retry re-sends the same
   * form instance, which HQ files as a duplicate of one that did land, so it
   * never counts twice.
   */
  async submit(location?: string, attempts = 3): Promise<any> {
    for (let i = 1; ; i++) {
      const res = await this.labs.call('connect_web_form_submit', { session_id: this.sessionId, ...(location ? { location } : {}) });
      if (res.submitted) return res;
      if (i >= attempts || !isTransientSubmitError(res)) throw new FormError(`submit refused: ${JSON.stringify(res).slice(0, 800)}`);
      await new Promise((r) => setTimeout(r, 5000 * i));
    }
  }
}

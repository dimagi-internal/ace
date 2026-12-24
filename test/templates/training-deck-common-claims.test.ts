import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'fs';
import { join } from 'path';
import { parse as parseYaml } from 'yaml';
import { PROGRAM_SPECIFIC_POOL_ALIASES } from '../../lib/training-deck-frames';
import { repoPath } from '../helpers/repo';

/**
 * dimagi-internal/ace#2494. The common training-deck modules are included
 * VERBATIM into every deck, so a false line here ships to every FLW audience.
 *
 * - Connect has no per-opportunity chatbot/widget field (CCC-301; every run's
 *   5-ocs/ocs-setup_widget-handoff.md says "There is nothing to paste into
 *   Connect"), and the worker-facing support contract
 *   (skills/_training-template.md § Support channel, ace#1303) routes workers
 *   to a human coordinator, never to the OCS bot.
 * - The opportunity page's button is "Start" (spark-facilitator/20260925-1536,
 *   journey-learn/claim-opp-detail.png; connect-claim-opp.yaml taps btn_start).
 * - The PersonalID start frame's button is "Sign In / Register", not "Sign Up"
 *   (ace#2587, spark-facilitator/20261001-2208 deck slide 6). The authority is
 *   the newest Connect selector map's live-verified nav-drawer-sign-in entry.
 */
const ROOT = repoPath('templates/training-deck/_common');
const resources = readFileSync(join(ROOT, 'resources.yaml'), 'utf8');
const platform = readFileSync(join(ROOT, 'platform-setup.yaml'), 'utf8');

describe('common training-deck modules make no false worker-facing claims (ace#2494)', () => {
  it('does not tell workers the chatbot lives in the Connect app', () => {
    expect(resources).not.toMatch(/chatbot[^\n]*in the Connect app/i);
    expect(resources).not.toMatch(/use the chatbot/i);
  });

  it('routes worker help to the human contact', () => {
    expect(resources).toMatch(/\{\{LLO_CONTACT\}\}/);
  });

  it('names the Start button, not a Claim / Start Learning button', () => {
    expect(platform).not.toMatch(/Tap "Claim"/);
    expect(platform).not.toMatch(/"Start Learning"/);
    expect(platform).toMatch(/Tap "Start"/);
  });

  it('captions the PersonalID start frame with the live-verified drawer button text (ace#2587)', () => {
    const selDir = join(__dirname, '../../mcp/mobile/selectors');
    const ver = (f: string) => f.match(/connect-(\d+)\.(\d+)\.(\d+)\.yaml$/)!.slice(1).map(Number);
    const newest = readdirSync(selDir)
      .filter((f) => /^connect-\d+\.\d+\.\d+\.yaml$/.test(f))
      .sort((a, b) => {
        const [x, y] = [ver(a), ver(b)];
        return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
      })
      .pop()!;
    const map = readFileSync(join(selDir, newest), 'utf8');
    const entry = map.split(/\n  nav-drawer-sign-in:\n/)[1]?.split(/\n\n/)[0] ?? '';
    const label = entry.match(/text '([^']+)'/)?.[1];
    expect(label, `${newest} nav-drawer-sign-in should record the live button text`).toBeTruthy();
    const caption = platform.match(/image: "@personal-id-start", caption: "([^"]+)"/)?.[1];
    expect(caption).toBe(`Tap '${label}'`);
    expect(platform).not.toMatch(/Sign Up/);
  });

  it('captions connect-home with what the 2.64.0 pool frame shows (ace#3335, ace#3236)', () => {
    // Frame (Drive 10qyWv75HUkyE5stcmwdpNUX1m9KQkNGO, seen on
    // smallholder-seasonal/20261028-1636 and kaduna-graduation/20261105-1840):
    // "Last synced" bar, "In Progress" heading, cards with "Task ends on",
    // a progress circle, Resume / View Info. No name, profile, "New
    // Opportunities" or "My Opportunities". The composite spec's keep rules
    // for that frame are the in-repo record of its on-screen strings.
    const slide = platform.split(/\n  - id: /).find((s) => s.startsWith('connect-home\n'))!;
    const body = slide.split(/\n    body: \|\n/)[1];
    expect(body).toBeTruthy();
    expect(body).not.toMatch(/name and profile|New Opportunities|My Opportunities|menu icon/i);
    for (const shown of ['last synced', 'in progress', 'resume', 'view info']) {
      expect(body.toLowerCase()).toContain(shown);
    }
    const composite = readFileSync(join(ROOT, 'composites/connect-2.64.0.yaml'), 'utf8');
    const home = composite.split(/\n  connect-home:\n/)[1].split(/\n  [a-z-]+:\n/)[0];
    for (const kept of ['Last synced', 'In Progress', 'Resume', 'View Info']) expect(home).toContain(kept);
  });

  it('declares the claim-opp composite program-specific, and the binder honours exactly that list (ace#3236)', () => {
    // bednet-check-2-visit/20261018-0554: the 2.64.0 `claim-opp` composite
    // (Drive 1_ySIjXQJUyjeBhUHo7AF9PjDYYH1Jxet) keeps the source opportunity's
    // end date and delivery numbers as device pixels. A `keep` rule on one of
    // the ids below keeps ONE program's terms, so the frame must say so.
    const OPP_TERMS = [
      'tv_end_date',
      'connect_delivery_total_visits_text',
      'connect_delivery_days_text',
      'connect_delivery_max_daily_text',
    ];
    const dir = join(ROOT, 'composites');
    const declared = new Set<string>();
    for (const file of readdirSync(dir).filter((f) => f.endsWith('.yaml'))) {
      const doc = parseYaml(readFileSync(join(dir, file), 'utf8')) as {
        frames: Record<string, { keep: Array<{ id: string }>; program_specific?: string[] }>;
      };
      for (const [alias, frame] of Object.entries(doc.frames)) {
        const keptTerms = frame.keep.map((k) => k.id).filter((id) => OPP_TERMS.includes(id));
        expect([...(frame.program_specific ?? [])].sort(), `${file} ${alias}`).toEqual(expect.arrayContaining(keptTerms));
        for (const id of frame.program_specific ?? []) {
          expect(frame.keep.map((k) => k.id), `${file} ${alias}: program_specific names a kept id`).toContain(id);
        }
        if (frame.program_specific?.length) declared.add(alias);
      }
    }
    expect(declared.has('claim-opp')).toBe(true);
    // The same-screen fallbacks are real capture steps, not guesses.
    const recipe = readFileSync(join(__dirname, '../../mcp/mobile/recipes/static/connect-claim-opp.yaml'), 'utf8');
    for (const steps of PROGRAM_SPECIFIC_POOL_ALIASES.values()) {
      for (const step of steps) expect(recipe).toContain(`takeScreenshot: "${step}"`);
    }
    expect([...PROGRAM_SPECIFIC_POOL_ALIASES.keys()].sort()).toEqual([...declared].sort());
  });

  it("does not caption the claim-opp slide with an opportunity's delivery terms (ace#3236)", () => {
    const slide = platform.split(/\n  - id: /).find((s) => s.startsWith('claim-opportunity\n'))!;
    const body = slide.split(/\n    body: \|\n/)[1];
    expect(body).toBeTruthy();
    const prose = body.replace(/^\s*\d+\.\s/gm, '');
    expect(prose).not.toMatch(/\d/);
    expect(prose).not.toMatch(/maximum visits|days to complete|per day|complete project by/i);
  });

  it('does not promise an unverified sync indicator', () => {
    expect(platform).not.toMatch(/green check mark/i);
  });
});

/**
 * dimagi-internal/ace#2658. No LLO contact exists at Phase 6 (Phase 9 is first
 * LLO contact), so the generator's documented fallback IS the common path. The
 * template labelled the line "Your LLO Manager:" and the fallback was "your LLO
 * manager", so every pre-Phase-9 deck printed "Your LLO Manager: your LLO
 * manager" (spark-facilitator/20261004-1706 deck slide 50), and the generate
 * prompts said to leave a literal {{LLO_CONTACT}} instead.
 */
describe('the help contact renders as a real instruction on a pre-Phase-9 deck (ace#2658)', () => {
  const skill = readFileSync(join(__dirname, '../../skills/training-deck-generate/SKILL.md'), 'utf8');
  const prompts = ['connect-training-atomic', 'connect-training-fgd'].map((t) =>
    readFileSync(join(__dirname, `../../templates/training-deck/${t}/generate.prompt.md`), 'utf8'),
  );
  const fallback = skill.match(/`\{\{LLO_CONTACT\}\}` with the coordinator's name[\s\S]*?otherwise with\s+"([^"]+)"/)?.[1];

  it('documents one fallback value, shared by SKILL and both prompts', () => {
    expect(fallback).toBeTruthy();
    for (const p of prompts) expect(p).toContain(`otherwise with "${fallback}"`);
  });

  it('never tells the generator to leave the placeholder', () => {
    for (const p of prompts) expect(p).not.toMatch(/leave the placeholder\./);
  });

  it('substituting the fallback yields no tautology, no LLO jargon and no leftover token', () => {
    const rendered = resources.replaceAll('{{LLO_CONTACT}}', fallback!);
    const line = rendered.split('\n').find((l) => l.includes(fallback!))!;
    const [label, value] = line.replace(/^\s*-\s*/, '').split(/:\s*/, 2);
    expect(value.toLowerCase()).not.toContain(label.toLowerCase().replace(/^your\s+/, ''));
    const visible = rendered.split('\n').filter((l) => !/^\s*#/.test(l)).join('\n');
    expect(visible).not.toMatch(/\bLLO\b/);
    expect(rendered).not.toContain('{{LLO_CONTACT}}');
  });
});

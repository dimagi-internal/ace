/**
 * Apps reach the device through the Connect opportunity, never through
 * CommCare's "Enter Code" install tile (ace#3364).
 *
 * Observed on smallholder-seasonal/20261101-1504 (leased emulator): the
 * released Coach Deliver app, installed via "Enter Code" with the anonymous
 * `profile.ccpr?latest=release` URL, stopped on "Some of your application's
 * multimedia has not been installed" three times and was not installed; the
 * same build installed through the Connect opportunity on the same machine.
 * A media-free app installs through Enter Code fine, so the route is a trap
 * only for apps with images — which is most of what ACE builds.
 *
 * This pins two things:
 *   1. No static palette recipe taps the Enter Code tile (`enter_app_location`
 *      or its "Enter Code" text) — the Connect path stays the only install
 *      path the palette uses.
 *   2. The playbook and the Phase 6 capture skill both state the rule and
 *      cite the issue, so an ad-hoc install does not rediscover it.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { REPO_ROOT as ROOT } from '../helpers/repo';

const STATIC_DIR = join(ROOT, 'mcp/mobile/recipes/static');

/** Non-comment lines of a YAML file (Enter Code is named in comments on purpose). */
function stripYamlComments(text: string): string {
  return text
    .split('\n')
    .filter((l) => !/^\s*#/.test(l))
    .map((l) => l.replace(/\s+#.*$/, ''))
    .join('\n');
}

/** Lines of recipe YAML that would drive the Enter Code install tile. */
function findEnterCodeDrives(text: string): string[] {
  return stripYamlComments(text)
    .split('\n')
    .filter((l) => /enter_app_location|["']?Enter Code["']?\s*$/i.test(l));
}

describe('Enter Code install is media-free only; apps install via Connect (ace#3364)', () => {
  it('the detector fires on a recipe that taps the Enter Code tile (negative control)', () => {
    const bad = [
      'appId: org.commcare.dalvik',
      '---',
      '- tapOn:',
      '    id: "org.commcare.dalvik:id/enter_app_location"',
      '- tapOn: "Enter Code"',
    ].join('\n');
    expect(findEnterCodeDrives(bad)).toHaveLength(2);
    // ...and ignores the comments that legitimately describe the splash.
    expect(findEnterCodeDrives('# "GO TO CONNECT MENU", "Scan Application Barcode" and "Enter Code".')).toEqual([]);
  });

  it('no static palette recipe drives the Enter Code install tile', () => {
    const files = readdirSync(STATIC_DIR).filter((f) => f.endsWith('.yaml'));
    expect(files.length).toBeGreaterThan(0);
    const offenders = files.flatMap((f) =>
      findEnterCodeDrives(readFileSync(join(STATIC_DIR, f), 'utf8')).map((l) => `${f}: ${l.trim()}`),
    );
    expect(offenders).toEqual([]);
  });

  it('the mobile playbook states the rule with the evidence', () => {
    const doc = readFileSync(join(ROOT, 'playbook/integrations/mobile-integration.md'), 'utf8');
    expect(doc).toContain('ace#3364');
    expect(doc).toMatch(/Enter Code is for media-free apps only/);
    expect(doc).toContain('smallholder-seasonal/20261101-1504');
    expect(doc).toMatch(/multimedia has not been installed/);
    // The open question stays named as open, not papered over.
    expect(doc).toMatch(/NOT known/);
  });

  it('the Phase 6 capture skill names Connect as the install path', () => {
    const skill = readFileSync(join(ROOT, 'skills/app-screenshot-capture/SKILL.md'), 'utf8');
    expect(skill).toMatch(/Apps reach the device through Connect[^\n]*\n?[^\n]*ace#3364/);
    expect(skill).toContain('connect-claim-opp.yaml');
    expect(skill).toMatch(/media-FREE route only/);
  });
});

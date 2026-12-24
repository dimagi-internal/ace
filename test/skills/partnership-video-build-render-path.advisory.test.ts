// partnership-video-build must be able to finish while the labs server render
// is broken (ace#3285, dimagi-internal/ace-web#927).
//
// First production run (eva/P17 Edesia, ACE/partnerships/edesia/runs/
// 20261023-1822): three server renders failed — `library:` refs never
// prefetched, library drive_ids are Drive shortcuts the server does not follow,
// and labs has no ELEVENLABS_API_KEY. The skill's 5-minute poll could never see
// ace-web's `appears_failed` (reported only after 8 minutes), it had no
// fallback, and its outro CTA pointed viewers at the prospect's own site.
// This pins the four behaviours that fixed it.

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { REPO_ROOT as ROOT } from '../helpers/repo';

const SKILL = readFileSync(join(ROOT, 'skills/partnership-video-build/SKILL.md'), 'utf8');
const ATOMS = readFileSync(join(ROOT, 'docs/atom-schemas.md'), 'utf8');

const section = (start: string, end: string) => {
  const i = SKILL.indexOf(start);
  expect(i, `missing section: ${start}`).toBeGreaterThan(-1);
  const j = SKILL.indexOf(end, i + start.length);
  return SKILL.slice(i, j === -1 ? undefined : j);
};

describe('partnership-video-build render path (ace#3285)', () => {
  it('polls at least 9 minutes and scans render-log for Cannot render / Error:', () => {
    const poll = section('8. **Poll', '8b. **');
    expect(poll).not.toMatch(/Poll up to 30 times/);
    expect(poll).toMatch(/at least 54 times at 10-second intervals \(≥ 9 minutes\)/);
    expect(poll).toContain('/render-log');
    expect(poll).toContain('`Cannot render`');
    expect(poll).toContain('`Error:`');
    expect(poll).toContain('appears_failed');
  });

  it('program_url is Connect\'s public site from CONNECT_BASE_URL, not the prospect\'s', () => {
    const fill = section('4. **Fill the skeleton', '5. **Validate');
    expect(fill).not.toMatch(/`program_url` from `prospect\.yaml`/);
    expect(fill).toContain('https://connect.dimagi.com');
    expect(fill).toContain('CONNECT_BASE_URL');
    // The URL is taken from an existing repo source, so pin that source too.
    const lib = readFileSync(join(ROOT, 'lib/clone-setup-checklist.ts'), 'utf8');
    expect(lib).toContain("export const CONNECT_BASE_URL = 'https://connect.dimagi.com';");
    const read = section('3. **Read the run artifacts', '4. **Fill');
    expect(read).not.toMatch(/`program_url` \(or site URL\)\./);
  });

  it('resolves library: refs and shortcuts to target gdrive ids before the POST', () => {
    const resolve = section('5b. **Resolve every clip ref', '6. **POST');
    expect(SKILL.indexOf('5b. **Resolve')).toBeLessThan(SKILL.indexOf('6. **POST the program'));
    expect(resolve).toContain('/videos/library/video');
    expect(resolve).toContain('drive_download_binary');
    expect(resolve).toContain('gdrive:<target id>.mp4');
    // The atom really does follow shortcuts — do not let the skill lean on a
    // behaviour the atom catalogue no longer documents.
    const dl = ATOMS.slice(ATOMS.indexOf('### `drive_download_binary`'));
    expect(dl.slice(0, 3000)).toContain('Resolves Drive shortcuts transparently');
  });

  it('documents the video-render-local fallback with ffmpeg and a loudness pass', () => {
    const fb = section('8b. **Local-render fallback', '9. **Construct');
    expect(fb).toContain('skills/video-render-local');
    expect(fb).toContain('--local-spec');
    expect(fb).toContain('ffmpeg');
    expect(fb).toContain('loudnorm');
    expect(fb).toContain('ELEVENLABS_API_KEY');
    expect(fb).toContain('drive_upload_binary');
    expect(readFileSync(join(ROOT, 'skills/video-render-local/SKILL.md'), 'utf8')).toContain('## Mode A');
    // A local render counts as completed in inline QA.
    expect(SKILL).toMatch(/`render_completed`.*render_path: local/);
  });
});

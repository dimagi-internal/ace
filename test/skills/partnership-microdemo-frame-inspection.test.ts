import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { REPO_ROOT as REPO } from '../helpers/repo';

// ace#3286: partnership-microdemo chose a library clip on capability_tags /
// description alone, and partnership-microdemo-eval graded provenance.yaml
// alone. On edesia/20261023-1822 the `web-microplan` clip (described as
// verification screens) showed three real FLW names and another funder's
// program; it passed selection AND the eval (warn 7.85, no PII finding) and
// was caught only by partnership-video-build-eval after a full render
// (ace-web#928). Producer and judge must both LOOK at sampled frames.

const read = (p: string) => readFileSync(join(REPO, p), 'utf8');
const PRODUCER = read('skills/partnership-microdemo/SKILL.md');
const EVAL = read('skills/partnership-microdemo-eval/SKILL.md');

describe('partnership-microdemo inspects frames before choosing a clip (ace#3286)', () => {
  it('a tag match only makes a candidate', () => {
    expect(PRODUCER).toMatch(/tag match only makes a clip a \*\*candidate\*\*/);
    expect(PRODUCER).not.toMatch(/If a good match exists: record its `ref`/);
  });

  it('downloads each candidate and samples frames with ffmpeg', () => {
    expect(PRODUCER).toMatch(/2b\. \*\*FRAME INSPECTION/);
    expect(PRODUCER).toContain('drive_download_binary');
    expect(PRODUCER).toMatch(/ffmpeg[^\n]*fps=1\/3/);
    expect(PRODUCER).toMatch(/tile=/);
  });

  it('views the frames as images, not their file names', () => {
    expect(PRODUCER).toMatch(/Open every `frames\/f_\*\.png` with the Read tool and view it as an image/);
  });

  it('rejects or cuts on the personal-data criteria', () => {
    for (const criterion of [/person's name/, /phone number/, /\*\*face\*\* of a beneficiary/, /another program's, funder's or partner's identifiers/, /non-public metrics/]) {
      expect(PRODUCER).toMatch(criterion);
    }
    expect(PRODUCER).toMatch(/\*\*Reject or cut\*\*/);
  });

  it('records the inspection in provenance and gates on it in inline QA', () => {
    expect(PRODUCER).toMatch(/frame_check:[^\n]*required on every clip/);
    expect(PRODUCER).toMatch(/frames_inspected: <count of frames viewed>/);
    expect(PRODUCER).toMatch(/time_range:/);
    expect(PRODUCER).toMatch(/contact_sheet_file_id:/);
    expect(PRODUCER).toMatch(/\*\*`frames_inspected`\*\*: every clip entry has a `frame_check` block/);
  });
});

describe('partnership-microdemo-eval grades on frames, not tags (ace#3286)', () => {
  it('the judge samples and views frames itself', () => {
    expect(EVAL).toMatch(/2b\. \*\*Look at the clips' frames yourself/);
    expect(EVAL).toContain('drive_download_binary');
    expect(EVAL).toMatch(/ffmpeg[^\n]*fps=1\/3/);
    expect(EVAL).toMatch(/open every frame with the Read tool to view it as an image/);
    expect(EVAL).toMatch(/graded on what those frames show, not on `capability_tags`, `description` or `caption`/);
  });

  it('never grades an unseen clip', () => {
    expect(EVAL).toMatch(/never grade a clip you have not seen/);
  });

  it('hard-floors a missing producer frame_check and any personal data in a frame', () => {
    expect(EVAL).toMatch(/4b\. \*\*Apply the frame-inspection hard floor/);
    expect(EVAL).toMatch(/no `frame_check` block, or `frames_inspected` is 0 or missing/);
    expect(EVAL).toMatch(/person's name, phone number/);
    expect(EVAL).toMatch(/Step 4b frame-inspection floor tripped[^\n]*`fail` \+ `BLOCKER`/);
  });

  it('records per-clip frame evidence in the verdict', () => {
    expect(EVAL).toMatch(/frame_inspection:/);
    expect(EVAL).toMatch(/frames_viewed: <count>/);
  });
});

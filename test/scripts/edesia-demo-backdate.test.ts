import { describe, expect, it } from 'vitest';
import { backdateInstance, eventTime } from '../../scripts/edesia-demo/backdate.js';

// The shape connect_web_form_instance returned live for a Home Visits form (2026-12-05).
const XML = `<?xml version='1.0' ?><data uiVersion="1" version="1" name="Home Visits" xmlns="http://openrosa.org/formdesigner/42DF">
<visit_date>2026-12-05</visit_date><reg_date>2026-11-10</reg_date><next_kmc_visit_start_date>2026-12-08</next_kmc_visit_start_date>
<kmc_visit_reg_date_difference>1970-01-02</kmc_visit_reg_date_difference><weight_photo>1733400000000.jpg</weight_photo>
<n2:case case_id="c1" date_modified="" user_id="u" xmlns:n2="http://commcarehq.org/case/transaction/v2"><n2:update><n2:visit_date>2026-12-05</n2:visit_date><n2:last_seen>2026-12-05T01:03:46.381Z</n2:last_seen></n2:update></n2:case>
<other_photo>1733400000001.jpg</other_photo>
<n5:meta xmlns:n5="http://openrosa.org/jr/xforms"><n5:deviceID>Formplayer</n5:deviceID><n5:timeStart>2026-12-05T01:03:46.381Z</n5:timeStart><n5:timeEnd /><n5:username>6faa</n5:username><n5:instanceID>59c99025</n5:instanceID><n7:location xmlns:n7="http://commcarehq.org/xforms" /></n5:meta></data>`;

describe('backdateInstance', () => {
  const now = new Date('2026-12-05T01:10:00Z');
  const at = eventTime(now, 7); // 2026-11-28T09:00Z
  const b = backdateInstance(XML, { now, at, location: '11.99 8.49 480 8' });

  it('sets meta timeStart/timeEnd to the event, and every case block modified then', () => {
    expect(at.toISOString()).toBe('2026-11-28T09:00:00.000Z');
    expect(b.xml).toContain('<n5:timeStart>2026-11-28T09:00:00.000Z</n5:timeStart>');
    expect(b.xml).toContain('<n5:timeEnd>2026-11-28T09:09:00.000Z</n5:timeEnd>');
    expect(b.xml).toContain('date_modified="2026-11-28T09:09:00.000Z"');
  });

  it("moves today's and later dates back by the same days; leaves earlier ones", () => {
    expect(b.xml).toContain('<visit_date>2026-11-28</visit_date>');
    expect(b.xml).toContain('<n2:visit_date>2026-11-28</n2:visit_date>');
    expect(b.xml).toContain('<n2:last_seen>2026-11-28T01:03:46.381Z</n2:last_seen>');
    expect(b.xml).toContain('<next_kmc_visit_start_date>2026-12-01</next_kmc_visit_start_date>');
    expect(b.xml).toContain('<reg_date>2026-11-10</reg_date>');
    expect(b.xml).toContain('<kmc_visit_reg_date_difference>1970-01-02</kmc_visit_reg_date_difference>');
  });

  it('fills the GPS and lists photo answers in document order', () => {
    expect(b.xml).toContain('>11.99 8.49 480 8</n7:location>');
    expect(b.attachments).toEqual(['1733400000000.jpg', '1733400000001.jpg']);
  });

  it('nothing to move for an event dated today', () => {
    const t = backdateInstance(XML, { now, at: eventTime(now, 0) });
    expect(t.xml).toContain('<visit_date>2026-12-05</visit_date>');
  });
});

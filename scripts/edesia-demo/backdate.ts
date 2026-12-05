/**
 * Past events dated in the past.
 *
 * Connect dates a visit by the form's `meta/timeStart`
 * (commcare-connect form_receiver/processor.py: `visit_date=xform.metadata.timeStart`;
 * a Learn module by `timeEnd`), and Formplayer stamps both with its own clock,
 * so a form submitted through connect-web is always dated today. For the
 * story's earlier visits (Aminu's three, a week apart) the reset therefore
 * fills the form for real through connect-web — Formplayer runs every
 * calculation and constraint, photos go up through the page API — then reads
 * the finished instance (`connect_web_form_instance`), moves its dates back,
 * and submits it to HQ itself (HQ's secure receiver with ACE's API key),
 * discarding the connect-web session instead of submitting it. HQ forwards it
 * to Connect like any other form.
 *
 * The rewrite (`backdateInstance`, pure, tested): meta timeStart/timeEnd and
 * every case block's `date_modified` become the event's time; every date or
 * datetime ON OR AFTER today moves back by the same number of days (the
 * visit's own date, "next visit due" windows); dates before today are left
 * alone (they came from earlier, already-backdated cases: registration date,
 * the last visit, the baby's birth). Residual, stated: values the form
 * computed as day COUNTS from today (e.g. `days_since_reg`,
 * `visit_timeliness`) keep today's arithmetic.
 */
import { readFileSync } from 'node:fs';
import { HQ } from './config.js';
import { photoPath } from './media.js';

const DAY = 86_400_000;

function ymd(d: Date): string {
  return d.toISOString().slice(0, 10);
}

/** The moment `daysAgo` days before `now`, at `hourUtc` (09:00 UTC = 10:00 in Kano), plus `minutes`. */
export function eventTime(now: Date, daysAgo: number, minutes = 0, hourUtc = 9): Date {
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - daysAgo, hourUtc, 0, 0));
  return new Date(d.getTime() + minutes * 60_000);
}

export interface Backdated {
  xml: string;
  /** Image answers in the instance (attachment file names), in document order. */
  attachments: string[];
}

/**
 * Move a finished form instance to `at`. `now` is the clock Formplayer used;
 * `durationMin` is how long the visit "took" (timeEnd − timeStart).
 */
export function backdateInstance(xml: string, args: { now: Date; at: Date; durationMin?: number; location?: string }): Backdated {
  const today = ymd(args.now);
  const shiftDays = Math.round((Date.UTC(args.now.getUTCFullYear(), args.now.getUTCMonth(), args.now.getUTCDate()) - Date.UTC(args.at.getUTCFullYear(), args.at.getUTCMonth(), args.at.getUTCDate())) / DAY);
  const start = args.at.toISOString();
  const end = new Date(args.at.getTime() + (args.durationMin ?? 9) * 60_000).toISOString();
  const shift = (date: string) => ymd(new Date(Date.parse(`${date}T00:00:00Z`) - shiftDays * DAY));

  let out = xml;
  // meta first (its timeStart is "today" too, and must be exactly the event time).
  out = out.replace(/(<(?:\w+:)?timeStart>)[^<]*(<\/(?:\w+:)?timeStart>)/, `$1${start}$2`);
  out = out.replace(/<((?:\w+:)?timeEnd)\s*\/>|(<(?:\w+:)?timeEnd>)[^<]*(<\/(?:\w+:)?timeEnd>)/, (_m, selfTag, open, close) =>
    selfTag ? `<${selfTag}>${end}</${selfTag}>` : `${open}${end}${close}`);
  if (args.location) {
    out = out.replace(/<((?:\w+:)?location)(\s+xmlns(?::\w+)?="[^"]*")?\s*\/>/, (_m, tag, ns) => `<${tag}${ns ?? ''}>${args.location}</${tag}>`);
  }
  out = out.replace(/date_modified="[^"]*"/g, `date_modified="${end}"`);
  // Element text that is a date / datetime on or after today: move back by shiftDays.
  out = out.replace(/>(\d{4}-\d{2}-\d{2})(T[^<]*)?</g, (m, date: string, rest: string | undefined) => {
    if (date < today) return m;
    if (rest && (m.includes(start) || m.includes(end))) return m;
    return `>${shift(date)}${rest ?? ''}<`;
  });
  // Bare file names are this form's photos. (The app also writes each one's HQ attachment URL into
  // a sibling `*_url` field; those are not attachments.)
  const attachments = [...out.matchAll(/>([^<>\s/:]+\.(?:jpe?g|png))</gi)].map((m) => m[1]);
  return { xml: out, attachments };
}

/** Submit a form instance to HQ's secure receiver as ACE's API user, with its photos attached. */
export async function submitToHq(args: { appId: string; xml: string; attachments: Array<{ name: string; photo: string }> }): Promise<void> {
  const user = process.env.ACE_HQ_EU_USERNAME;
  const key = process.env.ACE_HQ_EU_API_KEY;
  if (!user || !key) throw new Error('ACE_HQ_EU_USERNAME / ACE_HQ_EU_API_KEY are not in the plugin-data .env');
  const fd = new FormData();
  fd.set('xml_submission_file', new Blob([args.xml], { type: 'text/xml' }), 'form.xml');
  for (const a of args.attachments) fd.set(a.name, new Blob([readFileSync(photoPath(a.photo))], { type: 'image/jpeg' }), a.name);
  const url = `${HQ.baseUrl}/a/${HQ.domain}/receiver/secure/${args.appId}/?authtype=api_key`;
  for (let i = 1; ; i++) {
    const res = await fetch(url, { method: 'POST', body: fd, headers: { Authorization: `ApiKey ${user}:${key}` } });
    const text = await res.text();
    if ((res.status === 201 || res.status === 200) && !/nature="(submit_error|processing_failure)"/.test(text)) return;
    if (i >= 3 || res.status < 500) throw new Error(`HQ refused the backdated form: HTTP ${res.status} ${text.slice(0, 400)}`);
    await new Promise((r) => setTimeout(r, 5000 * i));
  }
}

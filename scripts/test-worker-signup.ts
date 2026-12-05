#!/usr/bin/env tsx
/**
 * Sign a new `+7426` demo number up for PersonalID over its API — no device walk
 * (skills/test-worker-pool § Add a worker, step 3).
 *
 *   npx tsx scripts/test-worker-signup.ts --phone +74260000112 --name "ACE Test 12"
 *
 * PersonalID skips its device-integrity check for a number Connect already holds an
 * invite for (step 2), and treats `+7426` numbers as phone-validated, so the
 * Android app's sign-up is two calls: `POST /users/start_configuration` → session
 * token, then `POST /users/complete_profile {name, recovery_pin, photo}` (dimagi/connect-id
 * users/views.py). The backup code (`recovery_pin`) is this machine's legacy
 * `ACE_E2E_BACKUP_CODE`, which step 4 (`test-worker-set.ts --secrets-from-legacy-env`)
 * stores as the slot's own; the photo is a plain 64×64 PNG. It then proves the backup
 * code by recovering once (which a first sign-in does anyway).
 *
 * `ACTIVE_USER_EXISTS` means somebody else owns the number: re-plan with
 * `test-worker-add.ts --avoid <number>` and never reissue it. Never prints a secret.
 */
import { randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { deflateSync } from 'node:zlib';
import { aceEnvValue } from '../lib/ace-canopy-pat.js';

const BASE = process.env.PERSONALID_SERVER_URL ?? 'https://connectid.dimagi.com';

function crc32(buf: Buffer): number {
  let c = ~0;
  for (const b of buf) {
    c ^= b;
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return ~c >>> 0;
}

/** A 64×64 flat-colour PNG, as a data URI (connect-id's `photo`). */
export function photoDataUri(): string {
  const w = 64;
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(w * 3, Buffer.from([200, 150, 120]))]);
  const chunk = (t: string, d: Buffer) => {
    const td = Buffer.concat([Buffer.from(t), d]);
    const len = Buffer.alloc(4);
    len.writeUInt32BE(d.length);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(td));
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(w, 4);
  ihdr.set([8, 2, 0, 0, 0], 8);
  const png = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(Buffer.concat(Array.from({ length: w }, () => row)))),
    chunk('IEND', Buffer.alloc(0)),
  ]);
  return `data:image/png;base64,${png.toString('base64')}`;
}

async function post(path: string, body: unknown, token?: string): Promise<{ status: number; body: Record<string, any> }> {
  const res = await fetch(`${BASE}${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json;version=3.0',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body),
  });
  let parsed: Record<string, any> = {};
  try {
    parsed = (await res.json()) as Record<string, any>;
  } catch {
    /* empty body */
  }
  return { status: res.status, body: parsed };
}

const start = (phone: string) =>
  post('/users/start_configuration', {
    phone_number: phone,
    application_id: 'org.commcare.dalvik',
    cc_device_id: randomUUID(),
    device: 'ACE test-worker-signup',
  });

export async function signup(phone: string, name: string, backupCode: string): Promise<string> {
  if (!/^\+7426\d{7}$/.test(phone)) throw new Error('--phone must be a +7426 demo number (+7426 and 7 digits)');
  const s = await start(phone);
  if (s.status !== 200 || !s.body.token) {
    throw new Error(`start_configuration ${s.status} ${s.body.error_code ?? ''} ${s.body.error_sub_code ?? ''} — ` +
      'is there a Connect invite for this number (step 2)?');
  }
  const p = await post('/users/complete_profile', { name, recovery_pin: backupCode, photo: photoDataUri() }, s.body.token);
  if (p.status !== 200 || !p.body.username) {
    throw new Error(`complete_profile ${p.status} ${p.body.error ?? ''}` +
      (p.body.error === 'ACTIVE_USER_EXISTS' ? ' — somebody else owns this number: re-plan with --avoid' : ''));
  }
  const r = await start(phone);
  const rec = await post('/users/recover/complete_recovery', { method: 'backup_code', backup_code: backupCode }, r.body.token);
  if (rec.status !== 200 || !rec.body.username) throw new Error(`signed up, but the backup code did not recover it (${rec.status})`);
  return `${phone} "${name}": signed up in PersonalID; the backup code recovers it`;
}

async function main(argv: string[]): Promise<void> {
  const arg = (k: string) => {
    const i = argv.indexOf(k);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  const phone = arg('--phone');
  const name = arg('--name');
  if (!phone || !name) throw new Error('usage: test-worker-signup.ts --phone +7426XXXXXXX --name "ACE Test N"');
  const code = aceEnvValue('ACE_E2E_BACKUP_CODE');
  if (!code) throw new Error("no ACE_E2E_BACKUP_CODE in ACE's .env");
  console.log(await signup(phone, name, code));
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main(process.argv.slice(2)).catch((e) => {
    console.error(`test-worker-signup: ${(e as Error).message}`);
    process.exit(1);
  });
}

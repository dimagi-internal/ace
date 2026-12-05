/**
 * Named reservations of test-worker pool slots — the ACE-side half of the
 * one-lock model (docs/superpowers/specs/2026-12-05-test-worker-lease-unification.md).
 *
 * A reservation names a set of canopy-web `test-worker` slots that belong to
 * one standing use (a live demo's personas). Every ACE checkout that does NOT
 * name the reservation skips those slots; a checkout naming it
 * (`ACE_TEST_WORKER_RESERVATION=<name>`, or the `reservation` option) may take
 * them. The lock itself is still canopy-web's lease: a reservation only steers
 * which slot an ACE process asks for. canopy-web has no reservation primitive
 * yet, so a holder outside ACE (a person on canopy-web) does not see these;
 * that gap is filed on dimagi-internal/canopy-web (see the spec).
 *
 * Source: `config/test-worker-reservations.json`. Pure: no I/O but the one read.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compareSlots, SLOT_RE } from './test-worker-pool.js';

export const RESERVATION_ENV = 'ACE_TEST_WORKER_RESERVATION';

export interface Reservation {
  name: string;
  slots: string[];
  why: string;
  owner: string;
}

export type Reservations = Reservation[];

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const RESERVATIONS_PATH = path.join(ROOT, 'config', 'test-worker-reservations.json');

/** Parse the reservations file body. Throws on a malformed one (a typo must not silently free a demo's slots). */
export function parseReservations(body: unknown): Reservations {
  const map = (body as { reservations?: unknown })?.reservations;
  if (!map || typeof map !== 'object' || Array.isArray(map)) {
    throw new Error('test-worker reservations: expected {"reservations": {<name>: {slots, why, owner}}}');
  }
  const out: Reservations = [];
  const seen = new Map<string, string>();
  for (const [name, v] of Object.entries(map as Record<string, unknown>)) {
    const o = (v ?? {}) as Record<string, unknown>;
    const slots = Array.isArray(o.slots) ? o.slots.map(String) : [];
    if (!/^[a-z0-9][a-z0-9-]*$/.test(name) || slots.length === 0) {
      throw new Error(`test-worker reservations: "${name}" needs a kebab-case name and a non-empty slots list`);
    }
    for (const s of slots) {
      if (!SLOT_RE.test(s)) throw new Error(`test-worker reservations: "${name}" lists "${s}", not a worker-N slot`);
      const other = seen.get(s);
      if (other) throw new Error(`test-worker reservations: ${s} is in both "${other}" and "${name}"`);
      seen.set(s, name);
    }
    out.push({ name, slots: [...slots].sort(compareSlots), why: String(o.why ?? ''), owner: String(o.owner ?? '') });
  }
  return out;
}

/** The reservations ACE ships. A missing file is no reservations; a malformed one throws. */
export function loadReservations(file: string = RESERVATIONS_PATH): Reservations {
  let raw: string;
  try {
    raw = readFileSync(file, 'utf8');
  } catch {
    return [];
  }
  return parseReservations(JSON.parse(raw));
}

/** The reservation a slot belongs to, if any. */
export function reservationOf(slot: string, reservations: Reservations): Reservation | null {
  return reservations.find((r) => r.slots.includes(slot)) ?? null;
}

/** May a checkout acting for `reservation` (null = an ordinary checkout) take `slot`? */
export function mayTake(slot: string, reservation: string | null | undefined, reservations: Reservations): boolean {
  const r = reservationOf(slot, reservations);
  return r === null || r.name === (reservation || null);
}

/** The slots a checkout acting for `reservation` must skip. */
export function slotsReservedAgainst(reservation: string | null | undefined, reservations: Reservations): string[] {
  return reservations.filter((r) => r.name !== (reservation || null)).flatMap((r) => r.slots);
}

/** One line per reservation, for errors and diagnostics. */
export function describeReservations(reservations: Reservations): string {
  return reservations.map((r) => `${r.name}: ${r.slots.join(', ')}${r.why ? ` (${r.why})` : ''}`).join('; ');
}

/**
 * A slot's connect-web worker name from its canopy slot data's public `name`
 * (the two pools share display names: worker-5 ↔ "ACE Test 5"). Matching is
 * case- and space-insensitive.
 */
export function sameWorkerName(a: string | null | undefined, b: string | null | undefined): boolean {
  const norm = (s: string | null | undefined) => (s ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
  return norm(a) !== '' && norm(a) === norm(b);
}

/**
 * One checkout of a Connect test worker for a connect-web DRIVER (a script
 * that acts as pool workers through the labs MCP `connect_web_*` tools) —
 * the one-lock model of docs/superpowers/specs/2026-12-05-test-worker-lease-unification.md.
 *
 * Two locks guard the same PersonalID test accounts: canopy-web's
 * `test-worker` pool lease (the device path, lib/test-worker-lease.ts) and
 * connect-web's own checkout (connect-labs `connect_web/`). This class takes
 * BOTH, in that order, for one worker at a time:
 *
 *  1. the canopy-web lease on the slot whose public name is the worker's
 *     (`claimSlot`), so a device session never signs in as a worker a driver
 *     is using — and a slot reserved for another use is refused up front;
 *  2. a HANDLED connect-web checkout (`connect_web_checkout({holder})` →
 *     `checkout` handle; connect-labs#3469), so two ACE sessions — which all
 *     act as ACE's one labs user — never share, and silently switch, one
 *     connect-web slot (ace#3631).
 *
 * Every later `connect_web_*` call goes through `args()`, which adds the
 * handle. A call on a checkout that has ended (taken over, released) fails
 * CHECKOUT_LOST on the labs side and is rethrown here as a typed
 * `ConnectWebCheckoutLost` — a driver stops instead of writing as whoever
 * else is checked out. A labs that answers a checkout without a handle (it
 * predates connect-labs#3469) is refused: a driver never runs on the shared
 * slot again.
 *
 * One `TestWorkerCheckout` per process (`driverWorkerPool`), as the mobile MCP
 * has one (test/lib/test-worker-lease-holder.test.ts).
 */
import os from 'node:os';
import { TestWorkerCheckout, type ClaimedSlot } from './test-worker-lease.js';

/** Anything that calls a labs MCP tool and returns its unwrapped result. */
export type LabsCall = <T = any>(tool: string, args: Record<string, unknown>) => Promise<T>;

export class ConnectWebCheckoutError extends Error {
  constructor(
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'ConnectWebCheckoutError';
  }
}

/** The checkout this driver held has ended under it (labs CHECKOUT_LOST / CHECKOUT_UNKNOWN). */
export class ConnectWebCheckoutLost extends ConnectWebCheckoutError {}

/** Tools that do not act as a checked-out worker (no handle added). */
const NO_HANDLE = new Set(['connect_web_workers', 'connect_web_checkout']);

let pool: TestWorkerCheckout | null = null;
let poolReservation: string | null | undefined;

/** The process's one canopy test-worker checkout for drivers (created on first use). */
export function driverWorkerPool(reservation: string | null): TestWorkerCheckout {
  if (pool && poolReservation !== reservation) {
    throw new ConnectWebCheckoutError(
      'DRIVER_POOL_RESERVATION',
      `this process already acts for reservation ${JSON.stringify(poolReservation)}; one reservation per process`,
    );
  }
  if (!pool) {
    pool = new TestWorkerCheckout({ reservation });
    poolReservation = reservation;
  }
  return pool;
}

/** A holder label for connect-web: who, which use, which machine and process. */
export function defaultHolder(use: string): string {
  return `ace ${use} ${os.hostname().split('.')[0]} pid ${process.pid}`.slice(0, 120);
}

export interface WorkerRow {
  worker_id: number;
  name: string;
  state: string;
  held_by?: string;
  holder?: string;
  can_take_over?: boolean;
  last_used_at?: string;
}

export interface ConnectWebCheckoutOpts {
  /** The use this driver is (a reservation name when it has one, e.g. "edesia-demo"). */
  use: string;
  /** Act for this reservation (config/test-worker-reservations.json); default: `use` if it is one, else none. */
  reservation?: string | null;
  /** Shown to everyone in connect_web_workers; default `defaultHolder(use)`. */
  holder?: string;
  /** The canopy pool checkout; default the process's `driverWorkerPool`. null → no canopy lease. */
  workers?: TestWorkerCheckout | null;
  log?: (msg: string) => void;
}

export class ConnectWebCheckout {
  readonly holder: string;
  private handle: string | null = null;
  private worker: string | null = null;
  private claim: ClaimedSlot | null = null;
  private readonly workers: TestWorkerCheckout | null;
  private readonly log: (msg: string) => void;

  constructor(
    private readonly call: LabsCall,
    opts: ConnectWebCheckoutOpts,
  ) {
    this.holder = (opts.holder ?? defaultHolder(opts.use)).slice(0, 120);
    this.log = opts.log ?? (() => {});
    this.workers =
      opts.workers !== undefined ? opts.workers : driverWorkerPool(opts.reservation === undefined ? opts.use : opts.reservation);
  }

  /** The connect-web checkout handle now held, if any. */
  get checkoutHandle(): string | null {
    return this.handle;
  }

  /** The worker now checked out, if any. */
  get workerName(): string | null {
    return this.worker;
  }

  /** Is this connect_web_workers row held by THIS checkout? */
  isMine(row: Pick<WorkerRow, 'holder'> & { your_labs_user?: boolean }): boolean {
    return row.holder === this.holder && row.your_labs_user === true;
  }

  /**
   * Act as `worker` (a connect_web_workers row): canopy lease on its slot,
   * then the handled connect-web checkout (moving this driver's handle if it
   * already holds another worker; that worker's slot lease is released).
   */
  async checkout(worker: WorkerRow, opts: { takeOver?: boolean } = {}): Promise<void> {
    if (this.worker === worker.name && this.handle) return;
    const slot = this.workers ? await this.workers.slotForWorkerName(worker.name) : null;
    let claim: ClaimedSlot | null = null;
    if (this.workers && slot) {
      claim = await this.workers.claimSlot(slot);
      if (claim.warning) this.log(`  WARNING ${claim.warning}`);
    } else if (this.workers) {
      this.log(`  WARNING no canopy test-worker slot is named "${worker.name}": connect-web checkout only, no device lock`);
    }
    let res: Record<string, any>;
    try {
      res = await this.call('connect_web_checkout', {
        worker: worker.worker_id,
        holder: this.holder,
        take_over: Boolean(opts.takeOver),
        ...(this.handle ? { checkout: this.handle } : {}),
      });
    } catch (e) {
      if (claim?.leaseId && claim.slot !== this.claim?.slot) await this.workers!.release([claim.slot]).catch(() => {});
      if (this.handle && isLost(e)) {
        // Our previous checkout was taken over meanwhile: start a fresh one.
        this.handle = null;
        this.worker = null;
        return this.checkout(worker, opts);
      }
      throw e;
    }
    if (typeof res?.checkout !== 'string' || !res.checkout) {
      if (claim?.leaseId) await this.workers!.release([claim.slot]).catch(() => {});
      throw new ConnectWebCheckoutError(
        'NO_CHECKOUT_HANDLE',
        `labs answered connect_web_checkout without a checkout handle, so this driver would share one slot with every ` +
          `other ACE session (ace#3631). Deploy connect-labs with checkout handles (connect-labs#3469) first.`,
      );
    }
    if (this.claim?.leaseId && this.claim.slot !== claim?.slot) await this.workers!.release([this.claim.slot]).catch(() => {});
    this.claim = claim;
    this.handle = res.checkout;
    this.worker = worker.name;
  }

  /** `args` for a connect_web_* tool, with this checkout's handle. Throws if none is held. */
  args(tool: string, args: Record<string, unknown> = {}): Record<string, unknown> {
    if (!tool.startsWith('connect_web_') || NO_HANDLE.has(tool) || 'checkout' in args) return args;
    if (!this.handle) {
      throw new ConnectWebCheckoutError('NO_CHECKOUT', `${tool} needs a worker: check one out first (ConnectWebCheckout.checkout)`);
    }
    return { ...args, checkout: this.handle };
  }

  /** Call a connect_web_* tool as this checkout; a lost checkout becomes ConnectWebCheckoutLost. */
  async run<T = any>(tool: string, args: Record<string, unknown> = {}): Promise<T> {
    try {
      return await this.call<T>(tool, this.args(tool, args));
    } catch (e) {
      if (isLost(e)) {
        const was = this.worker;
        this.handle = null;
        this.worker = null;
        throw new ConnectWebCheckoutLost(
          'CHECKOUT_LOST',
          `${tool}: this driver's connect-web checkout of ${was ?? 'its worker'} has ended — nothing was done as the ` +
            `worker. ${messageOf(e)}`,
        );
      }
      throw e;
    }
  }

  /** Release the connect-web checkout and the canopy slot lease. Never throws. */
  async release(): Promise<void> {
    if (this.handle) await this.call('connect_web_release', { checkout: this.handle }).catch(() => {});
    if (this.claim?.leaseId) await this.workers?.release([this.claim.slot]).catch(() => {});
    this.handle = null;
    this.worker = null;
    this.claim = null;
  }
}

function messageOf(e: unknown): string {
  if (e && typeof e === 'object') {
    const p = (e as { payload?: unknown }).payload;
    if (p !== undefined) return typeof p === 'string' ? p : JSON.stringify(p);
  }
  return (e as Error)?.message ?? String(e);
}

/** Did a labs call fail because the checkout handle no longer holds a worker? */
export function isLost(e: unknown): boolean {
  if (e instanceof ConnectWebCheckoutLost) return true;
  const text = `${(e as Error)?.message ?? ''} ${messageOf(e)}`;
  return /CHECKOUT_LOST|CHECKOUT_UNKNOWN/.test(text);
}

/**
 * How stock enters a labs programme's supply chain (ace#3347).
 *
 * Two sourcing modes:
 *
 *   - `tender` (the default, and how every run before ace#3347 reads): ACE runs
 *     sourcing. `supply-chain-procure` tenders, awards and contracts;
 *     `supply-chain-fulfil` ships, receives against the contract, invoices and
 *     pays.
 *   - `partner_supplied`: a partner already buys and delivers the commodity
 *     (the chlorine dispenser programme, thread "supply chain in Labs for
 *     Chlorine", 2026-10-29), so there is NO tender, award or contract.
 *     `supply-chain-procure` is recorded as SKIPPED with a reason (never
 *     half-run), and `supply-chain-fulfil` records each partner delivery as a
 *     goods received note with no `contract_id`.
 *
 * Why a receipt and not a shipment: `supply_chain_shipment_record` refuses a
 * write with no `contract_id` ("'contract_id' is a required property",
 * program 10175, 2026-10-30; connect-labs#2788), while
 * `supply_chain_receipt_record` takes `commodity_slug` "when there is no
 * contract to take it from" (live tool description) and is the event that
 * creates stock. A contract-less receipt is live on program 10175 (receipt
 * 143, `contract_id: null`; `test/skills/supply-chain-fulfil-qa/fixtures/
 * labs-program-10175-receipts.json`). So in this mode there is no in-transit
 * stock, no invoice, no payment and no three-way match.
 *
 * Resolution: an explicit skill argument wins; otherwise the run's persisted
 * `optional_steps.partner_supplied` (`lib/optional-steps.ts`), never the flag
 * or opp.yaml directly.
 */
import { isOptionalStepEnabled } from './optional-steps';

export const SUPPLY_CHAIN_SOURCINGS = ['tender', 'partner_supplied'] as const;
export type SupplyChainSourcing = (typeof SUPPLY_CHAIN_SOURCINGS)[number];

export class SupplyChainSourcingError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SupplyChainSourcingError';
  }
}

export interface ResolveSourcingInput {
  /** The skill's explicit `sourcing` argument, as typed. */
  explicit?: string | null;
  /** The bound run's run_state (parsed), when there is one. */
  runState?: unknown;
}

/** The sourcing mode for this skill call. An unknown explicit value is refused, never defaulted. */
export function resolveSupplyChainSourcing(input: ResolveSourcingInput = {}): SupplyChainSourcing {
  const raw = input.explicit?.trim();
  if (raw) {
    if (!(SUPPLY_CHAIN_SOURCINGS as readonly string[]).includes(raw)) {
      throw new SupplyChainSourcingError(
        `unknown sourcing \`${raw}\`; known: ${SUPPLY_CHAIN_SOURCINGS.join(', ')}`,
      );
    }
    return raw as SupplyChainSourcing;
  }
  return isOptionalStepEnabled(input.runState, 'partner_supplied') ? 'partner_supplied' : 'tender';
}

/** The reason `supply-chain-procure` records when it does not run. */
export const PROCURE_SKIPPED_REASON =
  'partner_supplied: the partner already buys and delivers the commodity, so there is no tender, award or contract (ace#3347)';

export type ProcurePlan =
  | { run: true }
  | { run: false; status: 'skipped'; reason: string };

/** Whether `supply-chain-procure` runs, and the skipped record when it does not. */
export function planProcureStep(sourcing: SupplyChainSourcing): ProcurePlan {
  return sourcing === 'partner_supplied'
    ? { run: false, status: 'skipped', reason: PROCURE_SKIPPED_REASON }
    : { run: true };
}

export interface PartnerReceiptLine {
  item_id?: number;
  batch?: string;
  expiry?: string;
  quantity_accepted: string;
  quantity_rejected?: string;
  rejection_reason?: string;
  quantity_unit: string;
}

export interface PartnerReceiptInput {
  commodity_slug: string;
  supply_point_id: number;
  received_on: string;
  lines: PartnerReceiptLine[];
  /** The partner's delivery note number; becomes the receipt `reference` (and the plan key). */
  reference: string;
  /** The partner's labs org id, when it is registered. */
  recorded_by_org_id?: number;
  /** `partner_reported` (the partner told us) unless ACE counted it in itself. */
  source?: 'partner_reported' | 'we_recorded' | 'document';
  note?: string;
}

const DECIMAL = /^\d+(\.\d+)?$/;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * The `data` for `supply_chain_receipt_record` for one partner delivery: no
 * `contract_id`, no `shipment_id` (a shipment needs a contract), and
 * `commodity_slug` set, which is how labs knows what arrived without a
 * contract. Quantities stay decimal strings; a rejected quantity needs a reason.
 */
export function planPartnerReceipt(input: PartnerReceiptInput): Record<string, unknown> {
  if (!input.commodity_slug?.trim()) throw new SupplyChainSourcingError('a partner receipt needs commodity_slug: there is no contract to take it from');
  if (!ISO_DATE.test(input.received_on)) throw new SupplyChainSourcingError(`received_on must be YYYY-MM-DD (got ${input.received_on})`);
  if (!input.reference?.trim()) throw new SupplyChainSourcingError("a partner receipt needs reference: the partner's delivery note number");
  if (!input.lines?.length) throw new SupplyChainSourcingError('a partner receipt needs at least one line');
  const lines = input.lines.map((l, i) => {
    if (!DECIMAL.test(l.quantity_accepted)) throw new SupplyChainSourcingError(`line ${i}: quantity_accepted must be a decimal string (got ${l.quantity_accepted})`);
    if (l.quantity_rejected !== undefined && !DECIMAL.test(l.quantity_rejected)) {
      throw new SupplyChainSourcingError(`line ${i}: quantity_rejected must be a decimal string (got ${l.quantity_rejected})`);
    }
    if (l.quantity_rejected && Number(l.quantity_rejected) > 0 && !l.rejection_reason?.trim()) {
      throw new SupplyChainSourcingError(`line ${i}: a rejected quantity needs a rejection_reason`);
    }
    const out: Record<string, unknown> = { quantity_accepted: l.quantity_accepted, quantity_unit: l.quantity_unit };
    for (const k of ['item_id', 'batch', 'expiry', 'quantity_rejected', 'rejection_reason'] as const) {
      if (l[k] !== undefined) out[k] = l[k];
    }
    return out;
  });
  const data: Record<string, unknown> = {
    commodity_slug: input.commodity_slug,
    supply_point_id: input.supply_point_id,
    received_on: input.received_on,
    reference: input.reference,
    lines,
    source: input.source ?? 'partner_reported',
  };
  if (input.recorded_by_org_id !== undefined) data.recorded_by_org_id = input.recorded_by_org_id;
  if (input.note !== undefined) data.note = input.note;
  return data;
}

/**
 * Controls for lib/supply-chain-sourcing.ts (ace#3347): the partner-supplied
 * mode, in which a partner already buys and delivers the commodity, so there is
 * no tender, award or contract.
 *
 * The receipt shape is grounded on labs program 10175 (the chlorine sandbox):
 * receipt 143 was recorded with no contract and reads back `contract_id: null`
 * (`test/skills/supply-chain-fulfil-qa/fixtures/labs-program-10175-receipts.json`,
 * read 2026-12-01), and `supply_chain_receipt_record` takes `commodity_slug`
 * "when there is no contract to take it from" (live tool description).
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { resolveOptionalSteps } from '../../lib/optional-steps';
import {
  PROCURE_SKIPPED_REASON,
  SupplyChainSourcingError,
  planPartnerReceipt,
  planProcureStep,
  resolveSupplyChainSourcing,
} from '../../lib/supply-chain-sourcing';

const now = new Date('2026-10-30T09:00:00Z');

describe('resolveSupplyChainSourcing', () => {
  it('defaults to tender: no run, no block, or a block without partner_supplied', () => {
    expect(resolveSupplyChainSourcing()).toBe('tender');
    expect(resolveSupplyChainSourcing({ runState: {} })).toBe('tender');
    const e2e = resolveOptionalSteps({ withFlag: 'labs_e2e', now })!;
    expect(resolveSupplyChainSourcing({ runState: { optional_steps: e2e } })).toBe('tender');
  });

  it("reads the run's persisted optional_steps.partner_supplied", () => {
    const steps = resolveOptionalSteps({ withFlag: 'labs_e2e,partner_supplied', now })!;
    expect(resolveSupplyChainSourcing({ runState: { optional_steps: steps } })).toBe('partner_supplied');
  });

  it('an explicit argument wins, and an unknown one is refused', () => {
    const steps = resolveOptionalSteps({ withFlag: 'labs_e2e,partner_supplied', now })!;
    expect(resolveSupplyChainSourcing({ explicit: 'tender', runState: { optional_steps: steps } })).toBe('tender');
    expect(resolveSupplyChainSourcing({ explicit: 'partner_supplied' })).toBe('partner_supplied');
    expect(() => resolveSupplyChainSourcing({ explicit: 'partner' })).toThrow(SupplyChainSourcingError);
  });
});

describe('planProcureStep', () => {
  it('skips procurement with a reason in partner_supplied, runs it otherwise', () => {
    expect(planProcureStep('tender')).toEqual({ run: true });
    expect(planProcureStep('partner_supplied')).toEqual({ run: false, status: 'skipped', reason: PROCURE_SKIPPED_REASON });
    expect(PROCURE_SKIPPED_REASON).toMatch(/no tender, award or contract/);
  });
});

describe('planPartnerReceipt', () => {
  const live = JSON.parse(
    readFileSync(new URL('../skills/supply-chain-fulfil-qa/fixtures/labs-program-10175-receipts.json', import.meta.url), 'utf-8'),
  ) as { receipt_list: { value: Array<Record<string, unknown>> } };
  const r143 = live.receipt_list.value.find((r) => r.id === 143)!;
  const line = (r143.lines as Array<Record<string, unknown>>)[0];

  it("builds receipt_record data with no contract and the live receipt's fields", () => {
    const data = planPartnerReceipt({
      commodity_slug: 'chlorine-solution',
      supply_point_id: r143.supply_point_id as number,
      received_on: r143.received_on as string,
      reference: r143.reference as string,
      lines: [
        {
          item_id: line.item_id as number,
          batch: line.batch as string,
          expiry: line.expiry as string,
          quantity_accepted: line.quantity_accepted as string,
          quantity_unit: line.quantity_unit as string,
        },
      ],
    });
    expect(data).not.toHaveProperty('contract_id');
    expect(data).not.toHaveProperty('shipment_id');
    expect(data).toMatchObject({
      commodity_slug: 'chlorine-solution',
      supply_point_id: 499,
      received_on: '2026-10-20',
      reference: 'SBX-GRN-001',
      source: 'partner_reported',
      lines: [{ item_id: 279, batch: 'B-2026-10-A', expiry: '2026-11-30', quantity_accepted: '30', quantity_unit: 'jerrycan' }],
    });
  });

  it('refuses what labs would mis-record: no commodity, a bad date, no reference, a numeric quantity, an unexplained rejection', () => {
    const base = { commodity_slug: 'c', supply_point_id: 1, received_on: '2026-10-20', reference: 'DN-1', lines: [{ quantity_accepted: '1', quantity_unit: 'jerrycan' }] };
    expect(() => planPartnerReceipt({ ...base, commodity_slug: '' })).toThrow(/commodity_slug/);
    expect(() => planPartnerReceipt({ ...base, received_on: '20/10/2026' })).toThrow(/received_on/);
    expect(() => planPartnerReceipt({ ...base, reference: ' ' })).toThrow(/reference/);
    expect(() => planPartnerReceipt({ ...base, lines: [] })).toThrow(/at least one line/);
    expect(() => planPartnerReceipt({ ...base, lines: [{ quantity_accepted: 'thirty', quantity_unit: 'jerrycan' }] })).toThrow(/decimal string/);
    expect(() => planPartnerReceipt({ ...base, lines: [{ quantity_accepted: '11', quantity_rejected: '1', quantity_unit: 'jerrycan' }] })).toThrow(/rejection_reason/);
  });
});

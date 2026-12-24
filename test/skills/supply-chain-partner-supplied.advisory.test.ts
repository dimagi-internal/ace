/**
 * Contract pins for the partner-supplied supply-chain mode (ace#3347).
 *
 * A partner that already buys and delivers the commodity (the chlorine
 * dispenser programme) has no tender, award or contract. The supply-chain
 * skills assumed ACE runs sourcing; this pins the mode into their text so it
 * cannot quietly drift back:
 *
 *   - the mode is a declared run option (`partner_supplied`, resolved by
 *     lib/optional-steps.ts, read through lib/supply-chain-sourcing.ts);
 *   - setup builds the network and commodity but registers no suppliers;
 *   - procure is recorded as skipped with a reason, never half-run, and its
 *     QA and eval answer `skipped` rather than fail on an absent tender;
 *   - fulfil records partner deliveries as receipts with no contract, and
 *     never as shipments (shipment_record refuses a contract-less write:
 *     program 10175, connect-labs#2788).
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (p: string) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');

describe('partner_supplied sourcing is pinned into the supply-chain skills (ace#3347)', () => {
  it('the run option is declared where operators look', () => {
    const run = read('commands/run.md');
    expect(run).toMatch(/\| `partner_supplied` \|/);
    expect(run).toMatch(/`partner_supplied` requires `supply_chain`/);
  });

  it('setup, procure and fulfil take a `sourcing` input resolved by the one resolver', () => {
    for (const s of ['supply-chain-setup', 'supply-chain-procure', 'supply-chain-fulfil']) {
      const md = read(`skills/${s}/SKILL.md`);
      expect(md, s).toMatch(/\| `sourcing` \|/);
      expect(md, s).toContain('resolveSupplyChainSourcing');
      expect(md, s).toContain('## Partner-supplied sourcing');
    }
  });

  it('setup builds the network but registers no suppliers', () => {
    const md = read('skills/supply-chain-setup/SKILL.md');
    expect(md).toMatch(/\*\*Step 8 is skipped\.\*\*/);
    expect(md).toMatch(/Never invent a supplier/);
  });

  it('procure is recorded as skipped with a reason, never half-run, and its QA and eval are not dispatched', () => {
    const md = read('skills/supply-chain-procure/SKILL.md');
    expect(md).toContain("planProcureStep('partner_supplied')");
    expect(md).toMatch(/do not half-run them/);
    expect(md).toMatch(/Dispatch neither `supply-chain-procure-qa` nor `supply-chain-procure-eval`/);
    expect(read('agents/execution-manager.md')).toMatch(/With `optional_steps\.partner_supplied`[\s\S]{0,200}status: skipped/);
  });

  it('procure QA and eval answer skipped, never fail on an absent tender, award or contract', () => {
    for (const s of ['supply-chain-procure-qa', 'supply-chain-procure-eval']) {
      const md = read(`skills/${s}/SKILL.md`);
      expect(md, s).toMatch(/\*\*Partner-supplied sourcing \(ace#3347\)\.\*\*/);
      expect(md, s).toContain('`verdict: skipped`');
    }
  });

  it('fulfil records partner deliveries as contract-less receipts, never shipments', () => {
    const md = read('skills/supply-chain-fulfil/SKILL.md');
    expect(md).toContain('planPartnerReceipt');
    expect(md).toMatch(/\*\*Never `supply_chain_shipment_record`:\*\*/);
    expect(md).toContain('connect-labs#2788');
    const qa = read('skills/supply-chain-fulfil-qa/SKILL.md');
    expect(qa).toContain('`partner_receipts_recorded`');
  });

  it('operate runs on partner stock and reads thresholds from the partner source', () => {
    const md = read('skills/supply-chain-operate/SKILL.md');
    expect(md).toContain('## Partner-supplied sourcing');
    expect(md).toMatch(/action thresholds/);
  });
});

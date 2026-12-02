/**
 * The run-init procedure must actually INVOKE the ingest, not merely
 * describe it in the reference.
 *
 * ACE has been burned by exactly this before: per orchestrator-reference
 * § Decisions log clause, "Documented catalogs without a matching per-step
 * bullet produced silent zero-write failures across Phase 2–9 on the
 * malaria-itn-app run (jjackson/ace#399); the catalog alone is not
 * load-bearing." The AGENT FILE's per-step bullet is what the dispatched
 * subagent treats as its checklist.
 *
 * `lib/decisions-ingest.ts` and `lib/run-record.ts` shipped with full test
 * coverage and nothing calling them. This test fails if that regresses.
 */
import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

const ORCHESTRATOR = readFileSync("agents/ace-orchestrator.md", "utf8");
const RESOLUTION = ORCHESTRATOR.slice(
  ORCHESTRATOR.indexOf("## Starting a New Opportunity"),
  ORCHESTRATOR.indexOf("## Workflow"),
);
// Steps 4-9 of run-init live in a read-when-needed doc the orchestrator
// points at from § Resolution (agents-streamline). The pins follow them there.
const NEW_RUN = readFileSync("docs/orchestrator/new-run.md", "utf8");
const RUN_INIT = NEW_RUN.slice(NEW_RUN.indexOf("## Steps 4–9"));

describe("run-init wires the decisions ingest", () => {
  it("names ingestPriorRun as a step, not just in the reference", () => {
    expect(RUN_INIT).toMatch(/ingestPriorRun/);
    expect(RUN_INIT).toMatch(/lib\/decisions-ingest\.ts/);
  });

  it("states the asymmetric carry rather than leaving it to memory", () => {
    // The rule is the whole point: binding a human ruling but NOT an AI
    // default is what keeps a reviewer's decision from being re-derived,
    // while still letting ACE decide better next time.
    expect(RUN_INIT).toMatch(/human-decided/);
    expect(RUN_INIT).toMatch(/advisory/);
  });

  it("pins the one-run-back anti-cruft rule", () => {
    expect(RUN_INIT).toMatch(/one\s*\n?\s*run back|one run back/i);
  });

  it("requires the conflict check before writing a decision", () => {
    expect(RUN_INIT).toMatch(/conflictsWithRuling/);
  });

  it("closes out the run this one replaces", () => {
    // A killed run cannot write its own epitaph; the successor must.
    expect(RUN_INIT).toMatch(/outcome/);
    expect(RUN_INIT).toMatch(/determined_by: next-run/);
    expect(RUN_INIT).toMatch(/lineage/);
  });

  it("keeps the run-init steps sequentially numbered", () => {
    // A duplicated or skipped number is how a step gets silently dropped
    // when the next person inserts one. Steps 1-3 and 10 stay inline in the
    // orchestrator; 4-9 sit behind one pointer line that must still name them.
    const inline = [...RESOLUTION.matchAll(/^(\d+)\. \*\*/gm)].map((m) => Number(m[1]));
    expect(inline).toEqual([1, 2, 3, 10]);
    expect(RESOLUTION).toMatch(/^4–9\. \*\*Fresh mode: read `docs\/orchestrator\/new-run\.md § Steps 4–9` now/m);
    const nums = [...RUN_INIT.matchAll(/^(\d+)\. \*\*/gm)].map((m) => Number(m[1]));
    expect(nums).toEqual([4, 5, 6, 7, 8, 9]);
  });
});

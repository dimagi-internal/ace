/**
 * ACE's `Agent` dispatch graph, and the depth budget it has to fit inside.
 *
 * ## The rule
 *
 * A subagent may dispatch subagents. How far a chain may descend below the main
 * conversation is set by `CLAUDE_CODE_MAX_SUBAGENT_SPAWN_DEPTH`, and
 * `CLAUDE_CODE_MAX_CONCURRENT_SUBAGENTS` (default 20) caps simultaneous fan-out.
 * Nothing in ACE needs to be inline in order to dispatch.
 *
 * ## Why the graph is declared and machine-checked
 *
 * The budget is pinned, so the job of the declaration is to keep the GRAPH
 * inside it as the graph grows. The topology is declared here and
 * `test/lib/agent-depth.test.ts` asserts (a) the declaration matches the
 * `Agent(...)` dispatches actually written in the repo, and (b) no chain exceeds
 * the budget — so adding a level to a chain fails CI rather than shipping.
 *
 * ## Depth accounting
 *
 * Level 0 is the top-level session. A node's cost is its FORM, not its file:
 *
 *   - `inline`   — a procedure doc the caller reads and executes in its own
 *                  context. Costs 0. Its dispatches leave from the caller's level.
 *   - `subagent` — dispatched via `Agent(...)`. Costs 1.
 *
 * Skills (`Skill(...)`) always run inline in their invoker and are not nodes here.
 */

/**
 * Levels of subagent nesting ACE requires the runtime to supply.
 *
 * Pin it explicitly — `{"env": {"CLAUDE_CODE_MAX_SUBAGENT_SPAWN_DEPTH": "5"}}` in
 * `~/.claude/settings.json` — rather than inheriting a default. 5 leaves real
 * headroom over the deepest chain the graph computes.
 */
export const MAX_SUBAGENT_SPAWN_DEPTH = 5;

export type NodeForm = 'inline' | 'subagent';

export interface DispatchNode {
  /** Bare name for ACE nodes (`ocs-setup`); plugin-qualified for external (`canopy:ddd`). */
  readonly name: string;
  /** `inline` = procedure doc run in the caller's context; `subagent` = costs a level. */
  readonly form: NodeForm;
  /** `ace` nodes must have a backing `agents/<name>.md`; `external` live in other plugins. */
  readonly owner: 'ace' | 'external';
  /** Names this node dispatches via the `Agent` tool. */
  readonly dispatches: readonly string[];
  /** Why this node has the form it does — read before changing one. */
  readonly why?: string;
}

/**
 * The declared graph. Edges are cross-checked against the repo by the test; forms
 * are a design decision and live only here.
 */
export const DISPATCH_GRAPH: readonly DispatchNode[] = [
  // ── /ace:run — the 10-phase pipeline ────────────────────────────────────
  {
    name: 'ace-orchestrator',
    form: 'inline',
    owner: 'ace',
    dispatches: [
      'idea-to-design',
      'scenarios-and-acceptance',
      'commcare-setup',
      'connect-setup',
      'ocs-setup',
      'qa-and-training',
      'synthetic-data-and-workflows',
      'solicitation-management',
      'execution-manager',
      'closeout',
      // Phase 7's DDD loop: the phase hands the prepared dispatch back
      // (products.synthetic.ddd_handoff) and the orchestrator runs it, so no
      // phase agent stays alive — sleep-polling — across an hours-long loop
      // (lib/ddd-handoff.ts).
      'canopy:ddd',
    ],
    why:
      'Inline because `review` mode pauses at every phase checkpoint with ' +
      '`AskUserQuestion`, which IS withheld from every subagent — a dispatched ' +
      'orchestrator could not reach the operator and would fall through to ' +
      'executing. Depth is not the reason; the budget has room for it.',
  },
  { name: 'idea-to-design', form: 'subagent', owner: 'ace', dispatches: [] },
  { name: 'scenarios-and-acceptance', form: 'subagent', owner: 'ace', dispatches: [] },
  {
    name: 'commcare-setup',
    form: 'subagent',
    owner: 'ace',
    dispatches: ['nova:nova-architect-autonomous'],
    why:
      'Step 1 reaches the Nova architect through /nova:autobuild. A subagent so ' +
      'the heaviest phase in the pipeline gets its own context window. It stays ' +
      'a subagent despite ace#2059: the stall watchdog does not run down while a ' +
      'phase waits on a child dispatch (measured — 462-899s gaps awaiting the ' +
      'architect, all survived), so a long Nova build is not a reason to flatten ' +
      'this to inline. Recovery from a stall is lib/agent-termination.ts.',
  },
  { name: 'connect-setup', form: 'subagent', owner: 'ace', dispatches: [] },
  { name: 'ocs-setup', form: 'subagent', owner: 'ace', dispatches: [] },
  { name: 'qa-and-training', form: 'subagent', owner: 'ace', dispatches: [] },
  {
    name: 'synthetic-data-and-workflows',
    form: 'subagent',
    owner: 'ace',
    // general-purpose: demo-narrative step 3c's one text-only arc judge pass (ace#2735).
    dispatches: ['canopy:ddd', 'general-purpose'],
    why:
      'Step 3 dispatches the DDD render+converge loop — render, dual-judge, ' +
      'specialist fixers, converge, video, upload. A subagent so the heaviest ' +
      'remaining phase in the pipeline gets its own context window instead of ' +
      'inflating the orchestrator at level 0. The chain it starts lands at ' +
      'depth 4 inside a budget of 5. It was inline only while the budget could ' +
      'not carry it; nothing about the approval model turns on this — the DDD ' +
      "loop's two pause gates (concept_change, external_release) poll " +
      'canopy-web for a human click rather than using `AskUserQuestion`.',
  },
  { name: 'solicitation-management', form: 'subagent', owner: 'ace', dispatches: [] },
  { name: 'execution-manager', form: 'subagent', owner: 'ace', dispatches: [] },
  { name: 'closeout', form: 'subagent', owner: 'ace', dispatches: [] },

  // ── Other entry points ──────────────────────────────────────────────────
  {
    name: 'demo',
    form: 'inline',
    owner: 'ace',
    dispatches: ['canopy:ddd', 'general-purpose'],
    why: 'Hands the demo narrative to the DDD loop; same chain as Phase 7.',
  },
  {
    name: 'partnership-video',
    form: 'inline',
    owner: 'ace',
    dispatches: ['nova:autobuild'],
    why:
      'The ONLY Agent dispatch this procedure makes: partnership-microdemo calls ' +
      'Agent(nova:autobuild) for a tailored mock. Its three siblings — ' +
      'Skill(deep-research), Skill(canopy:walkthrough), ' +
      'Skill(canopy:walkthrough-share) — are SKILLS and run inline in their ' +
      'invoker, costing nothing (agents/partnership-video.md § How Agent / Skill ' +
      'dispatches work). Any Agent fan-out deep-research does of its own leaves ' +
      'from this level and is not enumerated here. nova:autobuild is the ' +
      'expensive one: it goes through the autobuild SKILL as a subagent, which ' +
      'then dispatches the architect — two levels, not one.',
  },
  {
    name: 'sweep',
    form: 'inline',
    owner: 'ace',
    // All eight. agents/sweep.md names the per-system skills in a TABLE
    // (`| ocs | sweep-ocs |`), which the repo scan cannot see, so they are
    // declared here by hand.
    dispatches: [
      'sweep-live-set',
      'sweep-drive',
      'sweep-connect',
      'sweep-ocs',
      'sweep-hq',
      'sweep-labs',
      'sweep-opp-runs',
      'sweep-ace-web',
    ],
    why:
      'Inline because it owns the per-system approval gate: `AskUserQuestion` is ' +
      'withheld from subagents, so a dispatched sweep could not ask before ' +
      'deleting. commands/sweep.md executes it inline.',
  },
  {
    name: 'iterate-loop',
    form: 'inline',
    owner: 'ace',
    dispatches: ['ace-fix-and-ship'],
    why: 'Dispatches one fix+ship subagent per dirty run (agents/iterate-loop.md Step 6).',
  },
  { name: 'ocs-tester', form: 'subagent', owner: 'ace', dispatches: [] },
  { name: 'targeting-analyst', form: 'subagent', owner: 'ace', dispatches: [] },

  // ── Leaf subagents dispatched from ACE skills ───────────────────────────
  {
    name: 'sweep-live-set',
    form: 'subagent',
    owner: 'ace',
    dispatches: [],
    why: 'A skill dispatched as a subagent by agents/sweep.md; leaf by design.',
  },
  { name: 'sweep-drive', form: 'subagent', owner: 'ace', dispatches: [] },
  { name: 'sweep-connect', form: 'subagent', owner: 'ace', dispatches: [] },
  { name: 'sweep-ocs', form: 'subagent', owner: 'ace', dispatches: [] },
  { name: 'sweep-hq', form: 'subagent', owner: 'ace', dispatches: [] },
  { name: 'sweep-labs', form: 'subagent', owner: 'ace', dispatches: [] },
  { name: 'sweep-opp-runs', form: 'subagent', owner: 'ace', dispatches: [] },
  { name: 'sweep-ace-web', form: 'subagent', owner: 'ace', dispatches: [] },
  {
    name: 'ace-fix-and-ship',
    form: 'subagent',
    owner: 'external',
    dispatches: [],
    why: 'Generic coding subagent, not a named ACE agent file.',
  },

  // ── External plugin nodes ───────────────────────────────────────────────
  {
    name: 'nova:nova-architect-autonomous',
    form: 'subagent',
    owner: 'external',
    dispatches: [],
  },
  {
    name: 'nova:autobuild',
    form: 'subagent',
    owner: 'external',
    dispatches: ['nova:nova-architect-autonomous'],
    why:
      'Dispatched as a subagent by partnership-microdemo. It is a SKILL, so it runs ' +
      'inline once dispatched — but it then dispatches the architect, so the pair ' +
      'costs two levels, not one. Phase 3 reaches the architect more cheaply by ' +
      'invoking /nova:autobuild as a skill rather than as a subagent.',
  },
  {
    name: 'canopy:ddd',
    form: 'subagent',
    owner: 'external',
    dispatches: ['canopy:visual-judge', 'gstack:design-fixer'],
    why:
      'ddd-concept-eval runs inline inside the DDD loop and dispatches ' +
      'canopy:visual-judge once per scene. The loop also routes PRODUCT findings ' +
      'to specialist fixers and spawns investigation subagents for RESEARCH gaps, ' +
      'all at the same level as visual-judge.',
  },
  { name: 'canopy:visual-judge', form: 'subagent', owner: 'external', dispatches: [] },
  {
    name: 'general-purpose',
    form: 'subagent',
    owner: 'external',
    dispatches: [],
    why:
      "demo-narrative step 3c's single text-only pre-render arc judge (ace#2735) — a fresh " +
      'subagent so the judge is independent of the author, as ddd-arc-eval requires. A leaf.',
  },
  {
    name: 'gstack:design-fixer',
    form: 'subagent',
    owner: 'external',
    dispatches: ['gstack:review-followup'],
    why:
      'canopy agents/ddd.md routes PRODUCT findings to /design-review, /review ' +
      'and /qa "via the Agent tool". /review dispatches one more subagent of its ' +
      'own when activated. So the fixer branch — not the per-scene judges — is ' +
      'the deepest chain any ACE entry point starts.',
  },
  { name: 'gstack:review-followup', form: 'subagent', owner: 'external', dispatches: [] },
];

/**
 * Nodes a human or command can start from. Every chain is measured from one of
 * these at level 0.
 */
export const ENTRY_POINTS: readonly string[] = [
  'ace-orchestrator',
  'demo',
  'partnership-video',
  'sweep',
  'iterate-loop',
  'ocs-tester',
];

export interface Chain {
  /** Node names from the entry point down, inclusive. */
  readonly path: readonly string[];
  /** Levels below the main conversation the last node sits at. */
  readonly depth: number;
}

function byName(graph: readonly DispatchNode[]): Map<string, DispatchNode> {
  return new Map(graph.map((n) => [n.name, n]));
}

/** Cost of entering a node: a subagent costs a level, an inline procedure doc doesn't. */
function cost(node: DispatchNode): number {
  return node.form === 'subagent' ? 1 : 0;
}

/**
 * Every root-to-leaf chain reachable from `entry`, with the depth its last node
 * sits at. Cycles are cut (a node already on the current path is not re-entered)
 * so a malformed graph yields a finite answer rather than hanging the suite.
 */
export function chainsFrom(
  entry: string,
  graph: readonly DispatchNode[] = DISPATCH_GRAPH,
): Chain[] {
  const nodes = byName(graph);
  const out: Chain[] = [];

  function walk(name: string, path: string[], depth: number): void {
    const node = nodes.get(name);
    if (!node) {
      // Undeclared target — the test reports it; record the partial chain so the
      // depth number stays honest rather than silently short.
      out.push({ path: [...path, name], depth });
      return;
    }
    const nextDepth = depth + cost(node);
    const nextPath = [...path, name];
    const onward = node.dispatches.filter((d) => !nextPath.includes(d));
    if (onward.length === 0) {
      out.push({ path: nextPath, depth: nextDepth });
      return;
    }
    for (const d of onward) walk(d, nextPath, nextDepth);
  }

  walk(entry, [], 0);
  return out;
}

/** Every chain from every entry point, deepest first. */
export function allChains(graph: readonly DispatchNode[] = DISPATCH_GRAPH): Chain[] {
  return ENTRY_POINTS.flatMap((e) => chainsFrom(e, graph)).sort((a, b) => b.depth - a.depth);
}

/** The deepest chain's depth — the number that has to fit the budget. */
export function maxDepth(graph: readonly DispatchNode[] = DISPATCH_GRAPH): number {
  return allChains(graph).reduce((m, c) => Math.max(m, c.depth), 0);
}

/** Human-readable listing, for `/ace:doctor` and for test failure messages. */
export function formatChains(graph: readonly DispatchNode[] = DISPATCH_GRAPH): string {
  return allChains(graph)
    .map((c) => `  L${c.depth}  ${c.path.join(' → ')}`)
    .join('\n');
}

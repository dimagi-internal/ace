# The self-heal device gate is a preference, not a blocker

**Date:** 2026-08-17 (owner decision, Jon). Moved out of `CLAUDE.md § Conventions`
("Self-heal a filed issue") on 2026-12-02 when that file was trimmed; the rule
itself still lives there in short form.

## The rule as it stands

Before merging a self-heal whose claim is *device truth*, prefer a live run of the
blocked leg (export `ACE_MOBILE_STATIC_RECIPES_DIR=<repo>/mcp/mobile/recipes/static`
and restart Claude to run the staged palette without patching the plugin cache;
`playbook/integrations/mobile-integration.md § Validating a palette fix pre-merge`).
If you do not get one, **merge anyway and name the residual in the PR**: what was not
re-observed, and what would falsify it.

## Why it stopped being "hard"

The gate was written as hard, and the cost landed in the wrong place. It did not make
bad changes good; it made *known-good changes sit*. Two cases found by the 2026-08-17
triage, both stalled for weeks under it:

- **ace#972** sat behind a "blocked on a live device" comment whose premise was false
  on the day it was written: the surfaces it named had shipped 16 days earlier. The
  remaining work was *text*, a recipe header declaring a surface UNVERIFIED that its
  own sibling recipe had already recorded. Nothing was sent to a device; nothing was
  matched against one.
- **ace#1289** (`blocks-e2e`) carried its device evidence **inside the issue body**:
  the exact budget was run on-device, the scroll and assert COMPLETED, and the Learn
  leg walked to green. It waited three days for a device it had already visited.

So three amendments:

1. **Recorded device evidence IS device evidence.** A transcript in an issue, a run log
   or a prior PR satisfies the gate. Re-running a device to re-observe something already
   observed is ceremony, and a device run is NOISY, so a second flaky green is weaker
   evidence than the first clean one.
2. **If the residual is nameable, merge and name it.** A fix waiting for a device is not
   safer than a fix merged with a named residual; it is the same risk plus an unfixed
   defect, and the tracker loses the repro in the meantime.
3. **A stale block is not a block.** Before deferring anything to a device, re-read the
   premise against current code. Both cases above were blocked on claims that no longer
   held, and neither was re-checked across two prior triages.

## The trigger is the CLAIM, not the directory

Ask: *does this change alter what is sent to, or matched against, the device?*

- Selector strings and maps, tap coordinates, recipe step ORDER, waits that gate on UI
  state → **device truth**.
- Everything downstream of the device's response (screenshot naming and collection,
  static probes, parsers, report assembly, watchdog arithmetic) → **unit test**, even
  inside `mcp/mobile/`.

Two live cases, same directory, opposite answers: ace#1235 (the sanity probe
cross-producting modules × forms) is set logic, fixed and proven device-free; ace#1236
(a `/` in a trilingual label scattering screenshots into subdirectories) is filename
handling whose ground truth is Maestro's own `Orchestra.class`, a *better* authority
than one device run, which tells you what happened once where the source tells you
what always happens. Mandating a device run for deterministic logic lowers signal while
raising cost.

When you cannot classify confidently, call it device truth: under-claiming costs one
device run, over-claiming recreates selector drift (the 2.63.0 map copied unverified
from 2.62.0, ace#591/#593). The PR states which class and why, so the call is
auditable. Classifying as device truth means *prefer a device run and name the
residual if you don't get one*, never *do not merge*.

What did not change: when you are about to *guess* a selector, a coordinate or a value
another system owns, get the real one (`CLAUDE.md § Conventions`, "close the loop to
the source of truth"). The device gate was only ever an instrument of that rule.

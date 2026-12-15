---
name: library-fidelity-eval
description: >
  Internal ACE step — Grade how faithfully a run built its PovGrad library picks.
user-invocable: false
disable-model-invocation: false
---

# Library fidelity eval

`library-fidelity-qa` settles what text can settle: a value stated, an option named, a struck rule
carried. This eval reads what it cannot: a `conflict` candidate (same subject, other value: a real
contradiction or two different things?), a `missing` item a reader may find worded differently, a
`leaked` mention that may be only a reference, and the build's **additions**, things the PDD or
app states that the library does not (an invented value is drift; a value marked `[PROPOSED]` with
a decision row is the build doing its job). Shared contract: [`skills/_eval-template.md`](../_eval-template.md).
Skipped when the run has no library program.json.

## Inputs

| Parameter | Used for | Resolver |
|---|---|---|
| `run`, `target` | as for `library-fidelity-qa` | explicit |
| findings | what to read | `<phase>/library-fidelity_findings.json` (`1-design` for `pdd`, `3-commcare` for `apps`) |
| QA result | the static verdict | `<phase>/library-fidelity-qa_result.yaml` |
| library inputs and the built artifact | to read each finding in context | as in `library-fidelity-qa` § Inputs |

## Process

1. Read the findings, the QA result, the library PDD (`exportAs: 'text/markdown'`) and the built
   artifact.
2. For every finding with `judge: true` and status `conflict`, `missing` or `leaked`: read the
   library section named in `source` and the build's evidence lines; decide **confirmed** or
   **cleared**, with one sentence quoting both.
3. **Additions.** Read the build for values the library leaves open (placeholders, `{brace words}`
   whose `source` is null, a setting the library states only for part of the program) and decide
   whether the build marked each one `[PROPOSED]` / `[PLACEHOLDER]` / a decision row, or filled it
   silently.
   **Residuals.** A form finding `delegated` with the note "a recorded residual" is a known gap:
   list it under `auto_surfaced` `INFO`, never a drift. A form the library makes a separate HQ-only
   app (its finding's `expected` says so) that is `missing` is a scoping drop: confirm it, and the
   fix is to build the app or record it in `phases.commcare-setup.residuals`.
   A curriculum finding `pending` because a lookup-backed select was not read (ace#3707) is not
   judged: re-run the QA with the table's rows.
4. Classify every confirmed drift: **(a)** the library document was ambiguous or incomplete (fix
   the generator, `apps/povgrad-library/src/generator.js`), **(b)** an ACE skill dropped or changed
   what the input stated (file an ACE issue with the quoted repro), **(c)** the library contradicts
   itself (list for the library owner; never guess a fix).
5. Write `<phase>/library-fidelity-eval_verdict.yaml` per the template's verdict contract, with
   `per_item` one row per confirmed drift (`ref` = finding id, `class` = a/b/c).

## LLM-as-Judge Rubric

`provisional: true`, calibrated on one run (`dimagi-team/trickleup-povgrad/20261214-1730`).

| dimension | weight | 10 | 5 | 0 |
|---|---|---|---|---|
| `option_fidelity` | 0.25 | every chosen option built as specified; no not-used option anywhere | an option renamed or merged without saying why | a different option built, or a not-used one |
| `value_fidelity` | 0.25 | every setting the build states equals the library's; the rest delegated to the library section | one confirmed conflict on a value that changes the work (a count, a window, a cap) | several conflicts, or a payment rule the library does not have |
| `exclusion_fidelity` | 0.20 | nothing struck or not used is carried | one struck rule carried into a non-paying place | a struck rule carried into what pays or gates a visit |
| `learn_and_curriculum` | 0.15 | lessons per role in the library order; curriculum sessions and titles as written | a lesson merged or reordered | lessons or sessions invented or dropped |
| `flagging_honesty` | 0.15 | every placeholder and unbound `{brace word}` flagged, never filled | one value filled without a flag | invented values presented as the library's |

**Hard deductions.** A struck rule carried into a paid-marker, payment or gate rule:
`exclusion_fidelity ≤ 4`. A not-used option built as a form: `option_fidelity ≤ 3`. A placeholder
filled with an unflagged number: `flagging_honesty ≤ 3`.

**Inflation guard.** If QA failed and the overall would exceed 8.5, cap at 8.5 and surface `WARN`.
`pending` findings score nothing either way; list them under `auto_surfaced` `INFO` so the eval is
re-run when the build is complete.

## MCP Tools Used

See `skills/_eval-template.md § MCP Tools Used`.

## Mode Behavior

See `skills/_eval-template.md § Mode Behavior`.

## Dry-Run Behavior

See `skills/_eval-template.md § Dry-Run Behavior`.

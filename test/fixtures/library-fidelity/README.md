# library-fidelity fixtures

From the real build of `dimagi-team/trickleup-povgrad` run `20261214-1730` (PovGrad library 2.2.1, Smallholder Seasonal v0.7):

- `program-2.2.1.json`: the run's `inputs/` program.json as staged (library 2.2.1, before program.json carried `variant.adds`, `options_not_used`, `lessons`, `curriculum`, `standards`, `brace_words`).
- `trickleup-povgrad-20261214-1730-idea-to-pdd.source.md`: the PDD Phase 1 wrote (`1-design/idea-to-pdd.source.md`). It carries one struck library rule as live (ace#3691), which the check must catch.

The library documents (PDD, curriculum, common) are generated in the test from `apps/povgrad-library/data`, the same generator and records that made the run's inputs.

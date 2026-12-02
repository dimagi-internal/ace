# bednet-check-2-visit/20261202-1251 — excerpts behind ace#3596

Verbatim excerpts from the run folder `ACE/bednet-check-2-visit/runs/20261202-1251/`, read 2026-12-02:

| File | Source |
|---|---|
| `work-order-excerpt.txt` | `pdd-to-work-order.gdoc` rev 13, lines 36-60 (end of § 2 through § 4.2) and line 127 (Flow of funds) |
| `deck-spec-excerpt.txt` | `6-qa-and-training/training-deck-spec.yaml` rev 4, slides verify-section through verify-review |
| `work-order.txt` | `1-design/pdd-to-work-order.gdoc` rev 14, full text/plain export |
| `manager-guide.txt` | `6-qa-and-training/training-llo-guide.md` rev 13, full |
| `faq.txt` | `6-qa-and-training/training-faq.md` rev 10, full |
| `flw-guide.txt` | `6-qa-and-training/training-flw-guide.md` rev 16, full |
| `quick-reference.txt` | `6-qa-and-training/training-quick-reference.md` rev 18, full |
| `training-deck-spec.yaml` | `6-qa-and-training/training-deck-spec.yaml` rev 5, full |
| `onboarding-email.txt` | `6-qa-and-training/training-onboarding-email.md` rev 13, full |

Positive controls for `skills/reconcile-outputs`: `no_direct_flw_payment`,
`payment_condition_count_agrees` and `support_route_agrees` all false-positived on these. The last
counted the work order's legal-notices line (`(617) 649-2214; legal@dimagi.com`, under "Address for
correspondence:") as a support route. The full set reconciles clean on all ten checks. Do not edit
them.

## `opportunity-country-row.yaml` — ace#3618

Verbatim lines 431-449 of the run's `decisions.yaml` (rev 49, read 2026-12-02): the Phase 1 row that
put a USA/USD placeholder into the Connect program and, as `required-before` / `needed_by: award`,
stopped Phase 8's award. Negative control for `test/skills/program-country-default.test.ts`. Do not
edit it.

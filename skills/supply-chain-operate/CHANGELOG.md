# supply-chain-operate — change history

History for [`SKILL.md`](SKILL.md), kept out of the skill body so it is not loaded on every invocation. Append new rows here.

## Change Log

| Date | Change | Author |
|------|--------|--------|
| 2026-12-01 | § Partner-supplied sourcing: the week runs on stock from partner receipts; partner deliveries mid-week are receipts; thresholds come from the partner's source (ace#3347) | ACE |
| 2026-10-21 | Built on the visits' labs-only programme; distribution is the planned float top-up (`planWorkerTopUps`); `mode: write / read`; labs' dispensing rule reads the handovers off the visits instead of manual consumption postings (owner audit of connect-fi/20261018-1440, ace#3265) | ACE |
| 2026-10-19 | Distribution follows each commodity's declared issue event, not enrolments x allocation; `week_activity` carries issue events and their source; counts reference the stock-count form (ace#3216, connect-fi/20261018-1440) | ACE |
| 2026-10-18 | Initial version (optional-track PR9): one week of transfers, distributions driven by enrolments, counts (with a planted short receipt and stockout), and the week's as-of reads | ACE |

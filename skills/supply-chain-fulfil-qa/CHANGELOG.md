# supply-chain-fulfil-qa — change history

History for [`SKILL.md`](SKILL.md), kept out of the skill body so it is not loaded on every invocation. Append new rows here.

## Change Log

| Date | Change | Author |
|------|--------|--------|
| 2026-12-01 | Check 8a `partner_receipts_recorded` for partner-supplied sourcing, grounded on contract-less receipt 143 of labs program 10175 (ace#3347) | ACE |
| 2026-10-20 | `paid_within_arrived` judges paid against `received` × contract `unit_price` (read with `supply_chain_contract_get`), not `payable_now`, which labs nets of payments already made and which reads 0 on a fully paid contract; control from labs programme 361 contract 323 (ace#3260) | ACE |
| 2026-10-18 | Initial version (optional-track PR8): 8 static checks on labs' three-way match, grounded on a live capture of labs program 10605 contract 187 | ACE |

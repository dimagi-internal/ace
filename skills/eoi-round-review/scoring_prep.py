#!/usr/bin/env python3
"""Lean scoring, step 1: batch the responses for scorer agents, trimmed to the questions the
judged criteria use, with the computed criteria and eligibility worked out in code.

  python3 scoring_prep.py --config rounds/<slug>.json --responses responses.json \
      --scores scores.json --out RUN [--all] [--batch-size 8]

responses.json: marketplace_round_responses result(s): one result, or a list of pages, or a
  bare list of responses (each page's `responses` are concatenated).
scores.json: marketplace_round_scores(slug, reviews="ai") result. Only its applicants are scored
  (an organisation's earlier submissions are not applicants), and those that already have an AI
  review on the current version are skipped unless --all.

Writes RUN/batch-<n>.json, RUN/computed.json, RUN/criteria.json (judged criteria only, for the
scorers) and RUN/criteria-full.json (every criterion, for check_claims.py and the merge)."""
import argparse
import json
import os

import lean_scoring as ls


def load_responses(path):
    data = json.load(open(path, encoding="utf-8"))
    pages = data if isinstance(data, list) else [data]
    out = []
    for p in pages:
        out += p["responses"] if isinstance(p, dict) and "responses" in p else [p]
    return out


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--config", required=True)
    ap.add_argument("--responses", required=True)
    ap.add_argument("--scores", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--all", action="store_true")
    ap.add_argument("--batch-size", type=int, default=8)
    a = ap.parse_args(argv)
    cfg = json.load(open(a.config, encoding="utf-8"))
    scores = json.load(open(a.scores, encoding="utf-8"))
    version = scores["version"]
    done = {x["response_id"] for x in scores.get("applicants", [])
            if x.get("has_ai") and x.get("rubric_version") == version}
    # labs counts each organisation once, by its newest response: an earlier submission by the
    # same organisation is not an applicant and gets no review of its own.
    applicants = {x["response_id"] for x in scores.get("applicants", [])}
    allr = load_responses(a.responses)
    superseded = [r for r in allr if applicants and r["response_id"] not in applicants]
    todo = [r for r in allr if r not in superseded and (a.all or r["response_id"] not in done)]
    os.makedirs(a.out, exist_ok=True)

    computed, batches = {}, []
    for r in todo:
        comp = ls.computed_scores(r, cfg)
        computed[str(r["response_id"])] = {
            "org_name": r.get("org_name"), "org_slug": r.get("org_slug") or "",
            "computed": {cid: {"score": s, "text": t, "cites": c} for cid, (s, t, c) in comp.items()},
            **ls.eligibility(r, cfg),
        }
        batches.append(ls.trim(r, cfg))

    computed_ids = set(cfg.get("computed_criteria", {}))
    crit = scores["criteria"]
    json.dump({"version": version, "criteria": crit, "outcome_rules": scores.get("outcome_rules")},
              open(f"{a.out}/criteria-full.json", "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    json.dump({"version": version, "criteria": [c for c in crit if c["id"] not in computed_ids]},
              open(f"{a.out}/criteria.json", "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    json.dump({"round": cfg["round"], "version": version, "responses": computed},
              open(f"{a.out}/computed.json", "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    n = 0
    for i in range(0, len(batches), a.batch_size):
        n += 1
        json.dump(batches[i:i + a.batch_size], open(f"{a.out}/batch-{n}.json", "w", encoding="utf-8"),
                  ensure_ascii=False, indent=1)
    full = sum(len(json.dumps(r["answers"], ensure_ascii=False)) for r in todo) or 1
    kept = sum(len(json.dumps(b["answers"], ensure_ascii=False)) for b in batches)
    print(f"{len(todo)} to score on {version} ({len(done)} already have an AI review); "
          f"{len(superseded)} earlier submissions skipped; {n} batches; scorer input {100 * kept // full}% of the full answers")


if __name__ == "__main__":
    main()

#!/usr/bin/env python3
"""Lean scoring, step 2: add the computed criteria to each scorer review, settle the outcome by
the round's rules, check every claim, and write labs-call argument files.

  python3 scoring_finish.py --config rounds/<slug>.json --run RUN [--provenance prov.json] [--chunk 17]
  python3 scoring_finish.py --config ... --run RUN --verify scores-after.json

Reads RUN/out-<n>.json (RUN/calibrated/out-<n>.json wins when present). A scorer or the
calibrator may set `outcome_override: {outcome, reason}` for a judgement the rules cannot make
(a priority country ticked but every place named elsewhere); its reason becomes the outcome claim.

Writes RUN/write-<k>.json, each `{round_slug, reviews}` for
  labs-call.ts marketplace_reviews_write @RUN/write-<k>.json
and prints the outcome counts and what to check by hand. Exits 1 if any claim fails the check.
--verify compares a fresh marketplace_round_scores(reviews="ai") with what was written."""
import argparse
import collections
import glob
import json
import os
import subprocess
import sys

import lean_scoring as ls

HERE = os.path.dirname(os.path.abspath(__file__))


def out_files(run):
    return sorted(glob.glob(f"{run}/calibrated/out-*.json")) or sorted(glob.glob(f"{run}/out-*.json"))


def merge(cfg, run, provenance, files=None):
    comp = json.load(open(f"{run}/computed.json", encoding="utf-8"))
    crit = json.load(open(f"{run}/criteria-full.json", encoding="utf-8"))
    weights = {c["id"]: c["weight"] for c in crit["criteria"]}
    reviews, to_check = [], []
    for f in files or out_files(run):
        for r in json.load(open(f, encoding="utf-8")):
            c = comp["responses"][str(r["response_id"])]
            scores = {**r["criteria_scores"], **{k: v["score"] for k, v in c["computed"].items()}}
            o, w, why = ls.outcome(scores, weights, c, cfg)
            text = f"{ls.WORDS[o]}: {why} (weighted score {w:g})."
            if r.get("outcome_override"):
                o = r["outcome_override"]["outcome"]
                text = f"{ls.WORDS[o]}: {r['outcome_override']['reason']} (weighted score {w:g})."
            rules = cfg["outcome_rules"]
            near = min(abs(w - rules["pick_min"]), abs(w - rules["waitlist_min"])) <= 2
            if near or (o == "pick" and c["mixed_countries"]) or r.get("outcome_override"):
                why_check = ("override" if r.get("outcome_override") else
                             "priority and other countries" if o == "pick" and c["mixed_countries"] else "near a line")
                to_check.append((c["org_name"], w, ls.WORDS[o], why_check))
            claims = [x for x in r["claims"] if x["about"] != "outcome"
                      and x["about"].removeprefix("criterion:") not in c["computed"]]
            for cid, v in c["computed"].items():
                claims.append({"about": f"criterion:{cid}", "basis": "quoted", "text": v["text"], "cites": v["cites"]})
            first = next(k for v in c["computed"].values() for k in v["cites"])
            claims.append({"about": "outcome", "basis": "synthesized", "text": text,
                           "cites": [{"question": first["question"], "whole": True}]})
            for i, x in enumerate(claims, 1):
                x["id"] = f"c{i}"
            sources = sorted({("labs org history" if k.get("source") == "labs" else
                               f"web: {k['url']}" if k.get("source") == "web" else "form answers")
                              for x in claims for k in x["cites"]})
            reviews.append({
                "response_id": r["response_id"], "llo_entity_id": c["org_slug"],
                "criteria_scores": scores, "claims": claims, "outcome": o,
                "flags": r.get("flags", []), "ask_next": r.get("ask_next", ""),
                "provenance": {**provenance, "rubric_version": crit["version"], "sources": sources},
            })
    return reviews, to_check


def check(run, reviews):
    """check_claims.py over the merged reviews, against every batch's responses."""
    batch = [x for f in sorted(glob.glob(f"{run}/batch-*.json")) for x in json.load(open(f, encoding="utf-8"))]
    ids = {r["response_id"] for r in reviews}
    tmp_b, tmp_o = f"{run}/.check-batch.json", f"{run}/.check-out.json"
    json.dump([b for b in batch if b["response_id"] in ids], open(tmp_b, "w", encoding="utf-8"), ensure_ascii=False)
    json.dump(reviews, open(tmp_o, "w", encoding="utf-8"), ensure_ascii=False)
    p = subprocess.run([sys.executable, os.path.join(HERE, "check_claims.py"), tmp_b, tmp_o,
                        f"{run}/criteria-full.json"], capture_output=True, text=True)
    os.remove(tmp_b), os.remove(tmp_o)
    return p.returncode == 0, (p.stdout + p.stderr).strip()


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--config", required=True)
    ap.add_argument("--run", required=True)
    ap.add_argument("--provenance", help="JSON file: {model, skill, skill_version}")
    ap.add_argument("--chunk", type=int, default=17)
    ap.add_argument("--only", help="check one scorer file, e.g. out-3.json, and write nothing")
    ap.add_argument("--verify", help="marketplace_round_scores(reviews=ai) read after the writes")
    a = ap.parse_args(argv)
    cfg = json.load(open(a.config, encoding="utf-8"))
    prov = json.load(open(a.provenance, encoding="utf-8")) if a.provenance else {"skill": "eoi-round-review"}
    files = [os.path.join(a.run, a.only)] if a.only else None
    reviews, to_check = merge(cfg, a.run, prov, files)
    ok, report = check(a.run, reviews)
    print(report)
    if a.only or not ok:
        sys.exit(0 if ok else 1)
    if a.verify:
        got = {x["response_id"]: x for x in json.load(open(a.verify, encoding="utf-8"))["applicants"]}
        bad = [r["response_id"] for r in reviews if got.get(r["response_id"], {}).get("outcome") != r["outcome"]
               or got[r["response_id"]].get("criteria_scores") != r["criteria_scores"]]
        print("Every review is in labs as written." if not bad else f"Not as written in labs: {bad}")
        sys.exit(1 if bad else 0)
    for old in glob.glob(f"{a.run}/write-*.json"):
        os.remove(old)
    k = 0
    for i in range(0, len(reviews), a.chunk):
        k += 1
        json.dump({"round_slug": cfg["round"], "reviews": reviews[i:i + a.chunk]},
                  open(f"{a.run}/write-{k}.json", "w", encoding="utf-8"), ensure_ascii=False)
    print(f"{len(reviews)} reviews in {k} write files:",
          dict(collections.Counter(ls.WORDS[r["outcome"]] for r in reviews)))
    if to_check:
        print("Check before writing:")
        for name, w, o, why in sorted(to_check, key=lambda t: t[1]):
            print(f"  {name}: {w:g} -> {o} ({why})")


if __name__ == "__main__":
    main()

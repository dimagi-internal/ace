"""Lean scoring for eoi-round-review: what code can decide so scorer agents don't have to.

A round's settings file (rounds/<slug>.json) says which questions the judged criteria use,
which criteria are computed from fixed form fields, how eligibility is read, and the round's
outcome rules in numbers. Everything here is pure: no labs calls, no files."""
import re

DIGITAL_TOOL = re.compile(r"kobo|odk|commcare|connect|dhis|redcap|surveycto|\bona\b|mwater", re.I)
NEGATION = re.compile(r"\b(not|never|no|pas|jamais|non)\b", re.I)
WORDS = {"pick": "Recommended", "backup": "Recommended backup", "waitlist": "Waitlist", "pass": "Not recommended"}


def text(v):
    return ", ".join(str(x) for x in v) if isinstance(v, list) else str(v or "").strip()


def answer(resp, prefixes):
    """(question_id, answer) for the first question whose id starts with one of `prefixes`."""
    for a in resp["answers"]:
        if a["question_id"].startswith(tuple(prefixes)):
            return a["question_id"], text(a["answer"])
    return None, ""


def trim(resp, cfg):
    """The response with only the questions the judged criteria use."""
    keep = tuple(cfg["scorer_questions"])
    out = {k: resp.get(k) for k in ("response_id", "org_name", "org_slug", "country", "form",
                                    "earlier_submissions", "labs_history") if k in resp}
    out["answers"] = [a for a in resp["answers"] if a["question_id"].startswith(keep)]
    return out


def country(name, cfg):
    n = (name or "").strip()
    return cfg["eligibility"]["country_aliases"].get(n.lower(), n)


def countries(resp, cfg):
    return [country(p, cfg) for p in re.split(r"[,;/]", resp.get("country") or "") if p.strip()]


def ranked_programmes(resp, cfg):
    """Programmes the applicant ranked within top_n (ranks may repeat), best first."""
    el = cfg["eligibility"]
    out = []
    for a in resp["answers"]:
        if not a["question_id"].startswith(tuple(el["programme_questions"])):
            continue
        m = re.search(r"\[(.*)\]", a.get("question") or "")
        label = (m.group(1) if m else a.get("question") or "").lower()
        prog = next((v for k, v in el["programme_labels"].items() if k in label), label[:40])
        n = re.match(r"\s*(\d)", text(a["answer"]))
        if n and int(n.group(1)) <= el["top_n"]:
            out.append((int(n.group(1)), prog))
    return [p for _, p in sorted(out)]


def eligibility(resp, cfg):
    el = cfg["eligibility"]
    cs = countries(resp, cfg)
    progs = ranked_programmes(resp, cfg)
    return {
        "countries": cs,
        "priority_country": any(c in el["priority_countries"] for c in cs),
        "mixed_countries": len({c in el["priority_countries"] for c in cs}) > 1,
        "programmes_ranked": progs,
        "fitting_programme": any(p in el["fitting_programmes"] for p in progs),
    }


def registration_budget_tools(resp, spec):
    """Organisational footing from registration, founding year, budget band and named data tools.
    Returns (score, claim_text, cites). Anchors: 1 unregistered with no sponsor; 3 registration in
    progress, or very young and tiny; 5 registered, no digital tool; 7 registered with budget or a
    digital tool; 10 registered, budget 100k+, has used CommCare or Connect."""
    f = spec["fields"]
    q_reg, reg = answer(resp, f["registered"])
    q_year, year = answer(resp, f["founded"])
    q_bud, bud = answer(resp, f["budget"])
    q_cc, cc = answer(resp, f["used_commcare"])
    _, how = answer(resp, f["commcare_how"])
    if not reg or not bud:
        missing = (q_reg or f["registered"][0]) if not reg else (q_bud or f["budget"][0])
        return 3, "Silent: registration or budget left blank.", [{"question": missing, "absent": True}]
    band = next((i for i, keys in enumerate(spec["budget_bands"]) if any(k in bud.lower() for k in keys)), None)
    if band is None:
        return 3, "Silent: the budget answer is not one of the form's bands.", [{"question": q_bud, "whole": True}]
    y = re.search(r"(18|19|20)\d\d", year)
    y = int(y.group(0)) if y else None
    rl = reg.lower()
    registered = rl.startswith(("yes", "oui"))
    sponsor = ("sponsor" in rl or "parrain" in rl or "l'intermédiai" in rl) and not ("do not" in rl or "pas actuellement" in rl)
    used_cc = cc.lower().startswith(("yes", "oui")) and bool(DIGITAL_TOOL.search(how)) and not NEGATION.search(how)
    digital = used_cc or bool(DIGITAL_TOOL.search(how))
    young = y is not None and y >= spec["young_from_year"]
    desc = f"{'founded ' + str(y) if y else 'founding year not given'}, budget {spec['band_labels'][band]} USD"
    cites = [{"question": q_reg, "quote": reg[:60]}, {"question": q_bud, "quote": bud}]
    if not registered and not sponsor and rl.startswith(("no", "non")):
        return 1, f"Anchor 1: not registered and no fiscal sponsor; {desc}.", cites
    if not registered:
        return (3 if young or band == 0 else 4), f"Anchor 3: registration in progress or through a sponsor; {desc}.", cites
    if young:
        return (3 if band == 0 else 4), f"Anchor 3: registered but young; {desc}.", cites
    if band >= 2 and used_cc and (y is None or y <= spec["young_from_year"] - 2):
        return 10, f"Anchor 10: registered, {desc}, and has used CommCare or Connect.", cites + [{"question": q_cc, "quote": cc}]
    if band >= 1 or digital:
        s = 8 if band >= 3 or (band >= 2 and digital) else 6 if band == 1 and not digital else 7
        tool = "with a digital data tool named" if digital else "no digital data tool named"
        return s, f"Anchor 7: registered, {desc}, {tool}.", cites
    s = 4 if y is not None and y >= spec["young_from_year"] - 1 else 5
    return s, f"Anchor 5: registered, {desc}, no digital data tool named.", cites


RULES = {"registration_budget_tools": registration_budget_tools}


def computed_scores(resp, cfg):
    """{criterion_id: (score, claim_text, cites)} for every computed criterion."""
    return {cid: RULES[spec["rule"]](resp, spec) for cid, spec in cfg.get("computed_criteria", {}).items()}


def weighted(scores, weights):
    return sum(weights[k] * scores[k] for k in weights) / 10


def outcome(scores, weights, elig, cfg):
    """(outcome key, weighted score, reason) by the round's rules in numbers."""
    r = cfg["outcome_rules"]
    w = weighted(scores, weights)
    if r.get("pass_if_all_one") and all(scores[c] == 1 for c in r["pass_if_all_one"]):
        return "pass", w, f"{' and '.join(r['pass_if_all_one'])} all at 1"
    blockers = []
    if r.get("pick_requires_no_criterion_at_1") and min(scores.values()) <= 1:
        blockers.append("a criterion at 1")
    if r.get("pick_requires_priority_country") and not elig["priority_country"]:
        blockers.append("outside the priority countries")
    if r.get("pick_requires_fitting_programme") and not elig["fitting_programme"]:
        blockers.append("none of " + ", ".join(cfg["eligibility"]["fitting_programmes"]) + " among its top choices")
    if w >= r["pick_min"] and not blockers:
        return "pick", w, f"weighted score {r['pick_min']} or more and meets every Recommended condition"
    if w >= r["pick_min"]:
        return "waitlist", w, f"weighted score {r['pick_min']} or more but " + " and ".join(blockers)
    if w >= r["waitlist_min"]:
        return "waitlist", w, f"weighted score between {r['waitlist_min']} and {r['pick_min']}"
    return "pass", w, f"weighted score under {r['waitlist_min']}"

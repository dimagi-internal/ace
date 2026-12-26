#!/usr/bin/env python3
"""Stop guard: a reply keeps to the length its prompt asked for.

A dispatched check says how long its reply may be ("Reply under 300 words") because another agent
or a busy person reads it. A dispatched prompt loads no skill, so no written rule reaches it, and a
model does not count its own words. This counts them.

It blocks a stop once (`stop_hook_active` → never loop), when the latest prompt limits the REPLY in
words and the final message is more than a tenth over. A limit on something else ("slides under 30
words") is not a limit on the reply and is ignored. Machine-wide, like every plugin hook, so silent
outside a canopy turn of ACE's own. Any error → exit 0. `ACE_REPLY_LENGTH_GUARD=off` disables it.

STDLIB ONLY: it runs under whatever python3 is on PATH.
"""
from __future__ import annotations

import json
import os
import re
import sys

from labs_access_guard import _blocks, _load

# The reply named first, then the limit, in one sentence.
LIMIT = re.compile(
    r"\b(?:reply|replies|answer|respond|response|report back)\b[^.\n?!]{0,60}?"
    r"(?:\b(?:under|below|within|max(?:imum)?(?: of)?|at most|up to|no more than|less than|fewer than)|[<≤])"
    r"\s*~?(\d[\d,]*)\s+words\b"
    r"|\b(?:reply|replies|answer|respond|response|report back)\b[^.\n?!]{0,60}?"
    r"\b(\d[\d,]*)\s+words\s+(?:or (?:fewer|less)|max(?:imum)?|at most)\b",
    re.I,
)
SLACK = 1.1

REASON = """ace reply_length_guard: the prompt asked for a reply of at most {limit} words and yours is {count}. Give the whole answer again within {limit}: the verdicts first, then only the evidence that decides each one. Name anything you leave out in one line. Do not mention this check."""


def latest_prompt(path) -> str:
    text = ""
    with open(path, encoding="utf-8") as fh:
        for line in fh:
            try:
                rec = json.loads(line)
            except ValueError:
                continue
            if not isinstance(rec, dict) or rec.get("type") != "user":
                continue
            if any(rec.get(k) for k in ("isMeta", "isSidechain", "isCompactSummary")):
                continue
            blocks = _blocks(rec)
            if any(b.get("type") == "tool_result" for b in blocks):
                continue
            said = "\n".join(str(b.get("text") or "") for b in blocks if b.get("type") == "text")
            text = said or text
    return text


def asked_limit(prompt: str) -> int:
    """The tightest limit on the reply the prompt states; 0 when it states none."""
    found = [int((a or b).replace(",", "")) for a, b in LIMIT.findall(prompt)]
    return min(found, default=0)


def main() -> int:
    try:
        data = json.load(sys.stdin)
        env = os.environ
        if data.get("stop_hook_active") or env.get("ACE_REPLY_LENGTH_GUARD", "").lower() == "off":
            return 0
        if env.get("CANOPY_AGENT") != "ace" or not _load(env.get("CANOPY_CALLER")):
            return 0
        final = data.get("last_assistant_message")
        limit = asked_limit(latest_prompt(data.get("transcript_path") or ""))
        count = len(final.split()) if isinstance(final, str) else 0
        if limit and count > limit * SLACK:
            print(json.dumps({"decision": "block", "reason": REASON.format(limit=limit, count=count)}))
    except Exception:  # noqa: BLE001 — never wedge a session on a broken guard
        return 0
    return 0


if __name__ == "__main__":
    sys.exit(main())

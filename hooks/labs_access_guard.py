#!/usr/bin/env python3
"""Stop guard: ACE may not finish a turn on "I can't see it" without asking for access.

ACE's labs account (ace@dimagi-ai.com) is a member of a handful of orgs. When labs refuses it a
programme, opportunity or workflow, the person who asked can lend their view: a one-hour, read-only
temporary labs token (`skills/_acting-as-you.md` § Short-lived access). Of 91 dispatched
checks from 24 November to 23 December 2026, labs refused ACE's account in 41 and not one asked.
They answered CANNOT CHECK. The rule existed, but a dispatched prompt loads no skill, so prose alone did
not reach it.

This hook reads what labs answered, not how the reply is worded. It blocks a stop, once
(`stop_hook_active` → never loop), when since the latest prompt:

  - a call on ACE's OWN labs connection was refused for access, and the same record was not then
    read another way (a wrong scope answers "not found" too), and
  - `request_agent_token.py ask` or `collect` was not run; or it was, and the approval link it
    printed reached nobody (not in the reply, not in any later message sent).

Being refused does not always matter to the answer, so the block says how to finish when it
doesn't. It never asks labs or a person for anything itself.

Machine-wide, like every plugin hook, so it is silent outside a canopy turn of ACE's own
(CANOPY_AGENT=ace and a caller envelope), when no person is behind the turn, in a confined turn
(which cannot run the script), and on a connect-labs page, where ACE reaches labs only as the
person (`skills/_labs-on-a-page.md`). Any error → exit 0. `ACE_LABS_ACCESS_GUARD=off` disables it.

STDLIB ONLY: it runs under whatever python3 is on PATH.
"""
from __future__ import annotations

import json
import os
import re
import sys

# ACE's own connection only. `mcp__connect_labs__*` is usually the person's: a refusal there is
# their own access, which their token would not widen.
LABS_TOOL = re.compile(r"^mcp__plugin_ace_connect-labs__")

# What labs says when the account, not the request, is the problem. Taken from the refusals in
# those sessions (test/hooks/labs-access-guard.test.ts lists them).
REFUSED = re.compile(
    r"not_found_or_no_access|\bnot_held\b"
    r"|do(?:es)? not have access|not accessible to your account"
    r"|404 Not Found' for url 'https://connect\.dimagi\.com/export/"
    r"|No semantic registry with id|could not be read under (?:program|opportunity)_id"
    r"|do not hold every one of its sources",
    re.I,
)

# The most specific id names the record: a workflow refused under a programme and then read under
# its opportunity is not a refusal.
RECORD_IDS = ("workflow_id", "pipeline_id", "registry_id", "space_id", "run_id")
SCOPE_IDS = ("opportunity_id", "opportunity_ids", "program_id", "organization_id")

TOKEN_SCRIPT = re.compile(r"request_agent_token\.py['\"]?\s+(?:ask|collect)\b")
APPROVE_URL = re.compile(r'"approve_url":\s*"([^"\s]+)"')

REASON = """ace labs_access_guard: labs refused ACE's own account ({what}) and nobody was asked for access. "CANNOT CHECK" for lack of access is not a finished answer until the person has been asked. Asking is allowed in a read-only, "change nothing" or unattended task: it changes nothing and they decide.

If your answer depends on it, do this now (skills/_acting-as-you.md § Dispatched):
  gh api repos/dimagi-internal/connect-labs/contents/.claude/skills/labs-token-setup/request_agent_token.py -H 'Accept: application/vnd.github.raw' > <scratchpad>/request_agent_token.py
  python3 <scratchpad>/request_agent_token.py ask https://labs.connect.dimagi.com --reason "<what you will read, and why; max 200 characters>"
The default level never shows user visit data. Add `--level full` only if the question needs visit rows.
{deliver}
Then give your whole answer again, with what you could check, what waits on the approval, and the approve_url. Do not wait for the approval in this turn.

If your answer does not depend on it, give your answer again and say in one line why the refused read does not matter."""

DELIVER_PARENT = (
    "Send the approve_url to the conversation that dispatched you at once: report_back_to_parent, "
    'kind "blocked", turn_id {turn}.'
)
DELIVER_REPLY = (
    "Nothing dispatched you from a canopy conversation, so your reply is the only way the link "
    "reaches them. Say it is open for 30 minutes and that after approving they run: "
    '`canopy agent reply {turn} --prompt "approved"` (or answer in this session), and you finish.'
)
UNSENT = """ace labs_access_guard: you asked for labs access but the approval link reached nobody: {url}
{deliver}
Then give your whole answer again with the link in it."""


def _load(path):
    try:
        with open(path, encoding="utf-8") as fh:
            rec = json.load(fh)
    except (OSError, TypeError, ValueError):
        return None
    return rec if isinstance(rec, dict) else None


def envelope(env):
    """The caller envelope, when this is a turn the guard applies to; else None."""
    if env.get("ACE_LABS_ACCESS_GUARD", "").lower() == "off" or env.get("CANOPY_AGENT") != "ace":
        return None
    if env.get("CANOPY_PAGE_SITE", "").strip() == "connect-labs":
        return None
    rec = _load(env.get("CANOPY_CALLER"))
    if not rec or rec.get("profile") != "full":
        return None
    return rec if (rec.get("who") or {}).get("kind") == "user" else None


def _blocks(rec):
    content = (rec.get("message") or {}).get("content")
    if isinstance(content, str):
        return [{"type": "text", "text": content}]
    return [b for b in content or [] if isinstance(b, dict)]


def _text(content) -> str:
    if isinstance(content, str):
        return content
    return "\n".join(str(b.get("text") or "") for b in content or [] if isinstance(b, dict))


def this_turn(path):
    """(kind, block) pairs since the latest prompt: kind is `assistant` or `user`."""
    out = []
    with open(path, encoding="utf-8") as fh:
        for line in fh:
            try:
                rec = json.loads(line)
            except ValueError:
                continue
            if not isinstance(rec, dict) or rec.get("type") not in ("user", "assistant"):
                continue
            blocks = _blocks(rec)
            if (
                rec["type"] == "user"
                and not any(rec.get(k) for k in ("isMeta", "isSidechain", "isCompactSummary"))
                and any(b.get("type") == "text" for b in blocks)
                and not any(b.get("type") == "tool_result" for b in blocks)
            ):
                out = []
                continue
            out.extend((rec["type"], b) for b in blocks)
    return out


def _record(name, args):
    for ids in (RECORD_IDS, SCOPE_IDS):
        named = [(k, json.dumps(args[k])) for k in ids if args.get(k)]
        if named:
            return named[0]
    return (name, "")


def review(entries, final_text=""):
    """What is left undone: ("", "") nothing, ("ask", what) or ("unsent", url)."""
    uses, refused = {}, {}
    ran_script, url, sent = False, "", False
    for kind, block in entries:
        btype = block.get("type")
        if btype == "tool_use":
            name, args = str(block.get("name") or ""), block.get("input") or {}
            uses[block.get("id")] = (name, args)
            if TOKEN_SCRIPT.search(str(args.get("command") or "")):
                ran_script = True
            elif url and url in json.dumps(args):
                sent = True
        elif btype == "tool_result":
            name, args = uses.get(block.get("tool_use_id"), ("", {}))
            text = _text(block.get("content"))
            if LABS_TOOL.match(name):
                key = _record(name, args)
                if not block.get("is_error"):
                    refused.pop(key, None)
                elif REFUSED.search(text):
                    refused[key] = f"{name.rsplit('__', 1)[-1]} {key[0]} {key[1]}".strip()
            elif TOKEN_SCRIPT.search(str(args.get("command") or "")):
                found = APPROVE_URL.search(text)
                if found:
                    url, sent = found.group(1), False
        elif btype == "text" and kind == "assistant" and url and url in str(block.get("text")):
            sent = True
    if url and not sent and url not in final_text:
        return "unsent", url
    if refused and not ran_script:
        what = list(refused.values())
        more = f" and {len(what) - 3} more" if len(what) > 3 else ""
        return "ask", ", ".join(what[:3]) + more
    return "", ""


def main() -> int:
    try:
        data = json.load(sys.stdin)
        if data.get("stop_hook_active"):
            return 0
        caller = envelope(os.environ)
        if not caller:
            return 0
        final = data.get("last_assistant_message")
        todo, detail = review(
            this_turn(data.get("transcript_path") or ""), final if isinstance(final, str) else ""
        )
        if not todo:
            return 0
        parent = (caller.get("who") or {}).get("parent") or {}
        deliver = (DELIVER_PARENT if parent.get("session") else DELIVER_REPLY).format(
            turn=caller.get("turn_id") or "<this turn's id>"
        )
        reason = (
            UNSENT.format(url=detail, deliver=deliver)
            if todo == "unsent"
            else REASON.format(what=detail, deliver=deliver)
        )
        print(json.dumps({"decision": "block", "reason": reason}))
    except Exception:  # noqa: BLE001 — never wedge a session on a broken guard
        return 0
    return 0


if __name__ == "__main__":
    sys.exit(main())

#!/usr/bin/env python3
"""Stop guard: ACE may not hand over a link to our own pages that it has not opened.

`bin/ace-email` has refused such an email since November 2026. A reply in Slack or chat, a document
and a deck had only the sentence in `skills/_verify-before-send.md`, and people kept getting links
that opened on the wrong page. This is the same check (`bin/link_verification.py`, receipts written
by `bin/ace-verify-links`) for those: it blocks a stop, once (`stop_hook_active` → never loop), when
a link to one of our own pages was not opened and found right in the last day, and the link is

  - in the reply, or
  - in something this turn published: `canopy gdoc publish --md <file>`, a document made from
    Markdown, or the files of a claude.ai artifact.

A link the person gave ACE in this prompt is theirs, not one ACE hands over. Nor is the labs
approval link, which is only good for the person it was made for.

Machine-wide, like every plugin hook, so it is silent outside a full canopy turn of ACE's own that
a person is behind (the same test as labs_access_guard). It fetches nothing. Any error → exit 0.
`ACE_LINK_OPEN_GUARD=off` disables it.

STDLIB ONLY: it runs under whatever python3 is on PATH.
"""
from __future__ import annotations

import json
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [HERE, os.path.join(HERE, "..", "bin")]

import labs_access_guard as turn  # noqa: E402
import link_verification as links  # noqa: E402
import reply_length_guard as reply  # noqa: E402

GDOC = re.compile(r"\bgdoc\s+publish\b")
MD_FILE = re.compile(r"--md[=\s]+(?:\"([^\"]+)\"|'([^']+)'|(\S+))")
PUBLISHES = re.compile(r"(?:^|__)(?:drive_create_doc_from_markdown|publish_version|edit_version|publish_files|Artifact)$")
NOT_OURS_TO_OPEN = re.compile(r"/mcp/agent-request/")
MAX_FILE = 2_000_000

REASON = """ace link_open_guard: you are handing over {n} you have not opened{where}:
{listed}
A page that answers is not a page that shows what you promised, so open each one and find the words the reader is meant to see (skills/_verify-before-send.md). Write the links to a file, one on each line, then:
  {tool} --body-file <file>                       (lists them with their numbers)
  {tool} --body-file <file> --expect "1=<words the reader will see there>" ...
If one fails, correct the link, here and in what you published. If ACE's session has expired, sign in again (/ace:labs-login, /ace:connect-login). If a link still cannot be opened, leave it out, or say plainly beside it that you could not open it and why.
Then give your whole answer again."""


def _read(path, cwd):
    path = os.path.join(cwd or "", os.path.expanduser(path))
    try:
        if os.path.getsize(path) > MAX_FILE:
            return ""
        with open(path, encoding="utf-8") as fh:
            return fh.read()
    except (OSError, ValueError):
        return ""


def published(entries, cwd=""):
    """The text of what this turn put in front of people by a tool."""
    out = []
    for _, block in entries:
        if block.get("type") != "tool_use":
            continue
        name, args = str(block.get("name") or ""), block.get("input") or {}
        command = str(args.get("command") or "")
        if GDOC.search(command):
            out += [_read(next(filter(None, m)), cwd) for m in MD_FILE.findall(command)]
        elif PUBLISHES.search(name):
            out.append(json.dumps(args, ensure_ascii=False).replace('\\"', '"').replace("\\n", "\n"))
            files = [f.get("path") for f in args.get("files") or [] if isinstance(f, dict)] + [args.get("file_path"), args.get("localFilePath")]
            out += [_read(f, cwd) for f in files if isinstance(f, str) and re.search(r"\.(html?|md|json|txt)$", f)]
    return "\n".join(out)


def main() -> int:
    try:
        data = json.load(sys.stdin)
        if data.get("stop_hook_active") or os.environ.get("ACE_LINK_OPEN_GUARD", "").lower() == "off":
            return 0
        if not turn.envelope({**os.environ, "ACE_LABS_ACCESS_GUARD": ""}):
            return 0
        transcript = data.get("transcript_path") or ""
        final = data.get("last_assistant_message")
        final = final if isinstance(final, str) else ""
        given = set(links.extract_urls(reply.latest_prompt(transcript) or ""))

        def left(text):
            return [u for u in links.unopened_urls(text) if u not in given and not NOT_OURS_TO_OPEN.search(u)]

        said = left(final)
        made = [u for u in left(published(turn.this_turn(transcript), data.get("cwd") or "")) if u not in said]
        todo = said + made
        if not todo:
            return 0
        where = " (some are in what you published this turn)" if made else ""
        more = f"\n  and {len(todo) - 10} more" if len(todo) > 10 else ""
        print(json.dumps({"decision": "block", "reason": REASON.format(
            n="a link" if len(todo) == 1 else f"{len(todo)} links", where=where,
            listed="\n".join(f"  {u}" for u in todo[:10]) + more,
            tool=os.path.normpath(os.path.join(HERE, "..", "bin", "ace-verify-links")))}))
    except Exception:  # noqa: BLE001 — never wedge a session on a broken guard
        return 0
    return 0


if __name__ == "__main__":
    sys.exit(main())

"""Validate the PovGrad library install manifest with canopy-web's own validator.

Run from a canopy-web checkout's Python environment (see apps/povgrad-library/README.md):

    uv run --project <canopy-web> --directory <canopy-web> python <ace>/scripts/povgrad/validate_manifest.py <install.json> [<install.files.json>]

It calls `apps.workspace_apps.manifest.validate`, the one validator canopy runs on install,
and prints what it kept. It does not touch a database: the bundle's index (what
`bundles.attach` would store from the files) is computed here with canopy's own path and size
checks and digest, instead of storing blobs.
"""
import json
import os
import sys

import django

os.environ.setdefault("DJANGO_SETTINGS_MODULE", "config.settings.test")
django.setup()

import base64  # noqa: E402
import hashlib  # noqa: E402

from apps.workspace_apps import bundles  # noqa: E402
from apps.workspace_apps import manifest as mf  # noqa: E402

raw = json.load(open(sys.argv[1]))
raw.pop("bundle", None)
if len(sys.argv) > 2:
    files, total = {}, 0
    for i, item in enumerate(json.load(open(sys.argv[2]))):
        path = bundles.check_path(f"files[{i}].path", item.get("path"))
        data = base64.b64decode(item["content_base64"], validate=True) if "content_base64" in item else item["text"].encode()
        assert len(data) <= bundles.MAX_FILE_BYTES, f"{path} is over {bundles.MAX_FILE_BYTES} bytes"
        total += len(data)
        files[path] = hashlib.sha256(data).hexdigest()
    assert total <= bundles.MAX_BUNDLE_BYTES, f"the bundle is {total} bytes"
    raw["bundle"] = {"id": bundles.digest_of(files), "size": total, "files": sorted(files)}
    print("bundle", len(files), "files,", total, "bytes (max", bundles.MAX_BUNDLE_BYTES, ")")
out = mf.validate(raw)
print("VALID:", out["key"], out["version"])
print("collections", len(out["collections"]), "(max", mf.MAX_COLLECTIONS, ")",
      "most fields in one", max(len(c["fields"]) for c in out["collections"].values()), "(max", mf.MAX_FIELDS, ")")
print("actions", len(out["actions"]), "(max", mf.MAX_ACTIONS, ")", "pages",
      [(p["slug"], p.get("kind", "jsx"), p.get("entry") or len(p["code"].encode()), "nav" if p.get("nav", True) else "off-menu") for p in out["pages"]])
print("fixtures", {k: len(v) for k, v in out["fixtures"].items()}, "scenarios", len(out["scenarios"]))
print("host_events kept by this validator:", "host_events" in out)

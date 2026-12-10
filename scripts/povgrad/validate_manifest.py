"""Validate the PovGrad library install manifest with canopy-web's own validator.

Run from a canopy-web checkout's Python environment (see apps/povgrad-library/README.md):

    uv run --project <canopy-web> --directory <canopy-web> python <ace>/scripts/povgrad/validate_manifest.py <install.json>

It calls `apps.workspace_apps.manifest.validate`, the one validator canopy runs on install,
and prints what it kept. It does not touch a database.
"""
import json
import os
import sys

import django

os.environ.setdefault("DJANGO_SETTINGS_MODULE", "config.settings.test")
django.setup()

from apps.workspace_apps import manifest as mf  # noqa: E402

raw = json.load(open(sys.argv[1]))
out = mf.validate(raw)
print("VALID:", out["key"], out["version"])
print("collections", len(out["collections"]), "(max", mf.MAX_COLLECTIONS, ")",
      "most fields in one", max(len(c["fields"]) for c in out["collections"].values()), "(max", mf.MAX_FIELDS, ")")
print("actions", len(out["actions"]), "(max", mf.MAX_ACTIONS, ")", "pages",
      [(p["slug"], len(p["code"].encode())) for p in out["pages"]])
print("fixtures", {k: len(v) for k, v in out["fixtures"].items()}, "scenarios", len(out["scenarios"]))
print("host_events kept by this validator:", "host_events" in out)

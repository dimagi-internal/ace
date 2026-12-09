# Admin boundaries in Labs — sources, levels, and how to add one

How Labs knows the shape of a country's admin areas (region, district, ward/commune),
where each layer came from, and the procedure for adding a deeper one. Read this before
answering "do we have level 3 for X", loading a boundary layer, or building anything that
places points in areas (the area picker, "Where we work", microplans, targeting).

The code lives in `dimagi-internal/connect-labs`. Everything below names the file or
command to read, so check the code when it and this page disagree. The code wins.

## The one table, and what reads it

`labs.admin_boundaries.AdminBoundary` (`labs_admin_boundary`, PostGIS) holds every
loaded layer. Each row has an `iso_code` (alpha-3), an `admin_level` (0 = country,
1 = first subnational level, …), a `source` and a `boundary_id`, which is unique within
its source. Several **sources are alternative tessellations of the same land**: Nigeria's
wards exist as both `geopode` and `grid3`. So any count or join must use **one source per
(country, level)**, never a mix.

| Source (`AdminBoundary.source`) | What it is | Loader (`manage.py …`) |
|---|---|---|
| `geoboundaries` | geoBoundaries gbOpen (CC BY 4.0), any level the API has | `load_boundaries <ISO…> --levels N` (replaces that ISO+level's geoBoundaries rows only) |
| `hdx` | OCHA COD-AB from HDX (CC BY-IGO), the national statistics office's set | `load_hdx_cod <ISO> cod-ab-<iso>` (levels 1–4) or `--only-level 3 [4]`; `--supersede-source <src>` retires another source's layer at those levels |
| `geopode` | GeoPoDe (WHO), with populations; 11 countries | `load_geopode_from_drive` |
| `grid3` | GRID3's operational boundaries: Nigeria states, LGAs and wards (v4.0); DRC health zones and health areas (v9.0); Zambia districts | `load_grid3 --list` / `--all` / `<dataset…>` (`labs/admin_boundaries/grid3.py` lists every layer and why Burkina Faso's health districts are not loaded) |

## History: boundaries are versioned, never deleted (2026-12-09)

Each row records its `version` (GRID3's label, or the COD-AB release date, or a layer's last edit
date) and `superseded_at`. A reload goes through `AdminBoundary.replace_layer` /
`clear_layer_for`. A different release marks the old layer superseded and keeps it. A reload of
the release already current replaces it in place.

- **`AdminBoundary.objects` is the current layer only.** Maps, pickers, counts and spatial
  searches read it.
- **`AdminBoundary.all_versions` is everything.** Resolve a `boundary_id` stored by something
  made earlier (a microplan's ward, a campaign's region, an opp enrichment) with
  `AdminBoundary.lookup` / `lookup_one`: the current row wins, else the most recently
  superseded one.
- **Foreign keys** (`IndicatorValue.boundary`) resolve through `all_versions`.
- **`AdminBoundary.as_of(when)`** is the set Labs held at a moment.

Never `.delete()` boundary rows to reload them.

**Staying current:** beat `boundary-releases` (1st of each month) flags any GRID3 layer with a
newer versioned service and any COD-AB country whose HDX release is newer than the one loaded.
`ops_warehouse_status` lists these under `problems`. Run `boundary_releases` by hand to check now.

Consumers, and the level rule each applies:

- **Area picker / microplans / solicitations** (`microplans/core/admin_boundaries.py`,
  `BoundaryResolver`). Default order `labs, geopode, grid3, geoboundaries, overture`,
  where `labs` is the **union of every source**, deduplicated by name with
  `LABS_PROVIDER_PREFERENCE` (geopode > grid3 > geoboundaries). Per-country overrides are
  in `DEFAULT_COUNTRY_SOURCE_ORDER` (Niger, Somalia: `hdx` first). A level is offered only
  if the chosen source covers ≥ 80% of the country's land (`MIN_LEVEL_COVERAGE`).
  **Children are listed by `parent_boundary_id`**, so a level-3 row without a parent link
  is invisible when someone drills down. Run `link_level3_parents` after every level-3 load.
- **Targeting / indicators** (`labs/indicators/boundaries.py`) reads `geoboundaries`
  levels **0–2 only** (`LEVELS`). ADM2 is deliberately loaded only where IGME publishes an
  ADM2 estimate, so never load geoBoundaries ADM2 just to give level 3 a parent: it
  changes targeting. `link_level3_parents` links to level 1 when a country has no level 2.
- **Where we work** (`pulse/where.py`) uses the deepest level ≤ the country's target
  (3, except Somalia = 2), one source per level (`choose_sources`: grid3 > geopode > hdx >
  geoboundaries at level 3). It is rebuilt nightly (`pulse_where_build`).

## Overture is not a level-3 source

Labs holds the whole Overture divisions theme (`microplans/core/overture.py`, snapshot
`2026-10-21.0`). The resolver maps level 1 → `region`, 2 → `county`, 3 → `locality`. But
Overture's `locality` is towns and villages, not an admin layer. Measured on the
2026-10-21.0 release (share of each country's land, maritime excluded), across 56 countries:

- `region` and `county` are complete (≥ 80% of the land) in **50 countries**.
- `localadmin`, Overture's real third admin level, is complete only in **Morocco and
  Senegal**, and the resolver does not read it.
- `locality` covers the whole country only where it is effectively a commune layer
  (Algeria, Tunisia, Morocco, Pakistan, Cameroon, Rwanda, Senegal, Comoros, Equatorial Guinea, Mauritius, São Tomé). Elsewhere it
  is a scatter: Kenya 59%, Nigeria 42%, Somalia 0%. The 80% gate hides it.

So treat Overture as a level 1–2 source.

## The rule for a country's third level

1. **One level-3 layer per country.** Never load a second source's level 3 for a country
   that has one; the merged picker would list every ward twice.
2. Prefer **OCHA COD-AB** level 3 where it has one at the same administrative level
   (`--only-level 3 --supersede-source geoboundaries`). It is the national statistics
   office's set and the most recently released (2026-12-08 for most of Africa).
3. Otherwise use **geoBoundaries gbOpen ADM3**, but check its names first:
   - match each polygon to the COD-AB unit at the same place;
   - or check a few known towns land in their own named unit.

   On 2026-12-09 geoBoundaries' Burkina Faso and Malawi ADM3 had names attached to the wrong
   polygons; the polygon containing Ouagadougou was labelled "Bereba". Côte d'Ivoire and
   Cameroon had garbled names (`ComoÃ©`), and Sierra Leone's were truncated at 15 characters.
4. Then `link_level3_parents --iso <ISO>` (and `pulse_where_build` if you want "Where we
   work" refreshed before tonight).
5. "Third level" means **ADM3 in the source's own numbering**, which is not always what a
   programme calls its third tier:
   - Somalia's district is ADM2.
   - Uganda's ADM3 is the county; the sub-county is ADM4.
   - Nigeria's ward is ADM3.

   Say which one you loaded.

## How to check what is loaded (production)

Production is reached through `run-labs-command.yml` (GitHub Actions; output sealed to a
key the dispatcher holds, see that workflow's header). Dispatch and read it with
connect-labs' own `tools/run_labs_command.py "<command> <args>"` from a fresh clone: it makes
the one-off key, waits for the run and opens the sealed output locally. Prefer a reviewed
management command (e.g. `pulse_full_regrid --status` / `--coverage`) over `shell -c`.
Count rows by country, level and source:

```python
from django.db.models import Count
from connect_labs.labs.admin_boundaries.models import AdminBoundary
AdminBoundary.objects.values("iso_code", "admin_level", "source").annotate(n=Count("id"))
```

Run spatial work over **all of Africa** locally against Overture's public bucket
(`s3://overturemaps-us-west-2/release/<release>/theme=divisions/type=division_area/`),
not in the web task. The 4 GB Fargate task was OOM-killed (exit 137) doing it in one
query on 2026-12-03.

Public availability:

- geoBoundaries: `https://www.geoboundaries.org/api/current/gbOpen/ALL/ADM3/`
  (gbHumanitarian / gbAuthoritative return Not Found).
- COD-AB: HDX `package_show?id=cod-ab-<iso3>` → the `…geojson.zip` resource. List its
  `<iso>_adminN.geojson` members by reading only the zip's central directory over HTTP
  `Range`. HDX refuses `HEAD`, so start with `Range: bytes=0-0`.

## State on 2026-12-03 (Africa + India + Pakistan, 58 countries)

Before 2026-12-03 only Nigeria (geopode + grid3 wards), Niger (hdx communes) and Liberia
(geopode) had a level 3. On 2026-12-03:

- **geoBoundaries ADM3** (28 countries, 28,373 areas): AGO BDI BEN BFA CAF CIV CMR COM
  DZA ETH GIN GMB IND KEN MDG MLI MOZ MWI PAK RWA SEN SLE SYC TUN TZA UGA ZAF ZWE.
  Algeria and Burundi needed connect-labs#3404's fix for null `shapeName`. Every one
  was linked with `link_level3_parents`; 8 small islands have no containing parent.
- **COD-AB level 3** (`--only-level 3`, then linked) where geoBoundaries has none:
  Togo 373, South Sudan 512, Mauritania 238 (edge-matched file), Zambia 156
  (constituencies).
  - **DRC** was loaded and then **removed**: COD-AB's DRC "level 3" is the health zones
    (466 of 519 names match), which Labs already shows as DRC's level 2 (geopode). Its level 4
    (574 MB) was not checked for secteurs / chefferies.
  - **Egypt** is not loaded: its 5,716 COD-AB level-3 units (2017) carry Arabic names
    only, and `load_hdx_cod` requires the English `adm3_name`.
- **No public level 3** in either source: BWA COG CPV DJI ERI GAB GHA GNB GNQ LBY LSO
  MAR MUS NAM SDN SOM STP SWZ TCD. Morocco has Overture `localadmin` only.

## State on 2026-12-09 (latest releases)

- **GRID3 everywhere it publishes** (`load_grid3 --all`):
  - **Nigeria:**
    - wards v4.0: 9,307, replacing v1.0, which is kept as history; closes connect-labs#3401;
    - states: 37, release 2024-04-30;
    - LGAs: 774, release 2025-09-04.
  - **DRC:**
    - health zones v9.0: 519;
    - health areas v9.0: 9,665. This is DRC's first level 3, linked under GeoPoDe's health zones.
  - **Zambia:** districts, 116, release 2025-09-04.
- **Uganda:**
  - COD-AB 2026-12-08: 203 counties (ADM3) and 1,520 sub-counties (ADM4, linked to the counties);
  - geoBoundaries' 137 counties (2020) are kept as history.
- **COD-AB re-releases of 2026-12-08 loaded:** Niger (levels 1–3), Somalia (levels 1–2), and
  level 3 for Mauritania, South Sudan, Togo and Zambia. Earlier releases are kept as history.

## Fixes on 2026-12-09 (geoBoundaries level 3 audited against COD-AB)

Level 3 was replaced with COD-AB's 2026-12-08 release in six countries. The geoBoundaries sets
are kept as history.

| Country | What was wrong | Units before → after |
|---|---|---|
| Burkina Faso | names attached to the wrong polygons | 351 → 351 |
| Malawi | names attached to the wrong polygons | 245 → 432 |
| Côte d'Ivoire | 166 garbled names | 510 → 510 |
| Cameroon | 69 garbled names | 360 → 360 |
| Sierra Leone | names truncated at 15 characters | 165 → 209 |
| Ethiopia | 2016 woredas | 690 → 1,148 |

**Burkina Faso's level 2** is GRID3's 70 health districts (2022). 349 of the 351 communes lie in
one district; Ouagadougou and Bobo-Dioulasso span several.

**Matched or differing only in spelling:** Comoros, Guinea, Rwanda, Seychelles, South Africa,
Tanzania, Madagascar, Gambia, Senegal, Mozambique and Zimbabwe.

**Not comparable** (COD-AB's level 3 is a different administrative level): India, Pakistan,
Burundi and Tunisia. Tunisia's geoBoundaries level 3 is in Arabic script only.

## Open items

- **India showed no levels in the area picker**: Overture's area for India's outline is `NaN`, which hid every level. It is fixed by treating a non-finite area as unknown (connect-labs#3410).
- **Nigeria's v4.0 wards have no ward codes**, so their ids are `grid3-nga-ward-v4.0-<OBJECTID>`
  and the per-ward populations (keyed by ward code) stay on the v1.0 rows and GeoPoDe's wards.
  Microplans built on v1.0 ward ids still resolve them through `AdminBoundary.lookup`.
- **Where COD-AB is newer than the geoBoundaries ADM3 we loaded** (e.g. Ethiopia's
  geoBoundaries woredas date from 2016), replacing it is a per-country decision, by rule 1.
- **geoBoundaries level 3 is unaudited** for the countries above that COD-AB can't check.

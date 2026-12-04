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
| `hdx` | OCHA COD-AB from HDX (CC BY-IGO), the national statistics office's set | `load_hdx_cod <ISO> cod-ab-<iso>` (levels 1–3) or `--only-level 3` |
| `geopode` | GeoPoDe (WHO), with populations; 11 countries | `load_geopode_from_drive` |
| `grid3` | GRID3 Nigeria operational wards | `load_grid3_wards` (reads a v1.0 service that now needs a token, see Open items) |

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
2. Prefer **geoBoundaries gbOpen ADM3** when it exists. It is the same family as the
   levels 1–2 most countries already have.
3. Otherwise use **OCHA COD-AB** level 3, with `--only-level 3` unless the country already
   takes all its levels from `hdx`.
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

## Open items

- **India showed no levels in the area picker**: Overture's area for India's outline is `NaN`, which hid every level. It is fixed by treating a non-finite area as unknown (connect-labs#3410).
- **Nigeria wards are GRID3 v1.0**; GRID3's latest is v4.0 (9,335 wards, no ward codes).
  Swapping it changes ward ids that Microplans uses (connect-labs#3401).
- **Where COD-AB is newer than the geoBoundaries ADM3 we loaded** (e.g. Ethiopia's
  geoBoundaries woredas date from 2016), replacing it is a per-country decision, by rule 1.
- **Sub-county in Uganda** (ADM4) is not loaded. Load it from COD-AB or geoBoundaries
  ADM4 if a programme needs it.

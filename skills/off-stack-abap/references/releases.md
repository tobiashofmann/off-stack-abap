# ABAP releases supported by abaplint

abaplint describes the target system with two settings in `abaplint.json`:

```json
"syntax": { "version": { "release": "v758", "language": "Normal" } }
```

- **release**: which statements and expressions exist.
- **language**: the ABAP language version. It controls which restrictions apply.
  - `Normal`: full ABAP (Standard ABAP).
  - `Cloud`: ABAP for Cloud Development. Forbids `WRITE`, `CALL TRANSACTION`, non-released APIs and similar.
  - `KeyUser`: the stricter key-user extensibility subset.

The authoritative list is the release table in abaplint, [`packages/core/src/version.ts`](https://github.com/abaplint/abaplint/blob/main/packages/core/src/version.ts). `node scripts/setup.mjs --list-releases` prints the list from the installed `@abaplint/cli`. Before `npm install` has run, it prints a built-in snapshot instead.

## On-premise releases (use these for SAP NetWeaver / S/4HANA on-prem)

| `release` | SAP_BASIS / ABAP Platform | Typical product |
| --- | --- | --- |
| `v700` | 7.00 | NetWeaver 7.0 |
| `v701` | 7.01 | NetWeaver 7.0 EhP1 |
| `v702` | 7.02 | NetWeaver 7.0 EhP2 |
| `v710`, `v711`, `v720`, `v722`, `v730`, `v731` | 7.10 – 7.31 | NetWeaver 7.1 – 7.3 EhP1 |
| `v740sp02`, `v740sp05`, `v740sp08` | 7.40 SP02 / SP05 / SP08 | NetWeaver 7.40, Suite on HANA |
| `v750` | 7.50 | NetWeaver 7.50, S/4HANA 1511 |
| `v751` | 7.51 | S/4HANA 1610 |
| `v752` | 7.52 | S/4HANA 1709 |
| `v753` | 7.53 | S/4HANA 1809 |
| `v754` | 7.54 | S/4HANA 1909 |
| `v755` | 7.55 | S/4HANA 2020 |
| `v756` | 7.56 | S/4HANA 2021 |
| `v757` | 7.57 | S/4HANA 2022 |
| `v758` | 7.58 | S/4HANA 2023 |
| `v816` | 8.16 | S/4HANA 2025 |

`v750` – `v758` and `v816` are aliases. abaplint maps each one to the last cloud release with the same on-prem level; for example, `v758` equals `v793`.

## Cloud releases

The cloud releases are `v760` – `v796` and `v912` – `v918` (ABAP 7.60 – 9.18). Use one of them only to pin an exact BTP or S/4HANA Cloud release. For "always the current ABAP Cloud", use `release: "Newest"` with `language: "Cloud"`. That is what the old setting `"version": "Cloud"` meant.

## Special values

- `open-abap`: the dialect the transpiler implements. It is 7.02 plus a curated set of newer syntax. Choose it to lint exactly what the transpiler can run.
- `Newest`: always the latest syntax abaplint knows.

## Release vs. transpiler

The release applies to **abaplint only**. `abap_transpile.json` has no release field: the transpiler parses with its own open-abap scope. Code that lints cleanly for `v758` may still use syntax the transpiler does not support yet. In that case the transpile step reports the problem.

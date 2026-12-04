---
name: off-stack-abap
description: Set up or repair a repository for off-stack ABAP development, meaning ABAP written and tested without an SAP system. Use it when the user wants to lint ABAP with abaplint, transpile ABAP to JavaScript, run ABAP Unit tests on Node.js, measure ABAP code coverage, or generate ABAP Doc HTML, or asks to bootstrap or configure an ABAP project with abaplint and the abaplint transpiler. It creates or merges package.json, abaplint.json, abap_transpile.json, helper scripts, CI and README. It produces JUnit XML, CTRF JSON, c8 coverage, an Allure report and an ABAP Doc site.
---

# Off-stack ABAP setup

This skill sets up or repairs a repository so that ABAP code in `src/` can be linted, transpiled and unit tested without an SAP system. It is idempotent: running it again on a configured repo changes nothing, and existing settings are kept.

The toolchain:
- **abaplint** (`@abaplint/cli`) checks the code against the target ABAP release.
- **abaplint transpiler** (`@abaplint/transpiler-cli`, `@abaplint/runtime`) turns ABAP into JavaScript.
- **open-abap** (`open-abap-core`, `open-abap-seo`) is the runtime library. It provides `cl_abap_unit_assert` and the other standard classes.
- **c8** measures code coverage and maps it back to the `.abap` files through source maps.
- **Allure** builds an HTML test report.

All paths below are relative to this skill's folder, the one that holds this `SKILL.md`. Resolve them to absolute paths before running anything. The commands run in the **target repository**: the user's current project, unless they name another one.

## Workflow

### 1. Check prerequisites
Run `node --version` and `git --version`.
- **Node.js 22 or later is required**, because `@abaplint/transpiler-cli` needs Node 22.
- **git and network access are needed.** On every lint and transpile run, abaplint clones `abaplint/deps` and the transpiler clones the open-abap libs.

If either is missing, stop and tell the user what to install.

### 2. Inspect the target repository
Look for:
- `package.json`, `abaplint.json` (or `.jsonc`/`.json5`), `abap_transpile.json`, `.gitignore`, `README.md`, `.github/workflows/`
- an existing `src/` folder and any `.abap` files, including files outside `src/`
- `.abapgit.xml` and its `STARTING_FOLDER`

Briefly tell the user what already exists, so they know the skill will merge into it rather than replace it.

### 3. Ask for the target ABAP release (required, always ask)
Ask which ABAP release the code must run on. Never assume one. Offer this short list, and also accept any other release listed by `node scripts/setup.mjs --list-releases`:

| Choice | `--release` | `--language` |
| --- | --- | --- |
| S/4HANA 2023 / ABAP Platform 7.58 | `v758` | `Normal` |
| S/4HANA 2022 / 7.57 | `v757` | `Normal` |
| S/4HANA 2021 / 7.56 | `v756` | `Normal` |
| S/4HANA 2020 / 7.55 | `v755` | `Normal` |
| NetWeaver 7.50 | `v750` | `Normal` |
| NetWeaver 7.40 SP08 | `v740sp08` | `Normal` |
| NetWeaver 7.02 | `v702` | `Normal` |
| S/4HANA 2025 / ABAP Platform 8.16 | `v816` | `Normal` |
| ABAP Cloud (BTP ABAP Environment, S/4HANA Cloud) | `Newest` | `Cloud` |
| Tier-1 "ABAP Cloud" rules on an on-prem release | the release, e.g. `v758` | `Cloud` |
| open-abap dialect (702 plus selected newer syntax) | `open-abap` | `Normal` |

`references/releases.md` explains the release numbers and the language setting in more detail. Ask about the error namespace only if the user's objects are not in Z/Y; the default is `^(Z|Y|LCL_|TY_|LIF_)`.

The release is written to `abaplint.json` only. The transpiler has no release setting, because it always accepts the open-abap syntax. Code that uses syntax newer than the transpiler supports fails to transpile, even when lint passes.

### 4. Preview, then apply
```sh
node <skill>/scripts/setup.mjs --dir <repo> --release <release> --language <language> --dry-run
```
Show the user the list of changes. Then run the same command without `--dry-run`.

- **Exit code 3:** `abaplint.json` already has a different `syntax.version`. The existing version was kept; all other changes were applied, unless this was a `--dry-run`. Ask the user whether to replace the version, and if yes, rerun with `--force-release`.
- **`warn` lines** (an outdated dependency, an existing script that differs, ABAP files outside `src/`, a `kernel.allow` list without `^CL_`/`^KERNEL_`): pass them on to the user. Do not "fix" their existing settings without asking.
- **`*.new` files** next to `tools/abap/*.mjs`: the user changed a helper script. Show them the diff and let them decide.
- **Extras the user does not want:** skip them with `--no-ci`, `--no-vscode`, `--no-readme` or `--no-sample`.

### 5. Install dependencies
Run `npm install` in the target repository.

### 6. Verify
```sh
node <skill>/scripts/verify.mjs --dir <repo>
```
This runs `npm run abap:all` (lint, transpile, ABAP Unit with coverage, Allure, ABAP Doc) and checks that every artifact exists.
- If lint fails, show the abaplint findings. A common cause is code that uses syntax newer than the chosen release.
- If tests fail, show the failing test names and messages from `ctrf/ctrf-report.json`.

### 7. Report to the user
Tell the user:
- which files were created or updated
- the chosen release and language
- the test and coverage summary
- where the reports are
- the commands they will use from now on: `npm run abap:all`, `abap:test`, `abap:lint`

## What gets set up

| File | Purpose |
| --- | --- |
| `package.json` | devDependencies `@abaplint/cli`, `@abaplint/transpiler-cli`, `@abaplint/runtime`, `c8`, `allure`; scripts `abap:lint`, `abap:transpile`, `abap:patch-runner`, `abap:unit`, `abap:test`, `abap:coverage`, `abap:test:coverage`, `abap:report`, `abap:docs`, `abap:all`. `lint`, `test` and `start` are added only when missing; `engines.node >=22` |
| `abaplint.json` | `files: /src/**/*.*`, dependency `https://github.com/abaplint/deps`, `syntax.version {release, language}`, error namespace, base rule set |
| `abap_transpile.json` | `input_folder: src`, `output_folder: output`, libs `https://github.com/open-abap/open-abap-core` and `https://github.com/open-abap/open-abap-seo`, `write_unit_tests`, `write_source_map` |
| `tools/abap/patch-runner.mjs` | Patches the generated `output/index.mjs` runner. It collects per-test results as JSON, captures failures with expected and actual values, and returns a non-zero exit code on failure |
| `tools/abap/run-unit.mjs` | Runs the tests and writes `test-results/abap-unit-junit.xml`, `ctrf/ctrf-report.json` and `allure-results/` |
| `tools/abap/generate-abap-doc.mjs` | Builds a JSDoc-like HTML site in `abap-docs/` from ABAP Doc (`"!`) in classes and interfaces |
| `src/zcl_test.clas*.abap` | Sample class and ABAP Unit test, added **only** when `src/` has no `.abap` files |
| `.gitignore` | Generated folders |
| `.github/workflows/abap.yml` | CI: lint, test with coverage, reports uploaded as artifacts |
| `.vscode/extensions.json` | Recommends the abaplint extension |
| `README.md` | Section between `<!-- off-stack-abap:start -->` and `<!-- off-stack-abap:end -->` markers; refreshed on later runs |

## Conventions for ABAP code in `src/`
Files use the abapGit layout:
- `zcl_x.clas.abap` (class), `zcl_x.clas.testclasses.abap` (unit tests), `zcl_x.clas.locals_imp.abap`
- `zif_x.intf.abap` (interface)
- `zx.prog.abap` (program)
- function groups as abapGit `.fugr.*` files

An abapGit `.xml` file next to each object is optional for abaplint and the transpiler.

## Known limitations
- The transpiler supports the open-abap language scope, not every statement. Unsupported statements fail at transpile time or raise a runtime error, because `unknownTypes` is `runtimeError`.
- Database access, RFC, the UI and most SAP-specific APIs are not available. Keep business logic in classes that can be tested on their own.
- **Coverage:** a method with parameters that is never called can be reported as covered. The transpiler's source map has no entry for the generated function header, so c8 cannot place the zero-count range. Untaken branches inside methods that are called are reported correctly. Tell the user about this when they rely on the coverage numbers.
- `generate-abap-doc.mjs` documents global classes and interfaces only.

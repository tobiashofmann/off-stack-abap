# off-stack-abap skill

An agent skill that sets up a repository for **off-stack ABAP development**: writing, linting and unit testing ABAP code without an SAP system.

## Install

```sh
npx skills add tobiashofmann/off-stack-abap
```

Then ask your agent, for example: *"Set up this repo for off-stack ABAP development"*.

## What the skill does

1. Checks the prerequisites: Node.js 22 or later, and git.
2. Asks for the **target ABAP release**: any release abaplint supports, plus the language version (Normal, Cloud or KeyUser).
3. Creates the following files, or merges into existing ones:
   - `package.json`, with `@abaplint/cli`, `@abaplint/transpiler-cli`, `@abaplint/runtime`, `c8`, `allure` and the `abap:*` scripts
   - `abaplint.json`, with the release and the `abaplint/deps` dependency
   - `abap_transpile.json`, with the libraries `open-abap-core` and `open-abap-seo`
   - helper scripts in `tools/abap/` for the ABAP Unit runner, the reports and ABAP Doc
   - `src/`, including a sample class with a unit test when the folder is empty
   - `.gitignore`, a GitHub Actions workflow, a VS Code recommendation and a README section
4. Installs the dependencies and runs the whole pipeline to verify the setup.

Running the pipeline produces:

| Output | Content |
| --- | --- |
| `test-results/abap-unit-junit.xml` | ABAP Unit results (JUnit XML) |
| `ctrf/ctrf-report.json` | ABAP Unit results ([CTRF](https://ctrf.io)) |
| `coverage/` | c8 coverage (HTML + lcov), mapped back to the `.abap` sources |
| `allure-report/` | Allure test report |
| `abap-docs/` | ABAP Doc as a static HTML site |

The skill's own scripts can also be run directly:

```sh
node skills/off-stack-abap/scripts/setup.mjs --release v758 --dry-run
node skills/off-stack-abap/scripts/setup.mjs --list-releases
node skills/off-stack-abap/scripts/verify.mjs
```

The skill builds on [abaplint](https://github.com/abaplint/abaplint), the [abaplint transpiler](https://github.com/abaplint/transpiler) and [open-abap](https://github.com/open-abap). The sample project [off-stack-abap](https://github.com/tobiashofmann/off-stack-abap) shows a working setup.

## License

Apache-2.0

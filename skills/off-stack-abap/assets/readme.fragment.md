<!-- off-stack-abap:start -->
## Off-stack ABAP development

ABAP code in `src/` is developed without an SAP system. [abaplint](https://github.com/abaplint/abaplint) checks it against ABAP release **{{RELEASE}}** (language **{{LANGUAGE}}**). The [abaplint transpiler](https://github.com/abaplint/transpiler) turns it into JavaScript, and ABAP Unit tests run on Node.js with [open-abap](https://github.com/open-abap/open-abap-core) as the runtime library.

Prerequisites: Node.js 22 or later, git, and network access on the first run, because `abaplint/deps` and `open-abap` are cloned.

```sh
npm ci
npm run abap:all
```

| Command | What it does |
| --- | --- |
| `npm run abap:lint` | Lint the ABAP sources (`abaplint.json`) |
| `npm run abap:transpile` | Transpile ABAP to JavaScript into `output/` (`abap_transpile.json`) |
| `npm run abap:test` | Transpile, then run ABAP Unit and write JUnit, CTRF and Allure results |
| `npm run abap:test:coverage` | Same as `abap:test`, plus c8 code coverage mapped back to the `.abap` files |
| `npm run abap:report` | Build the Allure HTML report |
| `npm run abap:docs` | Build an HTML page from ABAP Doc comments |
| `npm run abap:all` | All of the above, in order |

Generated files:

- `test-results/abap-unit-junit.xml`: ABAP Unit results as JUnit XML
- `ctrf/ctrf-report.json`: ABAP Unit results in [CTRF](https://ctrf.io) format
- `coverage/index.html`, `coverage/lcov.info`: code coverage
- `allure-report/index.html`: Allure test report
- `abap-docs/index.html`: ABAP Doc as HTML
<!-- off-stack-abap:end -->

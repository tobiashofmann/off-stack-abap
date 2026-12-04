#!/usr/bin/env node
// off-stack-abap setup: scaffolds or merges everything needed for off-stack ABAP development
// into a (new or existing) repository. Zero dependencies, idempotent, never blindly overwrites.
//
// Usage:
//   node setup.mjs --release <release> [--language Normal|Cloud|KeyUser] [options]
//
// Options:
//   --release <r>          Target ABAP release for abaplint (required), e.g. v758, v757, v702, open-abap, Newest
//   --language <l>         Normal (default), Cloud or KeyUser
//   --namespace <regex>    abaplint errorNamespace (default ^(Z|Y|LCL_|TY_|LIF_))
//   --dir <path>           Target repository (default: current directory)
//   --dry-run              Only report what would change
//   --force-release        Replace an existing, different syntax.version in abaplint.json
//   --no-ci --no-vscode --no-readme --no-sample   Skip optional extras
//   --list-releases        Print the supported releases and exit
//   --json                 Print the change report as JSON
//
// Exit codes: 0 ok, 1 error, 3 confirmation needed (existing release differs, rerun with --force-release)

import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SKILL_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ASSETS = path.join(SKILL_DIR, "assets");

const DEV_DEPENDENCIES = {
  "@abaplint/cli": "^2.120.132",
  "@abaplint/transpiler-cli": "^2.14.42",
  "@abaplint/runtime": "^2.14.42",
  "c8": "^12.0.0",
  "allure": "^3.33.0"
};

const TOOLS_DIR = "tools/abap";

const SCRIPTS = {
  "abap:lint": "abaplint",
  "abap:transpile": "abap_transpile",
  "abap:patch-runner": `node ${TOOLS_DIR}/patch-runner.mjs output/index.mjs`,
  "abap:unit": `node ${TOOLS_DIR}/run-unit.mjs`,
  "abap:test": "npm run abap:transpile && npm run abap:patch-runner && npm run abap:unit",
  "abap:coverage": `c8 --all --include "output/project/**/*.mjs" --exclude "output/**/*.testclasses.mjs" --reporter=text --reporter=html --reporter=lcov node ${TOOLS_DIR}/run-unit.mjs`,
  "abap:test:coverage": "npm run abap:transpile && npm run abap:patch-runner && npm run abap:coverage",
  "abap:report": "allure generate allure-results -o allure-report --clean",
  "abap:docs": `node ${TOOLS_DIR}/generate-abap-doc.mjs src abap-docs`,
  "abap:all": "npm run abap:lint && npm run abap:test:coverage && npm run abap:report && npm run abap:docs"
};

// Generic script names that are only set when the repository does not define them yet.
const DEFAULT_SCRIPTS = {
  lint: "npm run abap:lint",
  test: "npm run abap:test",
  start: "npm run abap:all"
};

const TRANSPILE_LIBS = [
  "https://github.com/open-abap/open-abap-core",
  "https://github.com/open-abap/open-abap-seo"
];

const ABAPLINT_DEPS = {
  url: "https://github.com/abaplint/deps",
  folder: "/deps",
  files: "/src/**/*.*"
};

// Snapshot of abaplint's release table (packages/core/src/version.ts). The list from the
// installed @abaplint/cli takes precedence when node_modules is present.
const KNOWN_RELEASES = [
  "v700", "v701", "v702", "open-abap", "v710", "v711", "v720", "v722", "v730", "v731",
  "v740sp02", "v740sp05", "v740sp08",
  "v750", "v751", "v752", "v753", "v754", "v755", "v756", "v757", "v758", "v816",
  "v760", "v761", "v762", "v763", "v764", "v765", "v766", "v767", "v768", "v769",
  "v770", "v771", "v772", "v773", "v774", "v775", "v776", "v777", "v778", "v779",
  "v780", "v781", "v782", "v783", "v784", "v785", "v786", "v787", "v788", "v789",
  "v790", "v791", "v792", "v793", "v794", "v795", "v796",
  "v912", "v913", "v914", "v915", "v916", "v917", "v918", "Newest"
];
const LANGUAGES = ["Normal", "Cloud", "KeyUser"];
const DEFAULT_NAMESPACE = "^(Z|Y|LCL_|TY_|LIF_)";

// ---------------------------------------------------------------- arguments

const args = parseArgs(process.argv.slice(2));
const root = path.resolve(args.dir || process.cwd());
const dryRun = Boolean(args["dry-run"]);
const report = [];

if (args.help || args.h) {
  console.log(readFileSync(fileURLToPath(import.meta.url), "utf8").split("\n").slice(1, 21).map((l) => l.replace(/^\/\/ ?/, "")).join("\n"));
  process.exit(0);
}

const supported = supportedReleases(root);

if (args["list-releases"]) {
  console.log(`Supported releases (${supported.source}):`);
  console.log(supported.list.join(" "));
  console.log(`Languages: ${LANGUAGES.join(" ")}`);
  process.exit(0);
}

if (!args.release || args.release === true) {
  fail(`--release is required. Supported releases (${supported.source}):\n  ${supported.list.join(" ")}`);
}

let release = String(args.release).trim();
let language = String(args.language || "Normal").trim();

// Accept a few convenient spellings.
const releaseAlias = release.toLowerCase().replace(/[.\s]/g, "");
if (releaseAlias === "cloud" || releaseAlias === "btp" || releaseAlias === "steampunk") {
  release = "Newest";
  if (!args.language) language = "Cloud";
} else if (releaseAlias === "newest" || releaseAlias === "latest") {
  release = "Newest";
} else if (releaseAlias === "openabap") {
  release = "open-abap";
} else if (/^\d{3}(sp\d\d)?$/.test(releaseAlias)) {
  release = "v" + releaseAlias;
} else {
  release = release.startsWith("V") ? "v" + release.slice(1) : release;
}

if (!supported.list.includes(release)) {
  fail(`Unknown ABAP release "${args.release}". Supported releases (${supported.source}):\n  ${supported.list.join(" ")}`);
}
const languageMatch = LANGUAGES.find((l) => l.toLowerCase() === language.toLowerCase());
if (!languageMatch) {
  fail(`Unknown language "${language}". Use one of: ${LANGUAGES.join(", ")}`);
}
language = languageMatch;
const namespace = typeof args.namespace === "string" ? args.namespace : DEFAULT_NAMESPACE;

if (!existsSync(root) || !statSync(root).isDirectory()) {
  fail(`Target directory does not exist: ${root}`);
}

// ---------------------------------------------------------------- steps

checkNode();
let needsConfirmation = false;

setupPackageJson();
setupAbaplint();
setupTranspiler();
setupGitignore();
setupTools();
setupSrc();
if (!args["no-ci"]) setupCi();
if (!args["no-vscode"]) setupVscode();
if (!args["no-readme"]) setupReadme();
inspectAbapGit();

printReport();
process.exit(needsConfirmation ? 3 : 0);

// ---------------------------------------------------------------- package.json

function setupPackageJson() {
  const file = "package.json";
  const existing = readJson(file);
  const pkg = existing ?? {
    name: sanitizeName(path.basename(root)),
    version: "1.0.0",
    description: "ABAP project developed off-stack with abaplint and the abaplint transpiler",
    private: true,
    license: "UNLICENSED"
  };
  const changes = [];

  if (pkg.private === "true") {
    pkg.private = true;
    changes.push('fixed "private": "true" (string) to true');
  }

  pkg.engines ??= {};
  if (!pkg.engines.node) {
    pkg.engines.node = ">=22";
    changes.push("engines.node >=22");
  }

  pkg.scripts ??= {};
  for (const [name, command] of Object.entries(SCRIPTS)) {
    if (pkg.scripts[name] === undefined) {
      pkg.scripts[name] = command;
      changes.push(`script ${name}`);
    } else if (pkg.scripts[name] !== command) {
      note("warn", file, `script "${name}" differs from the skill default, kept as is (default: ${command})`);
    }
  }
  for (const [name, command] of Object.entries(DEFAULT_SCRIPTS)) {
    if (pkg.scripts[name] === undefined) {
      pkg.scripts[name] = command;
      changes.push(`script ${name}`);
    } else if (pkg.scripts[name] !== command) {
      note("info", file, `existing script "${name}" kept; use "${command}" for ABAP`);
    }
  }

  pkg.devDependencies ??= {};
  for (const [name, version] of Object.entries(DEV_DEPENDENCIES)) {
    const current = pkg.devDependencies[name] ?? pkg.dependencies?.[name];
    if (current === undefined) {
      pkg.devDependencies[name] = version;
      changes.push(`devDependency ${name}@${version}`);
    } else if (olderThan(current, version)) {
      note("warn", file, `${name}@${current} is older than the tested ${version}, kept as is`);
    }
  }

  if (!existing) {
    writeJson(file, pkg, "create", "new package.json");
  } else if (changes.length > 0) {
    writeJson(file, pkg, "update", changes.join(", "));
  } else {
    note("ok", file, "already configured");
  }
}

// ---------------------------------------------------------------- abaplint.json

function setupAbaplint() {
  const file = "abaplint.json";
  const template = JSON.parse(
    readFileSync(path.join(ASSETS, "abaplint.json"), "utf8")
      .replace("{{RELEASE}}", release)
      .replace("{{LANGUAGE}}", language)
      .replace("{{ERROR_NAMESPACE}}", namespace.replaceAll("\\", "\\\\"))
  );

  // Other config file names abaplint picks up.
  const alternatives = ["abaplint.jsonc", "abaplint.json5"].filter((f) => existsSync(path.join(root, f)));
  if (!existsSync(path.join(root, file)) && alternatives.length > 0) {
    note("warn", alternatives[0], "existing abaplint config in another format, not modified; adjust it manually (release, deps, files)");
    return;
  }

  const config = readJson(file);
  if (!config) {
    writeJson(file, template, "create", `release ${release}, language ${language}`);
    return;
  }

  const changes = [];
  config.global ??= {};
  if (!config.global.files) {
    config.global.files = "/src/**/*.*";
    changes.push("global.files /src/**/*.*");
  } else if (!String(config.global.files).startsWith("/src/")) {
    note("warn", file, `global.files is "${config.global.files}" (skill expects /src/**/*.*), kept as is`);
  }

  config.dependencies ??= [];
  const hasDeps = config.dependencies.some((d) => normalizeUrl(d.url) === normalizeUrl(ABAPLINT_DEPS.url));
  if (!hasDeps) {
    config.dependencies.push({ ...ABAPLINT_DEPS });
    changes.push("dependency abaplint/deps");
  }

  config.syntax ??= {};
  const wanted = { release, language };
  const current = config.syntax.version;
  if (current === undefined) {
    config.syntax.version = wanted;
    changes.push(`syntax.version ${release}/${language}`);
  } else if (!sameVersion(current, wanted)) {
    if (args["force-release"]) {
      config.syntax.version = wanted;
      changes.push(`syntax.version ${JSON.stringify(current)} -> ${release}/${language}`);
    } else {
      needsConfirmation = true;
      note("confirm", file, `syntax.version is ${JSON.stringify(current)}, requested ${release}/${language}. Rerun with --force-release to replace it`);
    }
  }
  if (!config.syntax.errorNamespace) {
    config.syntax.errorNamespace = namespace;
    changes.push("syntax.errorNamespace");
  }

  config.rules ??= {};
  for (const [rule, value] of Object.entries(template.rules)) {
    if (config.rules[rule] === undefined) {
      config.rules[rule] = value;
      changes.push(`rule ${rule}`);
    }
  }

  if (changes.length > 0) writeJson(file, config, "update", changes.join(", "));
  else note("ok", file, "already configured");
}

// ---------------------------------------------------------------- abap_transpile.json

function setupTranspiler() {
  const file = "abap_transpile.json";
  const template = JSON.parse(readFileSync(path.join(ASSETS, "abap_transpile.json"), "utf8"));
  const config = readJson(file);
  if (!config) {
    writeJson(file, template, "create", "open-abap-core + open-abap-seo, unit tests and source maps enabled");
    return;
  }

  const changes = [];
  const inputs = Array.isArray(config.input_folder) ? config.input_folder : [config.input_folder].filter(Boolean);
  if (!inputs.some((f) => f.replace(/^\.?\//, "").replace(/\/$/, "") === "src")) {
    inputs.push("src");
    changes.push("input_folder src");
  }
  config.input_folder = inputs;

  if (!config.output_folder) {
    config.output_folder = "output";
    changes.push("output_folder output");
  } else if (config.output_folder !== "output") {
    note("warn", file, `output_folder is "${config.output_folder}"; the abap:* npm scripts expect "output"`);
  }

  config.libs ??= [];
  for (const url of TRANSPILE_LIBS) {
    if (!config.libs.some((l) => normalizeUrl(l.url) === normalizeUrl(url))) {
      config.libs.push({ url });
      changes.push(`lib ${url.split("/").pop()}`);
    }
  }

  for (const flag of ["write_unit_tests", "write_source_map"]) {
    if (config[flag] !== true) {
      config[flag] = true;
      changes.push(`${flag} true`);
    }
  }

  config.options ??= {};
  for (const [key, value] of Object.entries(template.options)) {
    if (config.options[key] === undefined) {
      config.options[key] = value;
      changes.push(`options.${key}`);
    }
  }
  const allow = config.options.kernel?.allow;
  if (Array.isArray(allow)) {
    const missing = ["^CL_", "^KERNEL_"].filter((p) => !allow.some((a) => a.toUpperCase() === p));
    if (missing.length > 0) {
      note("warn", file, `options.kernel.allow lacks ${missing.join(", ")}: open-abap-core uses @KERNEL and will fail to transpile`);
    }
  }

  if (changes.length > 0) writeJson(file, config, "update", changes.join(", "));
  else note("ok", file, "already configured");
}

// ---------------------------------------------------------------- .gitignore

function setupGitignore() {
  const file = ".gitignore";
  const fragment = readFileSync(path.join(ASSETS, "gitignore.fragment"), "utf8").split("\n").filter((l) => l.trim() && !l.startsWith("#"));
  const existing = readText(file);
  const present = new Set((existing ?? "").split(/\r?\n/).map((l) => l.trim().replace(/^\//, "").replace(/\/$/, "")));
  const missing = fragment.filter((l) => !present.has(l.trim().replace(/^\//, "").replace(/\/$/, "")));
  if (missing.length === 0) {
    note("ok", file, "already configured");
    return;
  }
  const prefix = existing === null ? "" : existing.endsWith("\n") || existing === "" ? "\n" : "\n\n";
  const content = (existing ?? "") + prefix + "# off-stack ABAP (generated)\n" + missing.join("\n") + "\n";
  write(file, content, existing === null ? "create" : "update", `added ${missing.join(" ")}`);
}

// ---------------------------------------------------------------- helper scripts

function setupTools() {
  for (const name of ["patch-runner.mjs", "run-unit.mjs", "generate-abap-doc.mjs"]) {
    const target = `${TOOLS_DIR}/${name}`;
    const content = readFileSync(path.join(ASSETS, "tools", name), "utf8");
    const existing = readText(target);
    if (existing === null) {
      write(target, content, "create", "helper script");
    } else if (existing === content) {
      note("ok", target, "up to date");
    } else {
      write(`${target}.new`, content, "create", `${target} was modified locally; skill version written next to it for review`);
    }
  }
}

// ---------------------------------------------------------------- src

function setupSrc() {
  const src = path.join(root, "src");
  const abapFiles = existsSync(src) ? listFiles(src).filter((f) => f.endsWith(".abap")) : [];
  if (!existsSync(src)) {
    if (!dryRun) mkdirSync(src, { recursive: true });
    note("create", "src/", "source folder for ABAP files");
  }

  const stray = listFiles(root, ["node_modules", ".git", "src", "output", "deps"]).filter((f) => f.endsWith(".abap"));
  if (stray.length > 0) {
    note("warn", "*.abap", `ABAP files outside src/ are not linted or transpiled: ${stray.slice(0, 5).map((f) => path.relative(root, f)).join(", ")}${stray.length > 5 ? ", …" : ""}`);
  }

  if (abapFiles.length > 0) {
    note("ok", "src/", `${abapFiles.length} ABAP file(s) found, no sample added`);
    return;
  }
  if (args["no-sample"]) {
    note("warn", "src/", "no ABAP files yet: ABAP Unit has nothing to run until you add a class with test classes");
    return;
  }
  for (const name of ["zcl_test.clas.abap", "zcl_test.clas.testclasses.abap"]) {
    write(`src/${name}`, readFileSync(path.join(ASSETS, "sample", name), "utf8"), "create", "sample class with ABAP Unit test");
  }
}

// ---------------------------------------------------------------- extras

function setupCi() {
  const target = ".github/workflows/abap.yml";
  if (existsSync(path.join(root, target))) {
    note("ok", target, "exists, not modified");
    return;
  }
  write(target, readFileSync(path.join(ASSETS, "ci", "abap.yml"), "utf8"), "create", "GitHub Actions workflow");
}

function setupVscode() {
  const file = ".vscode/extensions.json";
  const wanted = JSON.parse(readFileSync(path.join(ASSETS, "vscode", "extensions.json"), "utf8")).recommendations;
  let config;
  try {
    config = readJson(file);
  } catch {
    note("warn", file, "could not be parsed (comments?), not modified; recommend larshp.vscode-abaplint manually");
    return;
  }
  if (!config) {
    writeJson(file, { recommendations: wanted }, "create", "recommends the abaplint extension");
    return;
  }
  config.recommendations ??= [];
  const missing = wanted.filter((w) => !config.recommendations.includes(w));
  if (missing.length === 0) {
    note("ok", file, "already recommends abaplint");
    return;
  }
  config.recommendations.push(...missing);
  writeJson(file, config, "update", `added ${missing.join(", ")}`);
}

function setupReadme() {
  const file = "README.md";
  // Describe the release that is actually configured (it may differ when --force-release was not given).
  const configured = readJson("abaplint.json")?.syntax?.version;
  const effective = dryRun || configured === undefined ? { release, language }
    : typeof configured === "string" ? { release: configured, language: "Normal" }
    : { release: configured.release ?? release, language: configured.language ?? "Normal" };
  const fragment = readFileSync(path.join(ASSETS, "readme.fragment.md"), "utf8")
    .replaceAll("{{RELEASE}}", effective.release)
    .replaceAll("{{LANGUAGE}}", effective.language)
    .trimEnd();
  const existing = readText(file);
  if (existing === null) {
    const title = `# ${readJson("package.json")?.name ?? path.basename(root)}\n\n`;
    write(file, title + fragment + "\n", "create", "README with off-stack ABAP section");
    return;
  }
  const start = existing.indexOf("<!-- off-stack-abap:start -->");
  const endMarker = "<!-- off-stack-abap:end -->";
  const end = existing.indexOf(endMarker);
  let content;
  if (start !== -1 && end > start) {
    content = existing.slice(0, start) + fragment + existing.slice(end + endMarker.length);
  } else {
    content = existing.replace(/\s*$/, "") + "\n\n" + fragment + "\n";
  }
  if (content === existing) note("ok", file, "section up to date");
  else write(file, content, "update", start !== -1 ? "refreshed off-stack ABAP section" : "appended off-stack ABAP section");
}

function inspectAbapGit() {
  const text = readText(".abapgit.xml");
  if (text === null) return;
  const folder = text.match(/<STARTING_FOLDER>([^<]*)<\/STARTING_FOLDER>/)?.[1];
  if (folder && folder.replace(/^\//, "").replace(/\/$/, "") !== "src") {
    note("warn", ".abapgit.xml", `STARTING_FOLDER is "${folder}", but the off-stack setup uses src/`);
  } else {
    note("ok", ".abapgit.xml", "STARTING_FOLDER matches src/");
  }
}

// ---------------------------------------------------------------- helpers

function supportedReleases(dir) {
  // The CLI bundles @abaplint/core; read the release names from the installed bundle.
  const bundle = path.join(dir, "node_modules", "@abaplint", "cli", "build", "cli.js");
  if (existsSync(bundle)) {
    try {
      const text = readFileSync(bundle, "utf8");
      const start = text.indexOf("const releaseDefsRaw");
      if (start !== -1) {
        const newest = text.indexOf('"Newest"', start);
        const section = text.slice(start, text.indexOf("]", newest) + 1);
        const list = [...section.matchAll(/\["([A-Za-z0-9-]+)",\s*\{/g)].map((m) => m[1]);
        const aliases = ["v750", "v751", "v752", "v753", "v754", "v755", "v756", "v757", "v758", "v816"];
        if (list.length > 10) {
          const pkg = JSON.parse(readFileSync(path.join(dir, "node_modules", "@abaplint", "cli", "package.json"), "utf8"));
          return { list: [...new Set([...list, ...aliases])], source: `installed @abaplint/cli ${pkg.version}` };
        }
      }
    } catch {
      // fall back to snapshot
    }
  }
  return { list: KNOWN_RELEASES, source: "abaplint release table snapshot" };
}

function sameVersion(current, wanted) {
  if (typeof current === "string") return current === wanted.release && wanted.language === "Normal";
  return current?.release === wanted.release && (current?.language ?? "Normal") === wanted.language;
}

function checkNode() {
  const major = Number(process.versions.node.split(".")[0]);
  if (major < 22) {
    note("warn", "node", `Node.js ${process.version} found; @abaplint/transpiler-cli requires >= 22`);
  }
}

function olderThan(current, wanted) {
  const v = (s) => (String(s).match(/(\d+)\.(\d+)\.(\d+)/) || []).slice(1).map(Number);
  const a = v(current);
  const b = v(wanted);
  if (a.length !== 3 || b.length !== 3) return false;
  for (let i = 0; i < 3; i++) {
    if (a[i] !== b[i]) return a[i] < b[i];
  }
  return false;
}

function normalizeUrl(url) {
  return String(url ?? "").toLowerCase().replace(/\.git$/, "").replace(/\/+$/, "");
}

function sanitizeName(name) {
  return name.toLowerCase().replace(/[^a-z0-9._-]+/g, "-").replace(/^[._-]+/, "") || "abap-project";
}

function listFiles(dir, skip = []) {
  const out = [];
  let entries = [];
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const entry of entries) {
    if (skip.includes(entry.name) || (entry.isDirectory() && entry.name.startsWith("."))) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...listFiles(full));
    else out.push(full);
  }
  return out;
}

function readText(rel) {
  const file = path.join(root, rel);
  return existsSync(file) ? readFileSync(file, "utf8") : null;
}

function readJson(rel) {
  const text = readText(rel);
  if (text === null) return null;
  try {
    return JSON.parse(text);
  } catch (error) {
    if (rel === ".vscode/extensions.json") throw error;
    fail(`${rel} is not valid JSON: ${error.message}`);
  }
}

function writeJson(rel, data, action, detail) {
  const existing = readText(rel);
  const indent = existing?.match(/^[ \t]+(?=")/m)?.[0] ?? "  ";
  write(rel, JSON.stringify(data, null, indent) + "\n", action, detail);
}

function write(rel, content, action, detail) {
  note(action, rel, detail);
  if (dryRun) return;
  const file = path.join(root, rel);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, content, "utf8");
}

function note(action, file, detail) {
  report.push({ action, file, detail });
}

function printReport() {
  if (args.json) {
    console.log(JSON.stringify({ root, release, language, dryRun, needsConfirmation, changes: report }, null, 2));
    return;
  }
  console.log(`off-stack-abap setup${dryRun ? " (dry run, nothing written)" : ""}`);
  console.log(`  target:   ${root}`);
  console.log(`  release:  ${release} (language ${language})`);
  console.log("");
  const width = Math.max(...report.map((r) => r.file.length));
  for (const r of report) {
    console.log(`  ${r.action.padEnd(7)} ${r.file.padEnd(width)}  ${r.detail}`);
  }
  console.log("");
  if (needsConfirmation) {
    console.log("Confirmation needed: see 'confirm' lines above.");
  } else if (!dryRun) {
    console.log("Next: npm install && npm run abap:all");
  }
}

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith("--")) continue;
    const [key, inline] = a.slice(2).split(/=(.*)/s);
    if (inline !== undefined) out[key] = inline;
    else if (argv[i + 1] !== undefined && !argv[i + 1].startsWith("--")) out[key] = argv[++i];
    else out[key] = true;
  }
  return out;
}

function fail(message) {
  console.error(`Error: ${message}`);
  process.exit(1);
}

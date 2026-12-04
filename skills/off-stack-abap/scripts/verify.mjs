#!/usr/bin/env node
// off-stack-abap verify: runs the ABAP pipeline in the target repository and checks the artifacts.
//
// Usage: node verify.mjs [--dir <path>] [--no-run]
//   --no-run   only check existing artifacts, do not run `npm run abap:all`
//
// Exit codes: 0 all good, 1 pipeline or artifact check failed

import { existsSync, readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import path from "node:path";

const argv = process.argv.slice(2);
const dirIndex = argv.indexOf("--dir");
const root = path.resolve(dirIndex !== -1 ? argv[dirIndex + 1] : process.cwd());
const run = !argv.includes("--no-run");

let ok = true;
const line = (status, text) => console.log(`  ${status.padEnd(4)} ${text}`);

console.log(`off-stack-abap verify: ${root}\n`);

// Prerequisites
const node = Number(process.versions.node.split(".")[0]);
line(node >= 22 ? "ok" : "FAIL", `Node.js ${process.version} (>= 22 required)`);
if (node < 22) ok = false;
const git = spawnSync("git", ["--version"], { encoding: "utf8" });
line(git.status === 0 ? "ok" : "FAIL", git.status === 0 ? git.stdout.trim() : "git not found (needed to fetch abaplint/deps and open-abap)");
if (git.status !== 0) ok = false;
if (!existsSync(path.join(root, "node_modules", "@abaplint", "cli"))) {
  line("FAIL", "node_modules missing: run npm install first");
  process.exit(1);
}

// Configuration
const abaplint = readJson("abaplint.json");
const transpile = readJson("abap_transpile.json");
const version = abaplint?.syntax?.version;
line(abaplint ? "ok" : "FAIL", `abaplint.json release: ${typeof version === "object" ? `${version.release}/${version.language ?? "Normal"}` : version ?? "(not set)"}`);
const libs = (transpile?.libs ?? []).map((l) => String(l.url ?? "").toLowerCase());
const hasCore = libs.some((u) => u.includes("open-abap/open-abap-core"));
line(hasCore ? "ok" : "FAIL", "abap_transpile.json includes open-abap-core");
const hasDeps = (abaplint?.dependencies ?? []).some((d) => String(d.url ?? "").toLowerCase().includes("abaplint/deps"));
line(hasDeps ? "ok" : "warn", "abaplint.json includes abaplint/deps");
if (!abaplint || !hasCore) ok = false;

// Pipeline
if (run) {
  console.log("\nRunning npm run abap:all …\n");
  const result = spawnSync(process.platform === "win32" ? "npm.cmd" : "npm", ["run", "abap:all"], {
    cwd: root,
    stdio: "inherit",
    shell: process.platform === "win32"
  });
  console.log("");
  line(result.status === 0 ? "ok" : "FAIL", `npm run abap:all exited with ${result.status}`);
  if (result.status !== 0) ok = false;
}

// Artifacts
console.log("");
for (const [file, label] of [
  ["output/index.mjs", "transpiled unit test runner"],
  ["test-results/abap-unit-junit.xml", "JUnit XML"],
  ["ctrf/ctrf-report.json", "CTRF report"],
  ["coverage/lcov.info", "coverage (lcov)"],
  ["coverage/index.html", "coverage (HTML)"],
  ["allure-report/index.html", "Allure report"],
  ["abap-docs/index.html", "ABAP Doc"]
]) {
  const exists = existsSync(path.join(root, file));
  line(exists ? "ok" : "FAIL", `${file} (${label})`);
  if (!exists) ok = false;
}

const ctrf = readJson("ctrf/ctrf-report.json");
if (ctrf) {
  const s = ctrf.results.summary;
  console.log(`\nABAP Unit: ${s.tests} tests, ${s.passed} passed, ${s.failed} failed, ${s.skipped} skipped`);
  if (s.tests === 0) line("warn", "no ABAP Unit tests found: add a test class (*.clas.testclasses.abap)");
}
const lcov = existsSync(path.join(root, "coverage/lcov.info")) ? readFileSync(path.join(root, "coverage/lcov.info"), "utf8") : "";
const covered = [...lcov.matchAll(/^SF:(.*)$/gm)].map((m) => m[1]);
if (covered.length > 0) {
  const abap = covered.filter((f) => f.endsWith(".abap")).length;
  console.log(`Coverage: ${covered.length} file(s), ${abap} mapped back to .abap sources`);
}

console.log(ok ? "\nResult: off-stack ABAP setup works." : "\nResult: problems found, see FAIL lines above.");
process.exit(ok ? 0 : 1);


function readJson(rel) {
  const file = path.join(root, rel);
  if (!existsSync(file)) return null;
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

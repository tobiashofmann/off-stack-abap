// Runs the transpiled ABAP Unit tests (output/index.mjs, patched by patch-runner.mjs)
// and writes the results as:
//   test-results/abap-unit-junit.xml  (JUnit XML)
//   ctrf/ctrf-report.json             (Common Test Report Format, https://ctrf.io)
//   allure-results/*-result.json      (input for `allure generate`)
// Exit code: 0 = all tests passed, 1 = test failures, 2 = runner/report error.
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import path from "node:path";

const runner = process.argv[2] || "output/index.mjs";
const junitFile = "test-results/abap-unit-junit.xml";
const ctrfFile = "ctrf/ctrf-report.json";
const allureDir = "allure-results";

const started = Date.now();

const child = spawn(process.execPath, [runner, ...process.argv.slice(3)], {
  cwd: process.cwd(),
  shell: false,
  stdio: ["ignore", "pipe", "inherit"]
});

let stdout = "";
child.stdout.setEncoding("utf8");
child.stdout.on("data", (chunk) => {
  stdout += chunk;
});

child.on("error", (error) => {
  console.error(error);
  process.exitCode = 2;
});

child.on("close", (exitCode) => {
  const stopped = Date.now();
  try {
    const results = JSON.parse(extractJson(stdout));

    // Echo the runner's per-test lines (everything outside the JSON block).
    const log = stdout.slice(0, stdout.indexOf("ABAP_UNIT_JSON_BEGIN")).trim();
    if (log) console.log(log);

    writeFile(junitFile, createJUnitXml(results));
    writeFile(ctrfFile, JSON.stringify(createCtrf(results, started, stopped), null, 2) + "\n");
    writeAllureResults(results, started);

    const failed = results.filter((r) => r.status === "FAILED").length;
    const skipped = results.filter((r) => r.status === "SKIPPED").length;

    console.log("");
    console.log("ABAP Unit Tests");
    console.log("================");
    console.log(`Tests:   ${results.length}`);
    console.log(`Passed:  ${results.length - failed - skipped}`);
    console.log(`Failed:  ${failed}`);
    console.log(`Skipped: ${skipped}`);
    console.log(`JUnit:   ${junitFile}`);
    console.log(`CTRF:    ${ctrfFile}`);
    console.log(`Allure:  ${allureDir}/`);

    process.exitCode = exitCode !== 0 || failed > 0 ? 1 : 0;
  } catch (error) {
    if (stdout.trim()) console.log(stdout.trim());
    console.error("Could not create ABAP Unit reports: " + error.message);
    console.error("Did you run the transpiler and patch-runner.mjs first?");
    process.exitCode = 2;
  }
});


function writeFile(file, content) {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, content, "utf8");
}


function extractJson(output) {
  const start = output.indexOf("ABAP_UNIT_JSON_BEGIN");
  const end = output.indexOf("ABAP_UNIT_JSON_END");
  if (start === -1 || end === -1 || end <= start) {
    throw new Error("ABAP Unit JSON block was not found in the runner output.");
  }
  return output.slice(start + "ABAP_UNIT_JSON_BEGIN".length, end).trim();
}


// runtime in the result JSON is measured in microseconds.
const seconds = (item) => Number(item.runtime || 0) / 1_000_000;
const millis = (item) => Math.round(Number(item.runtime || 0) / 1000);
const suiteName = (item) => [item.class_name, item.testclass_name].filter(Boolean).join(".");
const sourceFile = (item) => item.class_name ? `src/${item.class_name.toLowerCase()}.clas.testclasses.abap` : "";

function failureDetails(item) {
  return [
    item.message ? `Message: ${item.message}` : "",
    item.expected ? `Expected: ${item.expected}` : "",
    item.actual ? `Actual: ${item.actual}` : "",
    item.js_location ? `Location: ${item.js_location}` : ""
  ].filter(Boolean).join("\n");
}


// ---------- JUnit XML ----------

function createJUnitXml(results) {
  const failures = results.filter((r) => r.status === "FAILED").length;
  const skipped = results.filter((r) => r.status === "SKIPPED").length;
  const total = results.reduce((sum, r) => sum + seconds(r), 0).toFixed(6);
  const attrs = `tests="${results.length}" failures="${failures}" errors="0" skipped="${skipped}" time="${total}"`;

  return `<?xml version="1.0" encoding="UTF-8"?>
<testsuites name="ABAP Unit" ${attrs}>
  <testsuite name="ABAP Unit" ${attrs} timestamp="${new Date(started).toISOString()}">
${results.map(createTestCase).join("\n")}
  </testsuite>
</testsuites>
`;
}

function createTestCase(item) {
  let xml = `    <testcase classname="${xmlEsc(suiteName(item))}" name="${xmlEsc(item.method_name)}" time="${seconds(item).toFixed(6)}">`;
  if (item.status === "FAILED") {
    xml += `\n      <failure type="ABAPUnitFailure" message="${xmlEsc(item.message || "Test failed")}">${xmlEsc(failureDetails(item))}</failure>`;
  }
  if (item.status === "SKIPPED") {
    xml += `\n      <skipped message="${xmlEsc(item.message || "Test skipped")}" />`;
  }
  if (item.console) {
    xml += `\n      <system-out>${xmlEsc(item.console)}</system-out>`;
  }
  return xml + "\n    </testcase>";
}

function xmlEsc(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}


// ---------- CTRF ----------

function ctrfStatus(item) {
  if (item.status === "FAILED") return "failed";
  if (item.status === "SKIPPED") return "skipped";
  if (item.status === "SUCCESS") return "passed";
  return "other";
}

function createCtrf(results, start, stop) {
  const tests = results.map((item) => {
    const test = {
      name: `${suiteName(item)}->${item.method_name}`,
      status: ctrfStatus(item),
      duration: millis(item),
      suite: [item.class_name, item.testclass_name].filter(Boolean),
      filePath: sourceFile(item),
      type: "unit"
    };
    if (item.status === "FAILED" || item.status === "SKIPPED") test.message = item.message || "";
    if (item.status === "FAILED") test.trace = failureDetails(item);
    if (item.console) test.stdout = item.console.split("\n");
    return test;
  });

  const count = (status) => tests.filter((t) => t.status === status).length;

  return {
    reportFormat: "CTRF",
    specVersion: "0.0.0",
    reportId: randomUUID(),
    timestamp: new Date(stop).toISOString(),
    generatedBy: "off-stack-abap run-unit.mjs",
    results: {
      tool: { name: "abaplint-transpiler" },
      summary: {
        tests: tests.length,
        passed: count("passed"),
        failed: count("failed"),
        pending: 0,
        skipped: count("skipped"),
        other: count("other"),
        start,
        stop
      },
      tests,
      environment: {
        appName: process.env.npm_package_name || undefined,
        appVersion: process.env.npm_package_version || undefined,
        osPlatform: process.platform,
        extra: { node: process.version }
      }
    }
  };
}


// ---------- Allure ----------

function writeAllureResults(results, start) {
  rmSync(allureDir, { recursive: true, force: true });
  mkdirSync(allureDir, { recursive: true });

  let cursor = start;
  for (const item of results) {
    const uuid = randomUUID();
    const duration = millis(item);
    const status = item.status === "FAILED" ? "failed"
      : item.status === "SKIPPED" ? "skipped"
      : "passed";
    const fullName = `${suiteName(item)}.${item.method_name}`;
    const result = {
      uuid,
      historyId: fullName,
      testCaseId: fullName,
      fullName,
      name: item.method_name,
      status,
      stage: "finished",
      start: cursor,
      stop: cursor + duration,
      labels: [
        { name: "framework", value: "ABAP Unit" },
        { name: "language", value: "abap" },
        { name: "parentSuite", value: "ABAP Unit" },
        { name: "suite", value: item.class_name || "" },
        { name: "subSuite", value: item.testclass_name || "" },
        { name: "testClass", value: suiteName(item) },
        { name: "testMethod", value: item.method_name }
      ],
      steps: [],
      attachments: []
    };
    if (status !== "passed") {
      result.statusDetails = { message: item.message || "", trace: failureDetails(item) };
    }
    cursor += duration;
    writeFileSync(path.join(allureDir, `${uuid}-result.json`), JSON.stringify(result, null, 2), "utf8");
  }
}

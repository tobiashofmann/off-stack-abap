// Generates a static, JSDoc-like HTML site from ABAP Doc comments ("!).
// Supports global classes (*.clas.abap) and interfaces (*.intf.abap).
// Usage: node tools/abap/generate-abap-doc.mjs [srcDir=src] [outDir=abap-docs]
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";

const inputDir = process.argv[2] || "src";
const outputDir = process.argv[3] || "abap-docs";

await mkdir(outputDir, { recursive: true });

const objects = [];
for (const file of await findFiles(inputDir)) {
  const kind = file.endsWith(".clas.abap") ? "Class"
    : file.endsWith(".intf.abap") ? "Interface"
    : null;
  if (!kind) continue;
  const parsed = parseObject(await readFile(file, "utf8"), file, kind);
  if (parsed) objects.push(parsed);
}

objects.sort((a, b) => a.name.localeCompare(b.name));

for (const item of objects) {
  await writeFile(path.join(outputDir, `${item.name.toLowerCase()}.html`), objectPage(item), "utf8");
}
await writeFile(path.join(outputDir, "index.html"), indexPage(objects), "utf8");

console.log(`Wrote ABAP documentation for ${objects.length} object(s) to ${outputDir}/index.html`);


async function findFiles(directory) {
  const result = [];
  let entries = [];
  try {
    entries = await readdir(directory, { withFileTypes: true });
  } catch {
    return result;
  }
  for (const entry of entries) {
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) result.push(...await findFiles(full));
    else result.push(full);
  }
  return result;
}


function parseObject(source, filename, kind) {
  const header = kind === "Class"
    ? /^\s*CLASS\s+([A-Za-z0-9_/]+)\s+DEFINITION/im
    : /^\s*INTERFACE\s+([A-Za-z0-9_/]+)\s*(?:PUBLIC)?\s*\./im;
  const match = source.match(header);
  if (!match) return null;

  const result = {
    name: match[1].toUpperCase(),
    kind,
    filename: filename.split(path.sep).join("/"),
    doc: emptyDoc(),
    members: []
  };

  const lines = source.split(/\r?\n/);
  let section = kind === "Interface" ? "PUBLIC" : "";
  let index = 0;

  while (index < lines.length) {
    const line = lines[index];
    const sectionMatch = line.match(/^\s*(PUBLIC|PROTECTED|PRIVATE)\s+SECTION\s*\./i);
    if (sectionMatch) section = sectionMatch[1].toUpperCase();
    if (/^\s*ENDCLASS\s*\./i.test(line) || /^\s*ENDINTERFACE\s*\./i.test(line)) break;

    if (!isDocLine(line)) {
      index++;
      continue;
    }

    const docLines = [];
    while (index < lines.length && isDocLine(lines[index])) {
      docLines.push(lines[index].replace(/^\s*"!\s?/, "").trimEnd());
      index++;
    }

    // Collect the declaration that follows, up to the terminating period.
    let declaration = "";
    while (index < lines.length && !/\.\s*$/.test(declaration)) {
      declaration += " " + stripComment(lines[index]);
      index++;
    }
    declaration = declaration.trim();

    const doc = parseDoc(docLines);

    if (/^(CLASS\s+\S+\s+DEFINITION|INTERFACE\s+\S+)/i.test(declaration)) {
      result.doc = doc;
      continue;
    }

    const member = declaration.match(/^(CLASS-METHODS|METHODS|CLASS-DATA|DATA|CONSTANTS|TYPES|EVENTS|CLASS-EVENTS)\s*:?\s*(?:BEGIN\s+OF\s+)?([A-Za-z0-9_~]+)/i);
    if (member) {
      result.members.push({
        kind: member[1].toUpperCase(),
        name: member[2].toLowerCase(),
        section,
        declaration,
        doc
      });
    }
  }

  return result;
}


function stripComment(line) {
  // Remove trailing " comments that are not inside string literals ('...' or `...`).
  let inQuote = "";
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (inQuote) {
      if (c === inQuote) inQuote = "";
    } else if (c === "'" || c === "`") {
      inQuote = c;
    } else if (c === '"') {
      return line.slice(0, i);
    } else if (c === "*" && i === 0) {
      return "";
    }
  }
  return line;
}


function isDocLine(line) {
  return /^\s*"!/.test(line);
}


function emptyDoc() {
  return { shorttext: "", description: "", parameters: [], raisings: [] };
}


function parseDoc(lines) {
  const doc = emptyDoc();
  const text = [];
  let current = null; // last @parameter/@raising entry, for continuation lines

  for (const line of lines) {
    const shorttext = line.match(/<p\s+class="shorttext[^"]*"[^>]*>(.*?)<\/p>/i);
    if (shorttext) {
      doc.shorttext = shorttext[1];
      current = null;
      continue;
    }
    const parameter = line.match(/^@parameter\s+(\S+)\s*\|\s*(.*)$/i);
    if (parameter) {
      current = { name: parameter[1], description: parameter[2] };
      doc.parameters.push(current);
      continue;
    }
    const raising = line.match(/^@(?:raising|exception)\s+(\S+)\s*\|\s*(.*)$/i);
    if (raising) {
      current = { name: raising[1], description: raising[2] };
      doc.raisings.push(current);
      continue;
    }
    if (current && line.trim() !== "") {
      current.description += " " + line.trim();
    } else if (line.trim() !== "") {
      text.push(line);
    }
  }
  doc.description = text.join("\n");
  return doc;
}


function indexPage(objects) {
  const rows = objects.map((item) => `
    <tr>
      <td><a href="${esc(item.name.toLowerCase())}.html"><code>${esc(item.name)}</code></a></td>
      <td>${esc(item.kind)}</td>
      <td>${inline(item.doc.shorttext || firstLine(item.doc.description))}</td>
    </tr>`).join("");

  return page("ABAP API Documentation", `
    <h1>ABAP API Documentation</h1>
    <p class="meta">Generated ${esc(new Date().toISOString())} from <code>${esc(inputDir)}/</code></p>
    ${objects.length === 0 ? "<p>No classes or interfaces found.</p>" : `
    <table>
      <thead><tr><th>Object</th><th>Type</th><th>Summary</th></tr></thead>
      <tbody>${rows}</tbody>
    </table>`}
  `);
}


function objectPage(item) {
  const groups = ["PUBLIC", "PROTECTED", "PRIVATE"]
    .map((section) => {
      const members = item.members.filter((m) => m.section === section);
      if (members.length === 0) return "";
      return `<h2>${section.charAt(0) + section.slice(1).toLowerCase()}</h2>` + members.map(memberHtml).join("");
    })
    .join("");

  return page(item.name, `
    <p><a href="index.html">← Overview</a></p>
    <h1><span class="kind">${esc(item.kind)}</span> ${esc(item.name)}</h1>
    <p class="meta"><code>${esc(item.filename)}</code></p>
    ${item.doc.shorttext ? `<p class="short">${inline(item.doc.shorttext)}</p>` : ""}
    ${block(item.doc.description)}
    ${groups || "<p>No documented members.</p>"}
  `);
}


function memberHtml(member) {
  const list = (title, entries) => entries.length === 0 ? "" : `
    <h4>${title}</h4>
    <dl>${entries.map((e) => `<dt><code>${esc(e.name)}</code></dt><dd>${inline(e.description)}</dd>`).join("")}</dl>`;

  return `
    <section class="member" id="${esc(member.name)}">
      <h3><span class="kind">${esc(member.kind.toLowerCase())}</span> ${esc(member.name)}</h3>
      ${member.doc.shorttext ? `<p class="short">${inline(member.doc.shorttext)}</p>` : ""}
      ${block(member.doc.description)}
      <pre><code>${esc(member.declaration)}</code></pre>
      ${list("Parameters", member.doc.parameters)}
      ${list("Exceptions", member.doc.raisings)}
    </section>`;
}


function firstLine(text) {
  return (text || "").split("\n")[0];
}


function block(text) {
  if (!text) return "";
  return `<p>${text.split("\n").map((l) => inline(l.trim())).filter(Boolean).join("<br>")}</p>`;
}


function inline(text) {
  // Allow the basic formatting tags ABAP Doc supports; escape everything else.
  return esc(text).replace(/&lt;(\/?)(strong|em|code|br)&gt;/gi, "<$1$2>");
}


function page(title, body) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<style>
  body { max-width: 1000px; margin: 40px auto; padding: 0 24px; font-family: system-ui, -apple-system, "Segoe UI", sans-serif; color: #1f2328; line-height: 1.5; }
  h1 { border-bottom: 1px solid #d0d7de; padding-bottom: 12px; }
  h2 { margin-top: 40px; color: #0b4f8a; }
  .member { border-top: 1px solid #d0d7de; margin-top: 24px; padding-top: 8px; }
  .kind { font-size: .7em; font-weight: normal; color: #57606a; text-transform: uppercase; letter-spacing: .04em; }
  .meta { color: #57606a; font-size: .9em; }
  .short { font-size: 1.05em; }
  pre { background: #f6f8fa; padding: 10px 12px; border-radius: 6px; overflow-x: auto; }
  code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: .92em; }
  :not(pre) > code { background: #f6f8fa; padding: 1px 5px; border-radius: 4px; }
  table { border-collapse: collapse; width: 100%; }
  th, td { text-align: left; padding: 6px 10px; border-bottom: 1px solid #d0d7de; vertical-align: top; }
  dt { font-weight: 600; margin-top: 8px; }
  dd { margin-left: 20px; }
  a { color: #0969da; }
</style>
</head>
<body>
${body}
</body>
</html>
`;
}


function esc(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

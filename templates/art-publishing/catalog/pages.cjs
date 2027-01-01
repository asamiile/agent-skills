// Writes the Markdown pages of a work catalog: README.md (index of groups) and
// one page per group, each a table grid of animated previews with a table of
// contents. Node built-in modules only.
//
//   const { writePages } = require("./pages.cjs");
//   writePages(outDir, items, { title: "{Project} catalog", intro: "..." });
//
// items: { [id]: { group: "A/B/C", width, height, seconds, fingerprint, bytes } }
// An item whose fingerprint is null has no preview yet and is listed as pending.
const fs = require("node:fs");
const path = require("node:path");

const DEFAULTS = {
  title: "Catalog",
  intro: "",
  columns: 4, // cells per row
  thumb: 200, // displayed width of the longer side, in px
  pageDepth: 2, // group levels that make one page ("A/B/C" -> page "A/B", section "A/B/C")
  noun: "items",
  previewDir: "previews",
  previewExt: "webp",
};

const sortByName = (a, b) => a.localeCompare(b, "en", { sensitivity: "base" });
// GitHub heading anchors: lowercase, punctuation dropped, spaces to hyphens.
const anchor = (text) => text.toLowerCase().replace(/[^a-z0-9 _-]/g, "").replace(/ /g, "-");
const escape = (text) => String(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function writePages(outDir, items, options = {}) {
  const o = { ...DEFAULTS, ...options };
  const pageOf = (group) => group.split("/").slice(0, o.pageDepth).join("/");
  const pageFile = (page) => `pages/${page.replace(/\//g, "-")}.md`;

  const cell = (id, item) => {
    const name = `<sub><code>${escape(id)}</code></sub>`;
    if (!item.fingerprint) return `<td align="center">${name}<br><sub><i>preview pending</i></sub></td>`;
    const width = Math.round((o.thumb * item.width) / Math.max(item.width, item.height));
    const src = `../${o.previewDir}/${encodeURIComponent(id)}.${o.previewExt}`;
    return (
      `<td align="center" valign="top"><img src="${src}" width="${width}" alt="${escape(id)}" loading="lazy">` +
      `<br>${name}<br><sub>${item.width}×${item.height} · ${item.seconds}s</sub></td>`
    );
  };
  const grid = (entries) => {
    const rows = [];
    for (let i = 0; i < entries.length; i += o.columns)
      rows.push(`<tr>${entries.slice(i, i + o.columns).map(([id, item]) => cell(id, item)).join("")}</tr>`);
    return `<table>\n${rows.join("\n")}\n</table>`;
  };

  // page -> group -> [[id, item]]
  const pages = new Map();
  for (const [id, item] of Object.entries(items)) {
    const page = pageOf(item.group);
    if (!pages.has(page)) pages.set(page, new Map());
    const groups = pages.get(page);
    if (!groups.has(item.group)) groups.set(item.group, []);
    groups.get(item.group).push([id, item]);
  }

  const pagesDir = path.join(outDir, "pages");
  fs.rmSync(pagesDir, { recursive: true, force: true }); // pages of removed groups disappear
  fs.mkdirSync(pagesDir, { recursive: true });

  const indexRows = [];
  for (const page of [...pages.keys()].sort(sortByName)) {
    const groups = pages.get(page);
    const names = [...groups.keys()].sort(sortByName);
    let count = 0;
    const sections = names.map((group) => {
      const entries = groups.get(group).sort(([a], [b]) => sortByName(a, b));
      count += entries.length;
      return `## ${group}\n\n${entries.length} ${o.noun}\n\n${grid(entries)}\n`;
    });
    const toc = names.map((g) => `- [${g}](#${anchor(g)}) (${groups.get(g).length})`).join("\n");
    fs.writeFileSync(
      path.join(outDir, pageFile(page)),
      `# ${page}\n\n[← ${o.title}](../README.md) · ${count} ${o.noun}\n\n${toc}\n\n${sections.join("\n")}`,
    );
    indexRows.push(`| [${page}](${pageFile(page)}) | ${count} |`);
  }

  const total = Object.keys(items).length;
  const pending = Object.values(items).filter((x) => !x.fingerprint).length;
  fs.writeFileSync(
    path.join(outDir, "README.md"),
    [
      `# ${o.title}`,
      "",
      `${o.intro ? o.intro + " " : ""}${total} ${o.noun}${pending ? ` (${pending} previews pending)` : ""}.`,
      "",
      "This branch is generated and rewritten on every update; do not commit to it by hand.",
      "",
      "| Group | Count |",
      "|---|---|",
      ...indexRows,
      "",
    ].join("\n"),
  );
  return pages.size;
}

module.exports = { writePages, anchor };

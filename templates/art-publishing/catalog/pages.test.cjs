// node --test templates/art-publishing/catalog/pages.test.cjs
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { writePages } = require("./pages.cjs");

const item = (group, extra = {}) => ({ group, width: 1920, height: 1080, seconds: 4, fingerprint: "abc", bytes: 1, ...extra });

test("pages group by the first two levels and list every item", () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), "catalog-test-"));
  try {
    const items = {
      "Title-A": item("Titles/Intro/Title"),
      "Title-B": item("Titles/Intro/Title"),
      "Tall-One": item("Titles/Intro/Tall", { width: 1080, height: 1920 }),
      Wipe: item("Transitions/Wipe/Wipe", { fingerprint: null }),
      Solo: item("Solo"),
    };
    assert.equal(writePages(out, items, { title: "Test catalog" }), 3);
    assert.deepEqual(fs.readdirSync(path.join(out, "pages")).sort(), ["Solo.md", "Titles-Intro.md", "Transitions-Wipe.md"]);

    const intro = fs.readFileSync(path.join(out, "pages/Titles-Intro.md"), "utf8");
    for (const id of ["Title-A", "Title-B", "Tall-One"]) assert.match(intro, new RegExp(`previews/${id}\\.webp`));
    assert.match(intro, /\(#titlesintrotitle\)/); // TOC anchor matches GitHub's heading id
    assert.match(intro, /Tall-One\.webp" width="113"/); // portrait keeps its aspect ratio
    assert.match(fs.readFileSync(path.join(out, "pages/Transitions-Wipe.md"), "utf8"), /preview pending/);

    const readme = fs.readFileSync(path.join(out, "README.md"), "utf8");
    assert.match(readme, /^# Test catalog/);
    assert.match(readme, /5 items \(1 previews pending\)/);
    assert.match(readme, /\| \[Titles\/Intro\]\(pages\/Titles-Intro\.md\) \| 3 \|/);
  } finally {
    fs.rmSync(out, { recursive: true, force: true });
  }
});

test("pages of removed groups are deleted on the next write", () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), "catalog-test-"));
  try {
    writePages(out, { A: item("Old/Group"), B: item("New/Group") });
    writePages(out, { B: item("New/Group") });
    assert.deepEqual(fs.readdirSync(path.join(out, "pages")), ["New-Group.md"]);
  } finally {
    fs.rmSync(out, { recursive: true, force: true });
  }
});

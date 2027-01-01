// node --test templates/art-publishing/catalog/build.test.cjs
// Runs build.cjs against a fake adapter: fingerprints, exit codes, cleanup.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const BUILD = path.join(__dirname, "build.cjs");

// The fake adapter reads its items from ITEMS_JSON and fails ids listed in FAIL.
const ADAPTER = `
const fs = require("node:fs");
module.exports = {
  list: async () => {
    if (process.env.CRASH) throw new Error("registry unavailable");
    return JSON.parse(process.env.ITEMS_JSON);
  },
  render: async (item, outFile) => {
    if ((process.env.FAIL || "").split(",").includes(item.id)) throw new Error("render failed");
    fs.writeFileSync(outFile, "fake-" + item.id);
  },
};`;

function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "catalog-build-"));
  fs.writeFileSync(path.join(dir, "adapter.cjs"), ADAPTER);
  fs.mkdirSync(path.join(dir, "src/a"), { recursive: true });
  fs.writeFileSync(path.join(dir, "src/a/index.js"), "v1");
  return dir;
}

function run(dir, items, env = {}, extra = []) {
  const r = spawnSync(process.execPath, [BUILD, "--adapter", "adapter.cjs", "--out", "out", ...extra], {
    cwd: dir,
    env: { ...process.env, ITEMS_JSON: JSON.stringify(items), ...env },
    encoding: "utf8",
  });
  const toRender = Number(/(\d+) previews to render/.exec(r.stdout)?.[1] ?? -1);
  return { code: r.status, toRender, out: r.stdout + r.stderr };
}

const items = (color = "blue") => [
  { id: "A", group: "G/One", width: 1920, height: 1080, seconds: 4, params: { color }, sources: ["src/a"] },
  { id: "B", group: "G/Two", width: 1080, height: 1920, seconds: 2, params: {}, sources: [] },
];

test("renders only what changed, and exit codes tell the workflow what to publish", () => {
  const dir = setup();
  try {
    let r = run(dir, items(), { FAIL: "B" });
    assert.equal(r.code, 1, r.out); // some failed, catalog written
    assert.equal(r.toRender, 2);
    const index = JSON.parse(fs.readFileSync(path.join(dir, "out/index.json"), "utf8"));
    assert.ok(index.items.A.fingerprint);
    assert.equal(index.items.B.fingerprint, null); // failed: stays pending, retried next run
    assert.ok(!fs.existsSync(path.join(dir, "out/previews/B.webp.partial.webp")));

    r = run(dir, items());
    assert.equal(r.code, 0, r.out);
    assert.equal(r.toRender, 1); // only the failed one

    assert.equal(run(dir, items()).toRender, 0); // nothing changed
    assert.equal(run(dir, items("red")).toRender, 1); // params changed
    fs.writeFileSync(path.join(dir, "src/a/index.js"), "v2");
    assert.equal(run(dir, items("red")).toRender, 1); // source folder changed
    assert.equal(run(dir, items("red"), {}, ["--force", "--select", "group:G/Two"]).toRender, 1);

    run(dir, items("red").slice(0, 1)); // B removed
    assert.deepEqual(fs.readdirSync(path.join(dir, "out/previews")), ["A.webp"]);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("a crash exits 2 and writes no catalog", () => {
  const dir = setup();
  try {
    const r = run(dir, items(), { CRASH: "1" });
    assert.equal(r.code, 2, r.out);
    assert.ok(!fs.existsSync(path.join(dir, "out/index.json")));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("the time budget leaves the rest pending", () => {
  const dir = setup();
  try {
    const r = run(dir, items(), {}, ["--max-minutes", "0.000001"]);
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, /time budget/);
    const index = JSON.parse(fs.readFileSync(path.join(dir, "out/index.json"), "utf8"));
    assert.equal(Object.values(index.items).filter((x) => x.fingerprint).length, 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

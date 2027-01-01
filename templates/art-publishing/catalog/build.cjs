// Builds a work catalog into a directory that becomes the `catalog` branch:
// previews/<id>.webp (watermarked, low-resolution animated previews),
// index.json (fingerprints), README.md, and pages/*.md. Node built-in modules
// only; the tool-specific part (listing items, rendering one preview) is an
// adapter module, see adapter.example.cjs.
//
//   node build.cjs --adapter <module> --out <dir>
//        [--select <spec>] [--force] [--max-minutes <n>] [--plan]
//
//   --select       comma-separated patterns: an ID glob ("Intro-*"), "group:<path>"
//                  for a group and everything below it, "!" in front to exclude
//   --force        re-render the selected items even if unchanged (all if no --select)
//   --max-minutes  stop starting new renders after this long; the rest waits for
//                  the next run and is listed as pending
//   --plan         list what would be rendered and exit
//
// Exit codes (the workflow relies on them):
//   0  every pending preview rendered, catalog written
//   1  some previews failed, catalog still written (failed items keep their old
//      preview and fingerprint, so the next run retries them)
//   2  the build crashed before writing the catalog; publish nothing
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { writePages } = require("./pages.cjs");

// Bump whenever the preview format changes (size, fps, length, watermark,
// encoder settings). Every fingerprint changes, so every preview is rebuilt:
// publish that rebuild from a local machine before merging the bump.
const PREVIEW_VERSION = 1;

const PREVIEW = {
  maxSide: 320, // px, longer side
  fps: 15,
  maxSeconds: 4,
  quality: 50, // lossy WebP quality
};

// ---- arguments ------------------------------------------------------------

const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const option = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const adapterPath = option("--adapter");
const outDir = path.resolve(option("--out") || "catalog-out");
const selectSpec = option("--select");
const force = flag("--force");
const planOnly = flag("--plan");
const maxMinutes = Number(option("--max-minutes") || 0);
const started = Date.now();
const log = (msg) => console.log(`[catalog] ${msg}`);

// ---- selection ------------------------------------------------------------

function parseSelect(spec) {
  const toTest = (pattern) => {
    if (pattern.startsWith("group:")) {
      const prefix = pattern.slice("group:".length);
      return (id, group) => group === prefix || group.startsWith(prefix + "/");
    }
    const re = new RegExp("^" + pattern.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*") + "$");
    return (id) => re.test(id);
  };
  const parts = spec.split(",").map((s) => s.trim()).filter(Boolean);
  const include = parts.filter((p) => !p.startsWith("!")).map(toTest);
  const exclude = parts.filter((p) => p.startsWith("!")).map((p) => toTest(p.slice(1)));
  if (!include.length) throw new Error(`--select needs at least one pattern: ${spec}`);
  return (id, group) => include.some((t) => t(id, group)) && !exclude.some((t) => t(id, group));
}

// ---- fingerprints ---------------------------------------------------------

// Hash of every file below the item's source paths (paths and contents), so
// an edit to the item's own code re-renders it. Shared code is not included
// on purpose: a change there would re-render everything. Use --force or
// --select after changing shared code.
const sourceCache = new Map();
function sourceHash(sources = []) {
  const key = sources.join("\0");
  if (sourceCache.has(key)) return sourceCache.get(key);
  const hash = crypto.createHash("sha256");
  const files = [];
  const walk = (p) => {
    if (!fs.existsSync(p)) return;
    const stat = fs.statSync(p);
    if (stat.isFile()) return files.push(p);
    for (const e of fs.readdirSync(p, { withFileTypes: true })) {
      if (e.name.startsWith(".")) continue;
      walk(path.join(p, e.name));
    }
  };
  sources.forEach(walk);
  for (const file of [...new Set(files)].sort()) {
    hash.update(path.relative(process.cwd(), file));
    hash.update(fs.readFileSync(file));
  }
  const digest = hash.digest("hex");
  sourceCache.set(key, digest);
  return digest;
}

function fingerprint(item) {
  return crypto
    .createHash("sha256")
    .update(
      JSON.stringify({
        v: PREVIEW_VERSION,
        params: item.params ?? null,
        size: [item.width, item.height, item.seconds],
        source: sourceHash(item.sources),
      }),
    )
    .digest("hex")
    .slice(0, 20);
}

// ---- main -----------------------------------------------------------------

async function main() {
  if (!adapterPath) throw new Error("--adapter <module> is required");
  const adapter = require(path.resolve(adapterPath));
  const select = selectSpec ? parseSelect(selectSpec) : null;

  const previewsDir = path.join(outDir, "previews");
  fs.mkdirSync(previewsDir, { recursive: true });
  const indexFile = path.join(outDir, "index.json");
  const previous = fs.existsSync(indexFile) ? JSON.parse(fs.readFileSync(indexFile, "utf8")).items ?? {} : {};

  const context = (await adapter.setup?.({ preview: PREVIEW, log })) ?? {};
  let failed = 0;
  try {
    const list = await adapter.list(context);
    const items = {};
    const pending = [];
    for (const it of list) {
      if (items[it.id]) throw new Error(`duplicate id ${it.id}`);
      const fp = fingerprint(it);
      const old = previous[it.id];
      const file = path.join(previewsDir, `${it.id}.webp`);
      // Keep the old fingerprint until a new preview is actually written.
      items[it.id] = {
        group: it.group || "Ungrouped",
        width: it.width,
        height: it.height,
        seconds: Math.round(it.seconds * 10) / 10,
        fingerprint: old?.fingerprint ?? null,
        bytes: old?.bytes ?? 0,
      };
      const selected = select ? select(it.id, items[it.id].group) : true;
      const stale = !old || old.fingerprint !== fp || !fs.existsSync(file);
      if (selected && (force || stale)) pending.push({ it, fp, file });
    }
    log(`${list.length} items, ${pending.length} previews to render`);
    if (planOnly) {
      pending.slice(0, 50).forEach(({ it }) => log(`  ${it.id}`));
      if (pending.length > 50) log(`  ... and ${pending.length - 50} more`);
      return 0;
    }

    let done = 0;
    for (const { it, fp, file } of pending) {
      if (maxMinutes && Date.now() - started > maxMinutes * 60000) {
        log(`time budget of ${maxMinutes} min reached; ${pending.length - done} previews left for the next run`);
        break;
      }
      done++;
      const temp = file + ".partial.webp"; // never leave a half-written preview under the real name
      try {
        await adapter.render(it, temp, context);
        fs.renameSync(temp, file);
        items[it.id].fingerprint = fp;
        items[it.id].bytes = fs.statSync(file).size;
        log(`${done}/${pending.length} ${it.id} (${Math.round(items[it.id].bytes / 1024)} KB)`);
      } catch (error) {
        failed++;
        fs.rmSync(temp, { force: true });
        log(`FAILED ${it.id}: ${String(error?.message ?? error).split("\n")[0]}`);
      }
    }

    // Previews of items that no longer exist.
    for (const f of fs.readdirSync(previewsDir)) {
      if (!items[f.replace(/\.webp$/, "")]) fs.rmSync(path.join(previewsDir, f));
    }
    fs.writeFileSync(
      indexFile,
      JSON.stringify({ version: PREVIEW_VERSION, generated: new Date().toISOString(), items }, null, 1) + "\n",
    );
    const pages = writePages(outDir, items, adapter.pageOptions ?? {});
    const total = Object.values(items).reduce((sum, x) => sum + x.bytes, 0);
    log(`${pages} pages; previews total ${Math.round(total / 1048576)} MB; ${failed} failed`);
  } finally {
    await adapter.teardown?.(context);
  }
  return failed ? 1 : 0;
}

main().then(
  (code) => {
    process.exitCode = code;
  },
  (error) => {
    console.error(error);
    process.exit(2);
  },
);

// Adapter for build.cjs: the only tool-specific part of the catalog.
// Copy to scripts/catalog/adapter.cjs and fill in list() and renderFrames().
//
// build.cjs calls:
//   setup({ preview, log })      once; return a context (browser, bundle path, ...)
//   list(context)                every item to show, in any order
//   render(item, outFile, ctx)   write one animated WebP to outFile, or throw
//   teardown(context)            once, also after a crash
// and passes pageOptions to pages.cjs.
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync } = require("node:child_process");

const pageOptions = {
  title: "{Project} catalog",
  intro: "Every {item} of {project} with a short watermarked preview (320 px, 15 fps, up to 4 s, sample text only).",
  noun: "{items}",
};

async function setup({ preview, log }) {
  execFileSync("img2webp", ["-version"], { stdio: "ignore" }); // fail fast (exit 2) when the encoder is missing
  // Build or start whatever renders frames. Turn on the watermark and the
  // sample-copy-only mode here (environment variables, a flag, a build switch).
  return { preview, log };
}

// Each item:
//   id       unique, file-name safe; becomes previews/<id>.webp
//   group    "A/B/C" path; the first levels make pages, the full path sections
//   width, height, seconds   of the real work, shown under the preview
//   params   everything that changes how it looks (props, seed, palette, copy key)
//   sources  files or folders whose contents define the item (its own code and assets)
async function list(context) {
  // Enumerate from the tool's own registry at runtime, not from a hand-kept list.
  // Leave out test and placeholder items and duplicates (for example padded-length variants).
  return [
    // { id: "Intro-Blue", group: "Titles/Intro", width: 1920, height: 1080, seconds: 6,
    //   params: { color: "blue" }, sources: ["src/titles/intro"] },
  ];
}

// Write JPEG frames of the preview window into dir: the longer side scaled to
// preview.maxSide, preview.fps frames per second, at most preview.maxSeconds,
// watermark burned in, no alpha (JPEG has none; pick a background).
async function renderFrames(item, dir, context) {
  throw new Error(`renderFrames is not implemented (${item.id})`);
}

async function render(item, outFile, context) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "catalog-frames-"));
  try {
    await renderFrames(item, dir, context);
    const frames = fs
      .readdirSync(dir)
      .filter((f) => /\.jpe?g$/i.test(f))
      .sort()
      .map((f) => path.join(dir, f));
    if (!frames.length) throw new Error(`no frames rendered for ${item.id}`);
    encodeWebp(frames, Math.round(1000 / context.preview.fps), outFile, context.preview.quality);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

// img2webp ships with libwebp (macOS: brew install webp; Ubuntu: apt install webp).
function encodeWebp(frames, delayMs, outFile, quality) {
  execFileSync(
    "img2webp",
    ["-loop", "0", "-lossy", "-q", String(quality), "-m", "4", "-d", String(delayMs), ...frames, "-o", outFile],
    { stdio: ["ignore", "ignore", "pipe"] },
  );
}

async function teardown(context) {
  // Close browsers, delete temporary bundles.
}

module.exports = { pageOptions, setup, list, render, teardown, encodeWebp };

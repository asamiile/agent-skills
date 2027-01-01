// Remotion adapter for the work catalog (templates/art-publishing/catalog/build.cjs).
// Skill: remotion:remotion-catalog-previews.
//
//   node scripts/catalog/build.cjs --adapter scripts/catalog/adapter.cjs --out catalog-out
//
// One bundle with the watermark and sample copy switched on, one browser, the
// Studio folder of every composition read from the running bundle, reduced-scale
// JPEG frames from renderFrames, encoded with img2webp.
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { createRequire } = require("node:module");
// Use the renderer version the CLI was installed with.
const renderer = createRequire(require.resolve("@remotion/cli"))("@remotion/renderer");

const ROOT = path.resolve(__dirname, "../..");
const ENTRY = "src/index.ts"; // {entry point}
const PADDED_SUFFIX = "-5s"; // padded-length variants duplicate their base; leave them out
const EXCLUDED = new Set(["{PlaceholderCompositionId}"]); // test and placeholder material

// Read inside the bundle (see watermark.tsx and the sample-copy switch).
// REMOTION_-prefixed variables set at bundle time are inlined by the CLI bundler;
// envVariables makes them visible at render time too.
const ENV = {
  REMOTION_PREVIEW_WATERMARK: "1",
  REMOTION_SAMPLE_COPY_ONLY: "1",
};

const pageOptions = {
  title: "Composition catalog",
  intro: "Every composition with a short watermarked preview (320 px, 15 fps, up to 4 s, sample copy only), grouped by Studio folder.",
  noun: "compositions",
};

// ANGLE uses the Mac's GPU. GPU-less CI runners need software GL:
// set REMOTION_GL=swangle in the workflow. GL is chosen when the browser opens.
const openBrowser = () =>
  renderer.openBrowser("chrome", { chromiumOptions: { gl: process.env.REMOTION_GL || "angle" } });

async function setup({ preview, log }) {
  execFileSync("img2webp", ["-version"], { stdio: "ignore" });
  const serveUrl = fs.mkdtempSync(path.join(os.tmpdir(), "catalog-bundle-"));
  log("bundling (sample copy, watermark)");
  execFileSync("npx", ["remotion", "bundle", ENTRY, "--out-dir=" + serveUrl], {
    cwd: ROOT,
    stdio: ["ignore", "ignore", "inherit"],
    env: { ...process.env, ...ENV },
  });
  const browser = await openBrowser();
  return { preview, log, serveUrl, browser };
}

// Studio folders are not part of getCompositions' result. The bundle exposes
// them: the root component registers window.getStudioFolders = () => [{ id, folder }]
// built from the same <Folder> tree the Studio shows. Read it from the page
// getCompositions opens, just before that page closes.
async function loadCompositions(serveUrl, browser) {
  let folders = null;
  const newPage = browser.newPage.bind(browser);
  browser.newPage = async (...args) => {
    const page = await newPage(...args);
    const close = page.close.bind(page);
    page.close = async (...closeArgs) => {
      if (!folders) folders = await page.evaluate(() => window.getStudioFolders?.()).catch(() => null);
      return close(...closeArgs);
    };
    return page;
  };
  try {
    const comps = await renderer.getCompositions(serveUrl, { puppeteerInstance: browser, logLevel: "error" });
    if (!folders?.length) throw new Error("the bundle exposes no Studio folder manifest");
    return { comps, folderById: new Map(folders.map((x) => [x.id, x.folder])) };
  } finally {
    browser.newPage = newPage;
  }
}

// The folder(s) under src/ named like the Studio leaf folder (source folders
// mirror the Studio tree), so editing a family re-renders that family only.
function sourcesFor(folder) {
  const leaf = folder.split("/").pop();
  const found = [];
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (!e.isDirectory() || e.name === "node_modules") continue;
      const full = path.join(dir, e.name);
      if (e.name === leaf) found.push(path.relative(process.cwd(), full));
      walk(full);
    }
  };
  walk(path.join(ROOT, "src"));
  return found;
}

async function list(context) {
  const { comps, folderById } = await loadCompositions(context.serveUrl, context.browser);
  context.byId = new Map();
  return comps
    .filter((c) => !c.id.endsWith(PADDED_SUFFIX) && !EXCLUDED.has(c.id))
    .map((c) => {
      context.byId.set(c.id, c);
      const group = folderById.get(c.id) || "Unsorted";
      return {
        id: c.id,
        group,
        width: c.width,
        height: c.height,
        seconds: c.durationInFrames / c.fps,
        params: { props: c.props, fps: c.fps, frames: c.durationInFrames },
        sources: sourcesFor(group),
      };
    });
}

// A frame where the content is clearly visible. 40% in suits most animations;
// transitions need their own rule (the middle of the active part). Keep the
// special cases next to the schema defaults they read.
function contentFrame(c) {
  return Math.floor(c.durationInFrames * 0.4);
}

// Whole composition when it is short; otherwise a window centered on the content frame.
function previewRange(c, maxSeconds) {
  const maxFrames = Math.round(maxSeconds * c.fps);
  if (c.durationInFrames <= Math.round((maxSeconds + 1) * c.fps)) return [0, Math.min(c.durationInFrames, maxFrames) - 1];
  const start = Math.max(0, Math.min(contentFrame(c) - Math.floor(maxFrames / 2), c.durationInFrames - maxFrames));
  return [start, start + maxFrames - 1];
}

async function render(item, outFile, context) {
  const c = context.byId.get(item.id);
  const { preview } = context;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "catalog-frames-"));
  try {
    const [start, end] = previewRange(c, preview.maxSeconds);
    const nth = Math.max(1, Math.round(c.fps / preview.fps));
    await renderer.renderFrames({
      serveUrl: context.serveUrl,
      composition: c,
      inputProps: c.props,
      outputDir: dir,
      imageFormat: "jpeg", // no alpha; the background comes from the preview shell
      jpegQuality: 85,
      scale: preview.maxSide / Math.max(c.width, c.height), // render small, do not downscale afterward
      frameRange: start === end ? start : [start, end],
      everyNthFrame: nth,
      envVariables: ENV,
      puppeteerInstance: context.browser,
      concurrency: 4,
      logLevel: "error",
      onStart: () => {},
      onFrameUpdate: () => {},
    });
    const frames = fs
      .readdirSync(dir)
      .filter((f) => /\.jpe?g$/.test(f))
      .sort()
      .map((f) => path.join(dir, f));
    if (!frames.length) throw new Error(`no frames rendered for ${item.id}`);
    encodeWebp(frames, Math.round((1000 * nth) / c.fps), outFile, preview.quality);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

// img2webp from libwebp (brew install webp / apt install webp). Homebrew's
// ffmpeg has neither a WebP encoder nor drawtext.
function encodeWebp(frames, delayMs, outFile, quality) {
  execFileSync(
    "img2webp",
    ["-loop", "0", "-lossy", "-q", String(quality), "-m", "4", "-d", String(delayMs), ...frames, "-o", outFile],
    { stdio: ["ignore", "ignore", "pipe"] },
  );
}

async function teardown(context) {
  await context.browser?.close({ silent: true });
  if (context.serveUrl) fs.rmSync(context.serveUrl, { recursive: true, force: true });
}

module.exports = { pageOptions, setup, list, render, teardown };

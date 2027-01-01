---
name: remotion-catalog-previews
description: Renders the previews of a GitHub work catalog from a Remotion library - reduced-scale JPEG frames with renderFrames (scale, frameRange, everyNthFrame) encoded to animated WebP with img2webp, a watermark added inside the bundle by the wrapper every composition already uses, a bundle-time switch that ignores the personal copy file, a preview window around each composition's content frame, Studio folders read from the running bundle, and software GL (swangle) on GPU-less CI runners. Use with art-publishing:publish-work-catalog when the user says things like "make a catalog of my Remotion compositions", "render preview WebPs of every composition", "the catalog previews show my personal text", "the watermark is missing on some compositions", or "three.js compositions render black in GitHub Actions".
---

# Remotion catalog previews

The catalog itself (branch layout, pages, fingerprints, exit codes, workflow, rollout order) is `art-publishing:publish-work-catalog` (installed with this plugin). This skill is its adapter for Remotion. Starter files, in this repository: `templates/remotion/catalog/adapter.cjs` and `watermark.tsx`, used with `templates/art-publishing/catalog/`. Details: [references/details.md](references/details.md).

Pair it with `remotion:remotion-project-structure` (source folders mirror the Studio tree, personal copy in a gitignored JSON) and `remotion:duration-variants` (the padded variants to leave out).

## 1. Render frames, not videos

- `renderFrames` with `imageFormat: "jpeg"`, `scale` = 320 / the longer side, `frameRange` = the preview window, `everyNthFrame` = round(fps / 15)
- Encode with `img2webp` (`-loop 0 -lossy -q 50 -d <ms per frame>`). Frame delay = 1000 × nth / fps
- Rendering at reduced scale is much faster than rendering full size and downscaling, and the full-size frames never exist on the runner
- Homebrew's ffmpeg has no libwebp encoder and no `drawtext`; do not route frames through ffmpeg. `brew install webp` on a Mac, `apt install webp` on Ubuntu
- One bundle and one browser for the whole run. Compositions that need a browser of their own (for example map tiles) get one per render with concurrency 1 and a longer timeout

## 2. Watermark inside the bundle

- Add the watermark to the wrapper (HOC or shell) that every composition already goes through. Adding it per composition misses some; adding it afterward needs ffmpeg filters that are not available
- Gate it on an environment variable set at bundle time and passed as `envVariables` (`REMOTION_PREVIEW_WATERMARK=1`). Studio and normal renders never see it
- JPEG has no alpha: transparent compositions need a backdrop in the same wrapper (a neutral color, or the Studio preview background)
- Agree on the look on two or three very different compositions (dark, white, busy) before rendering everything

## 3. Sample copy only

If personal copy comes from a gitignored local JSON merged over an example file at bundle time, add a switch (`REMOTION_SAMPLE_COPY_ONLY=1`) that makes the merge ignore the local file. Set it in the catalog build, not by hand. Check one preview of a text composition before publishing: personal copy in a public catalog cannot be recalled once pushed.

## 4. Which compositions

- Enumerate with `getCompositions` on the catalog bundle, never a hand-kept list
- Leave out padded-length variants (`-5s`) and placeholder or test compositions (a small exclusion set in the adapter)
- Group by the real Studio folder. `getCompositions` does not return folders: have the root component expose `window.getStudioFolders()` built from the same `<Folder>` tree, and read it from the page the renderer opens
- Fingerprint sources: the folder under `src/` named like the Studio leaf folder. Changes to shared helpers and wrappers need `--force` (which is why a watermark change also bumps `PREVIEW_VERSION`)

## 5. Preview window

- Short compositions (up to the maximum length plus one second): from frame 0, at most 4 s
- Longer ones: 4 s centered on a content frame, clamped to the composition
- Content frame: 40% in by default. Transitions are mostly empty at both ends; use the middle of their active part, read from the props (for example a peak frame or an active-duration prop). Keep those rules in one function next to the renderer helpers and cover the awkward families

## 6. GL on CI

- WebGL compositions (three.js, shaders) need GL chosen when the browser opens: `chromiumOptions: { gl: process.env.REMOTION_GL || "angle" }`
- ANGLE on a Mac (GPU). GitHub-hosted Ubuntu runners have no GPU: set `REMOTION_GL: swangle` in the job `env`
- Install the fonts the compositions use (for example `fonts-noto-cjk`) in the same apt step as `webp`

## 7. Check

- Render a handful locally with `--select` and open the WebPs: watermark visible but faint, sample copy only, transitions caught mid-action, portrait items not stretched, no black frames
- Build the full catalog locally and publish it before merging the workflow (`art-publishing:publish-work-catalog`, rollout order)
- The first CI run with swangle is the real test of WebGL compositions on the runner; compare a few of its previews with the local ones

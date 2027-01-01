# Remotion catalog previews: details

## Environment variables in the bundle

- The Remotion CLI inlines `process.env.REMOTION_*` variables that are set when `remotion bundle` runs. Set the catalog switches in the environment of the bundle command, not only at render time
- Also pass them as `envVariables` to `renderFrames`, so code that reads them at render time sees the same values
- A bundle built with the switches must not be reused for normal renders: build it into a temporary directory and delete it in teardown

## The sample-copy switch

The typical setup (`remotion:remotion-project-structure`): an example JSON of copy committed to the repository, a gitignored local JSON with the user's own copy, deep-merged by a loader when the bundle is built. The switch returns the example alone:

```js
const local = process.env.REMOTION_SAMPLE_COPY_ONLY === "1" ? null : readJsonIfExists(localPath);
const merged = local ? deepMerge(example, local) : example;
```

Anything else derived from the local file (key lists, locations) must follow the same switch, or the preview shows sample text in a layout computed from the personal copy.

## Studio folder manifest

`getCompositions` returns id, size, fps, duration, and props, but not the `<Folder>` path. Options:

1. Preferred: the root component builds `[{ id, folder }]` while registering (or from a manifest it shares with the registration files) and assigns it to `window.getStudioFolders`. The adapter wraps `browser.newPage` so it can `page.evaluate(() => window.getStudioFolders?.())` on the page `getCompositions` opens, before that page closes
2. Fallback: parse the registration files. This drifts from what the Studio shows; cover it with a test

Fail the build (exit 2) when the manifest is missing rather than publishing a catalog with every item under "Unsorted".

## Fingerprint inputs for Remotion

- `props` (resolved default props, including pattern variants), `width`, `height`, `fps`, `durationInFrames`
- The source folder(s) under `src/` named like the Studio leaf folder. Folders with the same name in different categories are all included; a false re-render is cheaper than a missed one
- Not hashed: shared helpers, the wrapper, `public/` assets used by many compositions, dependency upgrades. After a Remotion upgrade or a wrapper change, rebuild locally with `--force` and publish

## Rendering notes

- `scale` applies to the composition size; the output is exactly the preview size, and `everyNthFrame` skips frames before they are rendered
- `frameRange` accepts one number for a single frame; a one-frame composition produces a one-frame WebP
- Keep `concurrency` moderate (about 4) on a Mac with ANGLE; too many tabs with WebGL contexts lose contexts and render black frames
- Silence `onBrowserLog` and progress callbacks; a thousand renders of progress output make the CI log unusable. Print one line per preview with its size
- Errors in one composition must not stop the run: catch per item and let the build's exit code 1 report it

## CI runner notes (unverified until the first real run)

- `REMOTION_GL=swangle` is software rendering: correct but slow. Expect WebGL compositions to take several times longer than on a Mac, which is another reason to publish the first full catalog from a local build
- Install `webp` and the fonts with apt in one step with `--no-install-recommends`
- Chrome Headless Shell is downloaded by Remotion on first use; cache it or accept the download per run

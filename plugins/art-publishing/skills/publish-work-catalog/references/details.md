# Work catalog: details and reasoning

## Why a branch and not the default branch or a website

- Previews are generated output. On the default branch they would bloat every clone and every history rewrite; on an orphan branch, force-pushed as one commit, the repository keeps exactly one copy of the current previews
- github.com renders the branch's Markdown with no hosting, build, or domain. Link to it from the main README: `../../tree/catalog`
- Do not commit to the branch by hand; the next build overwrites it

## Why animated WebP

- GitHub Markdown does not play `.mp4` or `.mov` files stored in the repository (only videos uploaded as attachments to issues or comments play). `<video>` tags pointing at repository files are stripped or show nothing
- Animated WebP and GIF animate inline. WebP is a fraction of the size of GIF at the same quality and keeps full color
- Encode with `img2webp` from libwebp (`brew install webp`, `apt install webp`): JPEG frames in, one lossy animated WebP out, `-d` = milliseconds per frame, `-loop 0`. Homebrew's default ffmpeg build has no libwebp encoder and no `drawtext`, so do not plan the pipeline around ffmpeg filters
- Sizing guide: at 320 px, 15 fps, 4 s, quality 50, a preview is roughly 100 KB. Multiply by the item count before committing to "list everything"

## Page design

- One page per group of the first two levels of the group path (`Text/Glow`), with one section per full path below it. Fewer, longer pages load slowly; one page per leaf is too many clicks
- Table of contents at the top of each page. GitHub's heading anchors are the heading in lowercase with punctuation removed and spaces turned into hyphens (`Text/Glow/Neon` -> `#textglowneon`); test the anchor function
- `<img width>` from the item's aspect ratio so portrait items are not stretched; `loading="lazy"` so long pages do not load every preview at once
- Show the real size and length under each preview, so the catalog also answers "what does the full version deliver"
- Sort case-insensitively so order does not change between machines

## Fingerprints

- Hash the item's params as JSON, its size and duration, the hash of its own source folder, and `PREVIEW_VERSION`
- The source folder should be found by convention (for example the folder named like the item's group leaf), not listed by hand
- Shared helpers are left out: one edit there would re-render the whole catalog. The trade-off is that a shared change needs `--select` or `--force`. Say so in the build script's header
- Keep the previous fingerprint on failure. Writing the new one would mark a broken preview as current
- Remove previews whose item no longer exists, and rewrite all pages on every run so removed groups disappear

## Exit codes

A crash before the catalog is written (bundle failed, enumeration failed, encoder missing) must not publish: publishing a half-empty `index.json` would force-push a catalog with most items missing, and the next run would re-render all of them. Item failures are different: the rest of the catalog is good, so publish it and fail the job afterward so someone looks.

## Time budget

GitHub-hosted jobs stop at 6 hours. Stop starting renders at a budget well below the job timeout so the publish step always runs; the next push or a manual run continues with what is left. A catalog that never publishes because the job always times out loses every render.

## Publishing the first catalog by hand

Build into a separate directory, then:

```bash
cd catalog-out
git init -q
git checkout -q --orphan catalog-publish
git add -A
git commit -q -m "Catalog"
git push -f {remote-url} HEAD:catalog
```

Check that the local build used the same settings and sample copy as CI will (same `PREVIEW_VERSION`, same switches), or CI sees different fingerprints and re-renders anyway. Build from a clean checkout of the branch that will be merged.

## Workflow notes

- `workflow_dispatch` inputs are attacker-controlled text from anyone with write access to trigger the workflow. `${{ }}` expressions in `run:` are substituted before the shell parses the script; pass them in `env:` and quote the variable
- `git fetch --depth=1 origin catalog` fails on the first run because the branch does not exist yet; fall back to an empty directory
- The push uses the job's `GITHUB_TOKEN` with `contents: write`. A push made with it does not trigger other workflows, which is what you want here
- Install the fonts the items use on the runner (for example CJK fonts); missing fonts change the look and the preview silently falls back
- GPU-less runners need software rendering for WebGL content; see the tool's add-on skill

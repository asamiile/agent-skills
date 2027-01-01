---
name: publish-work-catalog
description: Publishes a browsable catalog of a repository's visual work (animations, videos, generative pieces, UI components, shaders) on GitHub itself - an orphan `catalog` branch rewritten as one commit per update, one Markdown page per group with a grid of watermarked animated WebP previews, and a GitHub Actions workflow that re-renders only the items whose fingerprint changed. Covers protecting sellable work (low resolution, short, low fps, watermark, sample text only), exit codes that decide what gets published, and the pitfalls that make CI re-render everything for hours. Use when the user says things like "make a catalog of all my compositions on GitHub", "show previews of every work in the repo", "publish a gallery branch", "keep the catalog updated after each merge", "the catalog workflow re-rendered everything", or "GitHub doesn't play my mp4 previews".
---

# Publish a work catalog on GitHub

A catalog lists every item of a repository with a short animated preview, readable on github.com without a website. This skill is tool-agnostic; the tool-specific part is one adapter that lists items and renders one preview. For Remotion, see `remotion:remotion-catalog-previews`.

Starter files, in this repository: `templates/art-publishing/catalog/build.cjs` (fingerprints, selection, time budget, exit codes), `pages.cjs` (Markdown pages), `adapter.example.cjs` (the tool-specific part), `build.test.cjs`, `pages.test.cjs`, and `templates/art-publishing/.github/workflows/catalog.yml`. Node built-in modules only. Details and reasoning: [references/details.md](references/details.md).

## 1. Decide with the user first

- Format: animated WebP images (GitHub Markdown does not play video files stored in the repository; it animates WebP and GIF). Not a video host, not a website, unless the user asks
- Scope: list every item, not a selection. Leave out test material, placeholders, and duplicates such as padded-length variants
- Protection: is the work sold (stock sites, marketplaces)? If yes, everything in section 3 applies. Agree on the watermark look before rendering everything
- Text: previews show sample or placeholder copy only, never the user's personal copy (names, clients, real messages)

## 2. Layout of the `catalog` branch

```text
README.md            index: one row per page with a count
pages/<A-B>.md       one page per group (first levels of the group path), a TOC, then one section per subgroup
previews/<id>.webp   one preview per item
index.json           { version, generated, items: { id: { group, width, height, seconds, fingerprint, bytes } } }
```

- Orphan branch, force-pushed as a single commit on every update. History and clone size stay flat; previews are regenerated, never edited
- Pages use an HTML `<table>` grid (4 columns, about 200 px wide thumbnails, the real size and length under each). Markdown tables cannot wrap images into rows
- Items with no preview yet show "preview pending" instead of disappearing

## 3. Protecting sellable work

The watermark alone does not protect anything: a watermarked 4K clip is still worth taking. Low quality protects; the watermark only labels.

| Setting | Value |
| --- | --- |
| Size | 320 px on the longer side |
| Frame rate | 15 fps |
| Length | at most 4 s, a window around the moment the content is clearly visible |
| Alpha | none (JPEG frames over a background) |
| Watermark | burned in by the tool while rendering, faint (about 8% white with a thin dark outline), diagonal, repeated |
| Text | sample copy only |

Do not lower the quality further to save space; a catalog that looks broken does not serve its purpose. Report the total preview size instead.

## 4. Incremental builds

Each item's fingerprint is a hash of:

1. Its params (props, seed, palette, copy key: whatever changes the look)
2. Its size and duration
3. A hash of the files of its own source folder
4. `PREVIEW_VERSION`, a constant bumped whenever the preview format changes

Stored in `index.json` on the catalog branch, which CI checks out as the build's output directory. A preview is re-rendered only when its fingerprint changed or its file is missing. Shared code is deliberately not hashed (it would re-render everything); after changing shared code, run with `--select` or `--force`.

A failed item keeps its old preview and fingerprint, so the next run retries it.

## 5. Build script contract

```text
node scripts/catalog/build.cjs --adapter scripts/catalog/adapter.cjs --out <dir>
     [--select "group:A/B,Intro-*,!Intro-Old"] [--force] [--max-minutes 300] [--plan]
```

| Exit code | Meaning | Workflow |
| --- | --- | --- |
| 0 | complete | publish |
| 1 | some items failed, catalog written | publish, then fail the job so it is noticed |
| 2 | crashed (bundle, enumeration, encoder missing) | publish nothing |

`--max-minutes` stops starting new renders; the rest stays pending and the next run continues. `--plan` lists what would be rendered. Write each preview to a temporary name and rename it when complete.

## 6. The workflow

Copy `catalog.yml` and replace the tool setup steps.

- Triggers: push to the integration branch (`dev`) filtered to paths that can change a preview, plus `workflow_dispatch` with `select` (string) and `force` (boolean)
- `concurrency` with `cancel-in-progress: false`; a cancelled run loses finished renders
- `timeout-minutes: 340` and `--max-minutes 300`: the job limit is 6 hours, and publishing must fit after the budget
- Publish only when the exit code is 0 or 1 and `index.json` exists
- Pass `workflow_dispatch` inputs through `env:` and use `"$SELECT"` in the script. Never write `${{ inputs.select }}` inside `run:`; it is pasted into the shell before it runs
- The catalog is checked out with `git worktree add`, where `.git` is a file: guard with `[ ! -e .git ]` before `git init`

## 7. Rollout order

1. Build the whole catalog locally (a fast machine, all items) and push the branch by hand (see the reference for the commands)
2. Then merge the workflow. It finds the fingerprints in `index.json` and renders only what changed
3. Same for a `PREVIEW_VERSION` bump: rebuild locally, publish, then merge the bump

Merging first makes CI render everything on a slow runner, hitting the time limit run after run for hours.

## 8. Check

- `node --test` on the build and page tests
- `--plan` on a fresh checkout after publishing: it should report 0 previews to render
- Open the branch on github.com: previews animate, TOC links jump, the README counts match, the watermark is visible but does not hide the work, no personal copy appears
- After the first CI run, confirm it rendered only the changed items and published

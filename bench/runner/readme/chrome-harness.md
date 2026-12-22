# The Chrome harness: flags and outputs

Part of [Benchmarks and measurement](../README.md).

## The Chrome harness

One command, no server to start by hand: Playwright and esbuild are development dependencies, Chrome
is the system browser, assets live under `.mesure/assets/` ([Assets](assets-references-and-reports.md#assets)).

    node bench/runner/bench.ts --engine webgpu --before <git-ref|dist> --after <git-ref|dist> \
         --views overview,ground,street --images 60 --pixelError 0,1

A flag a command never reads (misspelt, or naming a side the run does not measure) stops it with
`unknown flag: --<name>` before any build or browser. The run reads no time: a frame's cost, and the
comparison of two builds' times, are the GPU bench's (`bench/dawn/`).

### Flags

`<side>` is `before` or `after`. Chromium flags come from the engine (`harness/sideOptions.ts`).

| Flag                                                                   | Default                                 | Effect                                                                                                                                                                                           |
| ---------------------------------------------------------------------- | --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `--engine`                                                             | `webgpu`                                | `webgpu` (webgpu-page-raster, the engine)                                                                                                                                                        |
| `--engine-<side>`                                                      | `--engine`                              | per-side engine, from the same set                                                                                                                                                               |
| `--before` / `--after`                                                 | none / `dist/`                          | a built `dist/` or a git ref; without `--before` one side is measured                                                                                                                            |
| `--scene <name>`                                                       | from the cache, else `sponza`           | any compiled folder of `.mesure/assets/`; sets each side's cache. `fluids`: no cache, an ocean, 100 floating bodies, 20 fires, 5 smoke volumes built through the public API (`fluids/fluids.ts`) |
| `--cache-<side>`                                                       | the scene's cache                       | a compiled cache (`native/full`), to compare two compilers on one scene                                                                                                                          |
| `--resources <dir>`                                                    | none                                    | glTF resources mounted under `/assets/`; without it, un-based caches yield 404 textures                                                                                                          |
| `--views`                                                              | `overview,ground,street`                | among `overview`, `ground`, `street`, `detail` (`trajectory/poses.ts`)¹                                                                                                                          |
| `--images` / `--warmup`                                                | 60 / 8                                  | measured and warmup frames                                                                                                                                                                       |
| `--pixelError`                                                         | `0`                                     | a list of screen-error thresholds                                                                                                                                                                |
| `--width` / `--height` / `--dpr`                                       | 1280 / 720 / 1                          | CSS viewport; `--dpr 2` renders twice the pixels per axis                                                                                                                                        |
| `--out` / `--port`                                                     | `.mesure/out/<engine>-<timestamp>/` / 0 | output directory, server port                                                                                                                                                                    |
| `--bounce on\|off`                                                     | `off`                                   | bounce lighting                                                                                                                                                                                  |
| `--texture-budget <ms>`                                                | engine's 1.0 ms                         | CPU ms a frame may copy texture tiles; read on a cold traversal (`--warmup 0 --moving-camera`)                                                                                                   |
| `--compression[-<side>] auto\|bc7\|astc\|none`                         | `auto`                                  | block family of the WebGPU texture pools²                                                                                                                                                        |
| `--antialiasing off\|low\|medium\|high\|max`                           | the scene's level, else `max`           | TAA level: `off` no jitter nor accumulation, `on` = `max`                                                                                                                                        |
| `--scale[-<side>] <s>`                                                 | display                                 | WebGPU frame drawn at `s` per axis, reconstructed by the temporal resolve; below 1 needs `webgpu` and TAA                                                                                        |
| `--reference`                                                          | off                                     | class-2 image proof against the [reference image](assets-references-and-reports.md#reference-images)³                                                                                            |
| `--lights N`                                                           | 0                                       | contract point lights (`lighting/lamps.ts`); without `--lights` or `--sun` the engine renders unlit albedo                                                                                       |
| `--shadows on\|off` / `--moving-light` / `--intensity N` / `--range F` | `on` / off / 40 / 0.75                  | shadow casting; the first light circles; light intensity; each light's range in grid cells                                                                                                       |
| `--sun`                                                                | off                                     | directional sun with its paged shadow maps                                                                                                                                                       |
| `--translucent-shadows on\|off`                                        | off                                     | the translucent surfaces' shadow traced, local lights' included (`shadowTranslucentQuality` 1, `shadowTranslucentLocalLights`)                                                                   |
| `--file-lights on\|off`                                                | `on`                                    | the source file's own lights                                                                                                                                                                     |
| `--moving-node <node>` / `--moving-node-radius`                        | none / 1                                | a named node circles each frame                                                                                                                                                                  |
| `--moving-camera`                                                      | off                                     | the pose advances one trajectory step per measured frame⁴                                                                                                                                        |
| `--instances N`                                                        | 1                                       | 1, 4, 9 or 12 grid copies; "geometry (MB)" = page cache plus vertex buffers                                                                                                                      |
| `--isolation on\|off`                                                  | `off`                                   | COOP/COEP on the harness server: a cross-origin isolated page                                                                                                                                    |
| `--variant[-<side>]`                                                   | none                                    | a diagnostic variant                                                                                                                                                                             |
| `--gaze-network`                                                       | off                                     | counts the bytes Chrome transferred instead of timing ([gaze/GAZE_NETWORK.md](../gaze/GAZE_NETWORK.md))                                                                                          |
| `--visible`                                                            | off                                     | a real window; headless caps display at 60 Hz on macOS                                                                                                                                           |
| `--geometry-pool` / `--texture-pool <MiB>`                             | 512 MiB each                            | [Measuring another scene](assets-references-and-reports.md#measuring-another-scene)                                                                                                              |

1. Eye-level views walk the model's street, read off its cooked `physics.json` column by column
   (ground, nearest wall at eye height, open sky): the roomiest open-sky column is the street
   (`street/street.ts`). Without `physics.json` or a street, `bounds.noStreet` is reported and the walk
   takes the box centre (`boxStreet`). Other views fly one eye above the top.
2. `auto` takes the first family the device samples (BC before ASTC 4×4) that the cache holds; `none`
   keeps RGBA8 (a lossless "before"); `bc7`/`astc` fall back to RGBA8 by name without device support.
   `--compression-before none --compression-after bc7` on one `dist/` measures the family alone; the
   summary names the family held (`texturePoolFormat`).
3. `references/imageDiff.ts::referenceDiff`: mean and 99.9th-percentile channel error and mean
   LDR-FLIP, under `series[].referenceDiff` and in `resume.md`. The run stops by name on a missing
   reference, another pose or image setting, a moving camera or light, a reference drawn from
   uncommitted changes, or an image other than its `reference.json` names.
4. Separates a still scene from a moving camera and is the only way to see selection cost: on a fixed
   pose what is retained is free. The cut hash may differ between sides with no image change
   (asynchronous readback, one frame late).

Every run first probes browser limits (`harness/limits.ts`): the WebGPU adapter's limits past the
defaults (`limits` in `measure.json`). How the shadow maps are drawn:
[docs/SHADOWS.md](../../../docs/SHADOWS.md).

## Outputs

In `--out` (gitignored): `measure.json`, `resume.md`, and per view, threshold and side `.png`,
`.coupe.txt` and a metrics line (selected and unrendered triangles, the cut's occlusion counts,
selection hash, page budget), plus the A/A check (a side run twice) and the before/after image delta
per channel. A capture whose every pixel is RGB 0 is refused by name (`black-capture`, exit code 1):
its deltas read "black capture", never 0 px. `null` means unmeasured, never inferred.

### Triangle counters

All read on **one frame**, the measured loop's last (`series[].sides[].recordedFrame`).

| Counter                   | Meaning                                                                                                                                                                            |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `selectedTriangles`       | the frame's cluster cut, past its frustum and both its occlusion passes; `null` without a cut                                                                                      |
| `drawnTriangles`          | `selectedTriangles`: the cut's drawn list is taken after both its occlusion passes                                                                                                 |
| `coverage` (`resume.md`)  | `selectedTriangles − drawnTriangles − uncoveredTriangles`: zero expected                                                                                                           |
| `submittedTriangles`      | GPU count of the opaque raster pass; `null` while a GPU cut's readback is pending                                                                                                  |
| `totalSubmittedTriangles` | the same with transparent passes; `null` under `--moving-camera`, where the readback never returns                                                                                 |
| `frameHeld`               | the frame was held (scene unchanged, no temporal pass running; the bench draws a converged temporal view, `drawConverged`): zero clusters drawn is a record, not a missing reading |
| `uncoveredTriangles`      | cut triangles with no resident page and no covering ancestor, a hole: zero is the only valid value                                                                                 |
| `occlusion`               | `occluded`, what the cut's main pass held for its post pass, then `postHidden`, what the post pass hid again; `null` without a GPU cut                                             |

**GPU memory** (`series[].sides[].metrics`): allocated VRAM per side and view as registered by the
device wrapper, in three categories (texture atlas, geometry pool, render targets) and the top labelled
allocations (`metrics.gpuAllocatedByLabel`).

The capture is taken on a **still pose**: its pages awaited, the pose renders 64 frames (the temporal
pass runs every frame and never holds, its jitter moving the image each frame), fewer where a view
without it holds earlier (`calmPose`, `harness/measurePage.ts`; `settleFrames` gives the count). Each
series runs in a fresh page closed right after.

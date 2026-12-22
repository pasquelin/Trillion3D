# Assets, reference images, navigation proof, other scenes, single measures and reports

Part of [Benchmarks and measurement](../README.md).

## Assets

The harness serves `.mesure/assets/` (gitignored; `TRILLION3D_ASSETS` points elsewhere) under
`/benchmark-assets/`. A scene is `<scene>/`, source glTF and images as published, never written, and
`<scene>-derived/`, the compiled cache (`native/full/manifest.json`):

    pnpm run build && pnpm run build:native
    node bench/runner/assets/assets.ts                 # everything
    node bench/runner/assets/assets.ts --only sponza   # one scene, both steps
    node bench/runner/assets/assets.ts --list          # what each model is kept for

It fetches the fourteen models of `assets/assetsCatalogue.ts` from
[KhronosGroup/glTF-Sample-Assets](https://github.com/KhronosGroup/glTF-Sample-Assets) (one sparse,
blobless, depth-one clone) into `.mesure/assets/<kebab-name>/`, then compiles each scene with the
repository's compiler: scope `full`, budget 150 000 triangles, `qem-endpoints`. Both steps are
idempotent; delete a `<scene>-derived/` folder to rebuild. Workers are every core
`os.availableParallelism()` reports and the RAM admission budget half of `os.totalmem()`. The
reference scenes are `sponza` (the cut, the sun, its shadows) and `normal-tangent-mirror-test`
(mirrored texture coordinates); each other model proves one thing (`--list`).

Generated scenes:

    node bench/runner/scenes/facade.ts --seed 7 [--triangles 300000]
    node bench/runner/assets/assets.ts --only facade-7
    node bench/runner/scenes/aerial.ts --seed 410 [--props 3600] [--lamps 600]
    node bench/runner/assets/assets.ts --only aerial-410

- **facade**: a block of walls whose texture coordinates are laid out three ways (one island per wall,
  per window, mirrored halves) over a checkerboard naming each cell in digits, so a one-cell slide
  shows. The seed draws plan, storeys, pierced bays and the triangle count.
- **aerial**: an open world's pattern cooked in seconds: rolling ground in tiles, props written once
  and placed by thousands of nodes, tens of millions of instanced triangles on a source of a few
  hundred thousand, street lamps as `KHR_lights_punctual` point lights.

The cache fingerprint is `key` in `manifest.json`, recorded in `measure.json`: comparisons need equal
keys.

## Reference images

The image a rendering technique is held to ([CONTRIBUTING.md](../../../CONTRIBUTING.md#image-and-fidelity),
class 2) is drawn by the engine in its reference mode
(`packages/sdk-browser/src/frame/reference/referenceMode.ts`,
`openMeasuredWorld(canvas, { reference: true })`): render scale 1, no temporal reuse, the view held on
its converged image (lighting histories, exposure), shadows at the level they ask (a shrunk or
coarsened page pool refuses the capture), then whole frames of the still view, 8 × 8 samples per
pixel by default, each jittered by an offset of the Hammersley set, their light summed before the
display, which is drawn once on the mean (exposure, bloom, tone curve).

    pnpm run build && node bench/runner/references/reference.ts [--scene sponza,facade-7] [--references <dir>]

Each scene's views at 1728 × 1117 CSS, DPR 2, sun and bounce on the WebGPU engine
(`references/referenceStore.ts::REFERENCE_ARGS`; a later bench flag wins) go to
`.mesure/references/<scene>/<view>.png`, off git, recorded in git by
`bench/references/<scene>/reference.json`: the engine commit, the command, a dirty tree or not, image
settings, supersampling, approximations switched off, and per view its pose, pixel SHA-256 and frames
to hold. `bench.ts --reference` refuses an absent image or other pixels: redraw at that commit.
`--references <dir>` writes elsewhere.

The shadow pages of transparent and water surfaces (#1411) have two references:

    # Blended surfaces: a glTF scene, a sun and four lamps.
    node bench/runner/assets/assets.ts --only alpha-blend-mode-test
    node bench/runner/references/reference.ts --scene alpha-blend-mode-test --lights 4 --translucent-shadows on
    # Water, two panes one behind the other and a matte one: a bench scene (no glTF carries a water), its truth on Dawn.
    node bench/dawn/run.ts bench/kit/scenes/translucent-shadow-pages.html --scenario still --truth
    # The same at `shadowTranslucentQuality` 0, the default: a folder of its own, the switch names none.
    node bench/dawn/run.ts bench/kit/scenes/translucent-shadow-pages.html --switch quality=0 --scenario still \
      --truth --truth-dir .mesure/truth/translucent-shadow-pages-quality-0

Hold a side to the first with `bench.ts --reference` and the arguments of the drawing
(`REFERENCE_ARGS`, `--lights 4 --translucent-shadows on`); to the second with `--truth-from <dir>`.

## Navigation image regression proof

    node bench/runner/trajectory/trajectory.ts --scene sponza --cache .mesure/assets/sponza-derived \
      --before <baseline>/dist --after dist --out .mesure/out/<name>

Replays the whole versioned camera path without timings. `--before` is the golden baseline, never
replaced by the candidate; both sides share cache, poses, resolution, error threshold, budgets and
compression; `trajectory.json` records build hashes, asset identity, browser version, settings and
path version beside the PNGs. The output directory must be new and under `.mesure/out/`.

Default: every pose, checkpoints every 60 (`--checkpoint-every`, at most 32 checkpoints) and at the
last; `--images` shortens a diagnosis. Each checkpoint resets the temporal history (a view cut) and
renders a whole number of the jitter's phase cycles, 64 frames at least, so every capture lands on the
same phase of the same history; every render is checked for coverage and streaming errors. The
baseline runs twice: only exact, non-black 0 px A/A images become goldens. Missing captures, page or
GPU errors, holes, no drawn geometry and unstable goldens fail; one changed pixel after convergence is
a regression. A difference gone after convergence is reported `transient`, with arrival page counters
and settling frames. `--scene` and `--cache` pick another scene than Sponza; a missing cache fails.

## Measuring another scene

The harness is scene-agnostic: pose bounds come from the page model's bounds.

1. **Compile the glTF** ([Assets](#assets)) to `<name>-derived/`, under `.mesure/assets/` or
   elsewhere, gitignored.
2. **Name the cache for both sides**: `--cache-before <dir>`, `--cache-after <dir>`.
3. **Mount resources**: `--resources <dir>`, else 404 textures; caches with an absolute
   `resourceBaseUrl` fetch from it.

`--geometry-pool <MiB>` (pages) and `--texture-pool <MiB>` (tiles), 512 MiB each by default, match the
engine's byte budgets; extremes are logged as `geometryPool.bound`, `geometryPool.saturated`,
`coverageBudgetLimited`, `textureTilesRefused`. `--max-pages` is a page cap for test scenes. All are
recorded; comparisons need equal pools.

In-session changes, as an application slider (`explorer.setMemoryBudgets`):
`--geometry-pool-live <MiB>` and `--texture-pool-live <MiB>` resize after warmup and log the response
(`series[].sides[].liveTuning`) and the frames to recover the held pose (`recoveryFrames`);
`--warmup 60` fills pools first. `--texture-pool-live <n>%` derives the budget from the scene
(`harness/poolFill.ts`): twice n % of the texture bytes the settled pose holds; the engine raises a
smaller budget to one layer per lane. Compare sides at the absolute MiB the summary printed. The
drawable-page tables grow in place for a larger geometry pool.

## Single measures

    node bench/runner/counts/pageQuantization.ts <cache>/native/full

The positions and normals of decoded pages ([docs/FORMAT.md](../../../docs/FORMAT.md)) against the
`source.bin` floats, corner by corner: largest and mean position gap, normal angle.

    TRILLION3D_ASSETS=<assets> node bench/runner/screenError/screenError.ts --scene sponza \
      --poses bench|orbit|terrain [--pixel-errors 0,1] [--out <dir>]

The screen error of what the engine draws against the source glTF, both directions, counting only
in-frustum points no drawn surface hides, at 1728×1117, DPR 2, through the engine's triangle tree. A
row passes when the cut held, no browser error, both directions sampled and both maxima ≤
`pixelError + 0.1 px`; a failed or empty run exits nonzero. Run it with scenes cooked by the same
checkout. The compiler-side measure of quantization alone:
`packages/asset-compiler-rust/src/geometry_page/quant/screen/`.

    node bench/runner/lighting/lightTileIterations.ts [--width 1920] [--height 1080] [--views <names>]

A synthetic open city (`lighting/lightTileCity.ts`) ray-cast from five views; each covered pixel walks
its light-grid cell's list, built by the grid oracle (`bench/oracles/browser/gpuLightGridOracle.ts`):
lights listed, lights reaching the pixel, and `missed` (0 when lists stay image-exact). Untimed: its
cost table is a model, never a frame time.

**Deformation.** `a-character-that-walks`, `a-shape-that-morphs`, `a-crowd-of-characters` (`?count=1`,
10, 100) and `additive-poses` expose `deformationCase.world` and `setTime(seconds)`.

## Reports

Measurement, export and staging are separate; the report's format is the bench's (`bench/kit/report/`).

1. Run `node bench/runner/bench.ts … --out .mesure/out/<campaign>/<name>` once per run on a built
   engine; the export reads every `measure.json` under the campaign's folder.
2. Export: `node bench/runner/summary/summaryGlobal.ts --from .mesure/out/<campaign> --to
.mesure/out/<campaign>-report --id <campaign>` (defaults: `.mesure/out/global`,
   `<from>/report-data`, `current`).
3. Stage: `node bench/runner/report/publishReport.ts --from .mesure/out/<campaign>-report --to
<folder>` writes `reports/<id>/` there, replaces the campaign staged before and writes
   the catalogue; an ID already staged is refused. No deploy, no push.

`formatVersion: 1` holds runs and readings, original PNGs and public source JSON (no filesystem paths
or commands); null stays distinct from zero, timing methods stay apart, no GPU pass sum stands for a
frame, and no speedup verdict is drawn without repeated runs.

# Tests and Performance Benchmarks

## 1. Where Tests Live

**A unit test (`*.test.ts`) sits next to the file it tests; every other kind lives under `tests/`**:

- `tests/integration/`: architecture, package boundaries, public contracts;
- `tests/gpu/`: GPU proofs per engine area;
- `tests/fixtures/`: data builders; `formats/` holds the compiler's golden fixtures
  ([README](../tests/fixtures/formats/README.md)); its local corpus stays off git;
- `tests/kit/`: what the tests share — the fake GPU device `fakeDevice/`, the proofs' real device
  `device/`, static server `server/`, comparisons `assert/`, scene caches `scenes/`, the GPU error
  guard `gpuErrors.ts` and its census at WebGPU's default limits `gpuSites.ts`.

A test-only module is named `*.fixture.ts`. Git hooks (`.githooks/`, shims onto
`scripts/git/hooks/*.ts`): proved by `tests/integration/workflow-gates.test.ts`. Compiler tests: `packages/asset-compiler-rust/src/tests/`,
its command-line tests `packages/asset-compiler-rust/tests/`.

Benchmarks live under `bench/`: `bench/core/` (measure, report, diff, baseline),
`bench/perf/<package>/` (`*.perf.ts`), `bench/oracles/`, `bench/runner/` (harness,
[README](../bench/runner/README.md)), `bench/witnesses/` (entry the harness pages import), `bench/dawn/`
(the GPU bench in Node and the GPU proofs' runner), `bench/kit/` (the page kit the bench serves),
`bench/physics/` (the physics step bench).

## 2. The Commands

| Command                    | What it runs                                                           |
| -------------------------- | ---------------------------------------------------------------------- |
| `pnpm test`                | every `*.test.ts` under `packages/`, `tests/`, `bench/`, `scripts/`    |
| `pnpm run test:unfinished` | the tests of behaviours not finished yet, which `pnpm test` leaves out |
| `pnpm run check:changed`   | `validate`'s gates and the unit tests the changed files reach          |
| `pnpm run validate`        | every gate, as CI runs it                                              |
| `pnpm run test:gpu`        | the GPU proofs on Dawn                                                 |
| `pnpm run test:chrome`     | the Chrome proofs                                                      |
| `pnpm run test:mutation`   | mutation measurement of `packages/sdk-core/src`                        |
| `pnpm run perf:all`        | every benchmark of `bench/perf/`, then the aggregated report           |

`check:changed` (`scripts/check/check-changed.ts`) compares with `develop` (`TRILLION3D_BASE_REF`
overrides) and runs the affected unit tests (`scripts/check/affected-tests.ts`); a documentation-only
change runs the gates only. It type-checks (`tsc --noEmit`) every `tsconfig*.json` project owning a
changed TypeScript file (`scripts/check/ts-projects.ts`); a changed file no project reaches fails,
unless a `noEmit` project's `include` covers it and its `exclude` takes it back. A project reading
`trillion3d` from `dist/` needs `pnpm run build` first.

**A test already green on the same inputs is not run again** by `check:changed`
(`scripts/check/green/`). Each local run, `pnpm test` included, watches what a test file reads: every
module it loads, barrels and dynamic imports among them, every file, folder and environment variable
it looks at. A file that ran whole and passed is recorded with the digest of all of it, of the
lockfile, of Node.js and of the machine. The test runs again as soon as one of them differs. It also
runs again, always, when its inputs cannot be known: it failed, skipped a test, has a test to do or
unfinished, started another program, opened a network connection, loaded a native addon, or a file it read changed as it
ran. The record is `node_modules/.cache/green-tests/record`, one per worktree; its `not green` lines
say why. Delete it to run everything again. The CI neither reads nor writes it, and runs every test.
The record cannot see two things: the clock and chance (a test that depends on the date or on `Math.random` stays green until an input changes), and a file changed
and put back while the test runs.

**Slow tests are left to the CI.** `scripts/check/slow-tests.json` lists the test files above 5 s.
`check:changed` names those it leaves; `pnpm run check:changed --slow` runs them. A listed file the
branch changed runs all the same. The list only shrinks (`check:slow-tests`): a new name is refused,
and a listed file seen under 5 s from start to end must leave it. A file not listed is refused above
15 s of processor time: three times the budget, so that a loaded machine refuses none. The time spent
waiting or in another program is not held. A file over the budget is refused on every launch, green or
not, and measured again each time. The CI holds the list, never the time: a test over the budget is
refused by the local runs alone.

**The gate of a merge onto `develop` is the CI of its pull request**, which runs every test, the slow
ones included (AGENTS.md rule 11). Here, `check:changed` leaves the slow tests out and its last lines
say so.

The tests of behaviours not finished yet are named in `scripts/check/unfinished-tests.ts`, by the
file that runs each. `pnpm test` and `check:changed` leave them out, each by its exact name;
`pnpm run test:unfinished` (`scripts/check/test-unfinished.ts`), a step of `validate` after the
suite, runs them alone, prints what each still fails by, and fails when one of them passes or is
run by no file any more: a behaviour finished takes its tests off the list in the commit that
finishes it. Nothing is added to the list but on the boss's word; a file run by itself
(`node --test <file>`) runs every test of it.

CI ([`quality.yml`](../.github/workflows/quality.yml)) runs `validate` as one parallel job per group
of `scripts/check/validate-steps.ts`. The `unit` and `native` groups are sharded
(`TRILLION3D_TEST_SHARD=i/n`): passed to `node --test --test-shard`, or read by
`scripts/native/test-share.ts` for the Rust tests. Required check
`validate` runs on every pull request to `develop` or `main`, on pushes to `develop`, and by hand. A
push of an `<issue>-<name>` branch without a pull request runs nothing.

### Unit and Integration Tests

No graphics device. A test checks a result, never the literal text of a generated shader or report.

One golden pins the renderer as a whole: the frame census (`packages/sdk-browser/src/frame/slots/`,
`census.fixture.ts`). It runs whole sessions of the lit quad on the kit's device in the shapes a
pass moved into a module must keep — the lit default, the ambient occlusion off, the bounce, a raw
and a debug view, a view beside the main one, the sampled lighting, a sky word —, the ambient
occlusion's own passes, the lit and blend programs of the contract keys and whether the occlusion
draws under each combination of what decides it, and records the passes in order, the programs and
layouts as hashes of their text, the resource at each binding, the queue's writes, the resources
alive, the families asked and the metrics but their times, the CPU clock held still. Its lit view
has the bounce off, the one the occlusion draws in; the engine's default, the bounce on, is a shape
of its own. It is recorded once, on the code before a move, by `CENSUS_RECORD=1 node
--experimental-strip-types --test packages/sdk-browser/src/frame/slots/census.test.ts`, at two
levels: the committed `census.golden.json`, for each run and each part of it (a frame's commands,
draws, writes; the programs; the live list…) a hash and a count, and beside it the untracked
`census.detail.json`, the whole records under the same digest. Every later run is compared with
the golden: a part that moved fails, named, and the detail of that golden, where it is there, names
each fact that moved; a detail of another golden is never read, and the failure says how to record
the right one. `censusFacts.test.ts`, `censusFiles.test.ts` and `censusHold.test.ts` prove both
levels see each kind of fact, the two files hold what was recorded, and the clock and the families
are held.

### A Headless World

A test that needs a world but no image — this repository's, or one of an application built on the
engine — makes a headless one: `createWorld`'s own world, ticked by its page, drawing, sounding and
simulating nothing. Its render scene is a session on a WebGPU device, so a world holding none opens none, and its
physics session is the simulation itself (Jolt in a worker), so it starts none. It is public, in
the browser entry and the CDN bundle, its code a family fetched by the first `headless()`
([Entry points](sdk/entry-points.md)).

```ts
// In Node (node:test, vitest), the browser entry built as one module; a bundler takes `trillion3d`.
import { fields, headless } from 'trillion3d/module'

const { createWorld } = await headless() // loads the family once: the same object at every call
const byName = await fields()
const world = createWorld(null, {
  physics: { step: 1 / 120, gravity: 'moon', simulationRange: 80 },
  quality: { preset: 'fine' },
  fixedTimeStep: 1000 / 60, // each tick lives 1/60 s
})
byName.physics.set(world, 'timeScale', 0.5) // as world.physics.timeScale = 0.5
world.bounce = false // the page's layer, over the preset's
world.quality.set('indirectLight', 'preset') // gives the group back: bounce reads the preset's
world.render() // one tick: clock, controller, clips, sequences, beforeFrame and onFrame hooks
world.dispose()
```

`trillion3d` under Node's own resolution is the compiler's face (`prepare`, `prepareMany`), typed
for Node alone, with no DOM or WebGPU types; `trillion3d/module` is the browser entry built as one
module (`dist/trillion3d.module.js`), which runs in Node as it is, typed by the browser
declarations — the same module an application's own build of the browser entry makes.

- **What it is.** The world `createWorld` makes — the same members, settings by rule, quality
  layers, physics fields and refusals; `fields().settings` and `.physics` take it as any world.
  Its `createWorld` takes `createWorld`'s arguments, so it stands in its place where an application
  makes its world (`{ ...engine, createWorld }`).
- **Its tick.** It has no loop of its own: `render()` lives one frame at once — its clock, on the
  wall clock or `fixedTimeStep` ms a frame, its controller, its clips, mixers and sequences, its
  `beforeFrame` hooks, then its `onFrame` hooks, whose metrics measure nothing — exactly as a
  world's frame does, drawing nothing and simulating no physics. Its controller steps as a world's
  own loop steps it (`controls.autoUpdate`); where its page leads it (`interactive: false`), the
  page steps it (`controls.update`), as in a world that draws: `render()` never does.
  `invalidate()` asks nothing.
- **What it never does.** It holds no device and asks none (no `navigator.gpu`; `world.ready`
  resolves at once), runs no hardware benchmark, opens no session and prepares nothing of its
  scene for one: `awaitPages` resolves at once, `world.renderScale` reads 1, `world.raycast`
  answers `null`, and a capture, a session's material, an inspection (`world.diagnostic.inspect`),
  an exact ray or an overlap, which ask the physics' session, are refused by name
  (`HEADLESS_WORLD`).
  Its physics starts no session: `world.physics` holds its fields, on or off, loads no Jolt and
  starts no worker. Its sound plays nothing: the
  listener and the sounds hold their settings, no audio family is fetched, no `AudioContext` made.
  A `device` option is refused.
- **Its canvas.** The one given, whose size it reads and whose events its controls hear; none
  (`null`), a canvas of its own, 300 × 150, in no document: Node needs no DOM.
- **Its cost.** It opens synchronously, in a few milliseconds (the median of fifty under 100 ms,
  in Node, from the bundle, none past a second however loaded the machine), and `dispose` lets go
  of everything it took: no timer, listener or worker is left, and a disposed world is collected
  (`packages/sdk-browser/src/api/headless.test.ts`). The family is one chunk of under 1 kB gzip,
  never in the CDN core: what a headless world is made with in place of a device — its device,
  its refusal, its frame — is the family's, handed to `createWorld`'s opening.

The proofs: `packages/sdk-browser/src/api/headless.test.ts` (opening, disposal, what is never
asked), `headlessFields.test.ts` (every physics and setting field, by name and typed, the preset's
layers), `headlessTick.test.ts` (a tick against a world's frame, its controller against a world's
own loop and a page that leads it), and
`tests/integration/headless-world.test.ts` (the package by its name in Node, after `pnpm run build`).

### Mutation Measurement

`pnpm run test:mutation [--out <dir>] [--mutate <glob>…]` (`scripts/check/mutation.ts`) runs Stryker
on `packages/sdk-core/src`: each mutant (a `<` turned into `<=`, a branch emptied) runs against the
unit tests reaching it. Not a gate, not in CI: an hour or more on a quarter of the cores
(`TRILLION3D_MUTATION_CONCURRENCY`). `--out` (default `.mesure/out/mutation/`) receives
`summary.md`, `kills.tsv`, `survivors.md`, `mutation.html`, `mutation.json`. A test file killing no
mutant: strengthen or delete it. A survivor: add a test failing on it, or note why it is equivalent.

### GPU Proofs on Dawn

`tests/gpu/<area>/<name>.gpu.ts` (area = engine folder) checks what the device computes and draws,
on Dawn in Node (machine's GPU, no browser; `tests/kit/device/onDawn.ts`).

`pnpm run test:gpu` (`bench/dawn/proofs.ts`) takes the bench lock, compiles the test scenes
(`TEST_SCENES`, `scripts/native/scene-caches.ts`), then runs every `*.gpu.ts` in one sequential
`node --test`. `bench/dawn/proofs.test.ts` keeps launched ∪ excluded == disk; no exclusion outlives
its proof. A proof opens the GPU only on an explicit run (`assertProofEntryPoint`).

```bash
pnpm run test:gpu                                             # run all
node bench/dawn/proofs.ts tests/gpu/dag/cut-rule.gpu.ts       # run one, excluded or not
```

`EXCLUDED` (`bench/dawn/proofs.ts`) declares what cannot run, with a category and reason:

- **setup**: the machine is not ready;
- **regression**: the proof fails on an engine defect;
- **stale duplicate**: the proof copies a contract that drifted; repair it.

Some proofs read compiled scenes under `.mesure/assets/` (off git): `node bench/runner/assets/assets.ts`
builds them ([Assets](../bench/runner/readme/assets-references-and-reports.md#assets)); default `DEFAULT_SCENE` = `'sponza'`
(`bench/runner/assets/scene.ts`). A sibling worktree has none: set `TRILLION3D_ASSETS`.

The ghost measure — how much the live image keeps of what moved — is a bench run, not a proof
([The GPU bench on Dawn](../bench/runner/readme/gpu-bench-dissect-truth-ghost-and-tools.md), "The ghost measure"):
a path's references drawn once (`--ghost`), live plays held to them (`--ghost-from`) or to each
other (`--ghost-aa`). Read its section of the report thus: a frame's error is the LDR-FLIP of the
live image against the truth image of the same instant, 0 identical to 1, its mean, 95th percentile
and worst pixel; `window.mean.k` is the error inside what a frame uncovered, k frames later — 0
at every k is an image with no memory of what moved, a slow fall from `+0` is a ghost —;
`still.over3` the share of a still view's pixels that flicker past 3 levels of 255. A number is
read beside its spread over the plays and the A/A floor — each capture of a play past the first held
to the first play's, the mean and 95th percentile of its image error, their mean and their largest
over the captures with the worst capture named (0 expected) —: a difference inside them
is none. Its pure parts (shot plans, options, digests, the report's block) have unit tests beside
them; nothing of it runs in `test:gpu`.

### Chrome Proofs

Chrome proves absence of WebGPU (`world/no-webgpu`) and per-material fixtures on screen
(`webgpu/material-pixels`). Each is `tests/gpu/<area>/<name>.chrome.ts`, found and excluded by the
same rule; run in a fresh headless Chrome (`tests/kit/device/onChrome.ts`) under the bench lock.
Headless, that is Playwright's Chrome for Testing (`pnpm exec playwright install chromium`), not
the system Chrome (#1635, the reason in `bench/runner/harness/chrome.ts`).

```bash
pnpm run test:chrome                                                       # run all
node bench/dawn/proofs.ts --chrome tests/gpu/webgpu/material-pixels.chrome.ts  # run one
```

### Charts

A chart is a small world made by code for one problem, whose right image is known: a person judges
it by eye in the site's Debug section, and an engine proof fails if the problem comes back. Heavy
scenes stay the search tools; a chart is the proof. Every correction of the image comes with its
chart and its chart's proof, and a problem found without one gets one first.

A chart is a module `bench/kit/charts/<id>.ts` (`Chart`, `chart.ts`), listed in
`bench/kit/charts/index.ts`, whose order is the Debug section's: the site reads that array, never
the folder. It imports only `packages/*` and `bench/kit/*`, no Node module and no DOM global, and
builds its world with the makers a page hands in (`ChartEngine`): the same module runs in a page and
under the bench. Its `shows` and `right` are two short sentences each, no parenthesis — they are
read in a narrow banner over the image —, and `shows` says what the chart does not cover where a
reader would think it does. `charts.test.ts` holds the index: ids, words, imports, proofs, motions.

A ghost chart (`ghost.ts`) looks for a trail — what a pass that keeps a history of the image leaves
of what moved. Its mover carries a signature the pass would smear and noise would not (a hue, or
darkness) in a neutral room (`room.ts`), and a mark that shows or hides it alone (`Isolation.mark`:
its colour made a grey, or its shadow not cast). Three motions, each a pure function of time ending
on one pose: the mover goes and stops, the camera strafes past a pillar and stops, both. Their speed
runs from under a pixel an image to past the mover's width; a ceiling on the images a second only
lowers the rate. Its page shows the whole engine: every pass at the quality preset's value, every
node in each. Its `isolated` control, off on the page, keeps out every history but the one under
test, and the bloom where its mark is a colour (`Isolation.isolate`, `isolation` in `room.ts`): the
proof's view, which a proof sets on where it dresses the chart (`ghostDress`, `ghostWorld.ts`),
whatever the page's default. Its header says what the control keeps out and why that hides no
interaction it judges, and `isolation.test.ts` holds both views (`Isolation`: by default every pass
at the preset and every node in each; isolated, one history runs, the mover carries its mark into
it; the control turned both ways, the page's view given back). Its proof, `tests/gpu/ghost/<id>.gpu.ts` on the shared code (`ghostProof.ts`), plays
each motion at 12 and 120 images a second slow, normal and very fast, and at 30 normal, on the
world's fixed time step, its temporal sequences running as a page's run them; and in a page's
regime, on the Debug page's canvas at 60 images a second slow and very fast, its render scale
stepped down a tenth mid-motion and back at the stop. Each play is read at instants of its motion
(`instantsOf`), and after the stop each image till its view holds. Its worlds open at a named
quality preset, never `'auto'`, whose benchmark gives the bench other levels than a browser on the
same machine: it is proved at each preset its judged pass runs at by a row of its own of the
engine's quality tables (`PassLaw.presets`), a test a regime and a preset — none where the row
turns the pass off; a preset whose path the engine states no law of (the diffuse grid's
gather) is declared owed and skipped with why (`PassLaw.owed`) —, and a run says first what its
worlds drew at: the preset, what gathered the indirect light, the smoothing's level
(`qualityWords`). `TRILLION3D_GHOST_PRESET` plays one preset alone, refused by name as the regime
is. `TRILLION3D_GHOST_CASES` plays the cases it names alone (a motion, a speed, a cadence,
`tests/gpu/ghost/caseNames.ts`), to compare two trees in minutes. Name the regime with them, as in
`TRILLION3D_GHOST_REGIME=plain TRILLION3D_GHOST_CASES=both-normal-12,camera-slow`: a regime that
lacks a named case refuses it, and the page's plays the cadence 60 alone. The bounds do
not change. The run says it is a part of the proof: it proves those cases, never the chart.

Which law reads a chart follows what its pass does with the mover, not what carries its mark
(`PassLaw.spreads`, `ghostPasses.ts`):

- **The twin law**, a pass that keeps the mover inside its boxes — the image's history, its own
  chart's and the contact shadow's it resolves (`ghostPlay.ts`). Each moved world is drawn image
  for image beside its twin — the same chart, the same motion, its mark hidden till the stop's
  image —, both drawing each image from the same sequences (`world.diagnostic.sequences()`: the
  image's number, the noise clock, the jitter's rank, the history's images), else the proof fails
  where they part, and says that alone where they part before the motion. What differs between the
  two is what the past holds of the mark. A pixel the mover left (`wake.ts`, known from the motion)
  is the twin's, past the images its pass takes to follow a mover (`follows`: none till the engine
  states a count — a lag is the trail) and, in motion, the motion blur's streak, to its tolerance
  (`tolerance.ts`). A trail is what a pixel shares with its neighbours; what it holds alone is its
  own: so each pixel, each channel, to two histories' residue under one display step each
  (`residueLevels`: under a step is the engine's own definition of forgotten, in both worlds; to the
  bit for a pass that keeps no history) and one step of the store the image's history rounds it
  into at its level, by its own draw (`storeSteps`, the engine's mantissa bits, `mantissaBitsOf`;
  none where the smoothing is off); and the signed mean of each channel over the block round each
  pixel read to the residue, on a side that holds the mean of what is own to the pixels to a
  quarter of it, a block read where half its pixels are (`blocks.ts`). In motion, after the stop,
  and from the pass's forgetting images on for every pixel by region, the same tolerance; the
  reading says beside it how many pixels left differ at all and by how many levels at most, the
  tail under it.
- **The presence law**, a pass that carries the mover's mark past its boxes — the view probes'
  bounce (the indirect light's chart, the colour bounce's), the tail the shadow maps' filters spread
  a shadow by (the shadow cache's), the imprints the reflections' rays go on into (the mirror's, the
  rough metal's), the last image the screen traces read wherever the mover stands on it (the screen
  trace's), every pass at once (the car's, `lawOf('every')`) — (`presencePlay.ts`). A twin
  would carry none of what the mover lights or hides past its boxes, and its mark shown at the stop
  builds its imprints and fields then and restarts its noise clock: no twin holds such a chart; the
  pixels a reflection left are the pixels its chart's boxes left, the mirrored box beside the
  mover's. One moved world, its mark shown, is read against worlds that always stood at
  the poses it shows (`references.ts`): fresh worlds of the chart held at the pose of each instant read, at the share
  of scale that image is drawn at, one a pose for every case that reads it, taken before the moved
  world opens and let go once read; at the rest, for the plan's first cadence, the image of the
  soundness pair's world whose mark shows, and a fresh world for another cadence. It reads only
  where the truth image is smooth round a pixel — no channel spreading past `SMOOTH_LEVELS` (6) over
  its 3 × 3 neighbourhood (`smoothOf`) —, off the mover's edges, to the same tolerance, the
  truth image's history and the moved world's, and each pixel the display's dither besides
  (`DITHER_LEVELS`), which a reference draws at an image of its own: in motion, the pixels the
  mover left by age and the room it never covered — smoke, or light lagging far from the mover —;
  after the stop, the pixels left, and from the forgetting images on every pixel by region, against
  the rest's.

Every bound is the engine's, read where it is defined (`ghostPasses.ts`): the forgetting images, the
images to follow a mover, the motion blur's streak, and the reach past the mover's edge
(`taaReachPixels`, or a render pixel the display upscales), read of each image as it was drawn — a
stepped scale reaches further than the whole. The chart is sound: the mark's signature shows at
rest where the chart says (`showsAt`); a chart with a mirror declares the places its proof reads
for black against the engine's reference (`mirrorPlaces`). A proof never passes having read
nothing: a regime asked by a name that names none (`TRILLION3D_GHOST_REGIME`) is refused before any
test is declared; a case read at no instant of its motion, an instant that read none of the pixels
the mover left, a presence case none of whose wake is smooth after the stop, a motion that swept no
wake, a view that never held or held before its pass forgot the motion: each fails by name, with
its counts. A chart's proof may name its own plan of cadences and speeds (`proveChart`).

The proof prints one JSON line of its numbers. Its report is bounded by construction
(`ghostFailures.ts`): the errors its frames and its page threw first, then one line a failing case,
the worst of each thing seen in it — pixels, of how many read, the span of ages, the image —, at
most `MOST_LINES` lines, the count of those left out said. It writes the worst image, the one it
was read against and their difference eight times over (`.mesure/out/ghost/<id>/<regime>/`), then
asserts once; contact sheets only for the cases `TRILLION3D_GHOST_SHEETS` names. Each proof names
one mutant of its pass that turns it red.

To add a ghost chart: its module and its line in the index, its controls (`GHOST_CONTROLS`), what
its isolation keeps out (`isolation`) and its mark, and its mirror's places where it has one; its proof file calling `proveChart`; a history not yet in `ghostPasses.ts`
gets its law there, read from the engine, and says whether its pass carries the mover past its
boxes. A chart a browser must judge — a beat exists only on a display — names the checker of a play
of its page in Chrome (`bench/runner/charts/<name>Check.ts`,
`node bench/runner/sitePlay/sitePlay.ts --chart <id>`, its settings given by `set:<key>=<value>`
paths); a proof another lot writes is named with that lot (`owed`), and the index test refuses it
once on disk with the debt still named.

```bash
node --experimental-strip-types --test bench/kit/charts/charts.test.ts   # the index
node --experimental-strip-types --test bench/kit/charts/isolation.test.ts # the isolation
node bench/dawn/proofs.ts tests/gpu/ghost/temporal-resolve.gpu.ts         # one ghost proof
```

### Performance Benchmarks

A benchmark measures a package computation on named cases against an oracle (pre-optimisation
implementation, unchanged under `bench/oracles/`). Each line: median, p95, ns per element, ops/s,
baseline and witness differences, oracle verdict. `mesure()` refuses to run if the
file reported as measured does not exist. A witness (`temoin`) is a second calculation. Verdicts:

- **✓ / ✗**: bitwise equality (`diff.ts`: `-0`, `NaN`, typed arrays, `Map`, `Set`);
- **reason**: no oracle; says why and where correctness is held.

## 3. Baselines and Report

`pnpm run perf:all` writes one fragment per domain into `.mesure/perf/`; `bench/perf/aggregate.ts`
joins them into `.mesure/out/perf/perf-<date>.md` and `.json`. `pnpm run perf:baseline` turns
fragments into baselines under `.mesure/baselines/` (per domain, off git). Without
one, "vs baseline" shows `—`. Files carry `version: 3`; an older file is ignored. The report flags
load above 4.

Campaigns: [harness](../bench/runner/README.md),
[Measure before optimising](../CONTRIBUTING.md#measure-before-optimising).

## 4. Quality Gates

Gates: `VALIDATE_GROUPS` in `scripts/check/validate-steps.ts`; rules in each script's header. A JS,
TS or Rust file holds at most 300 lines (`check:lines`), except `sdk-core`, `sdk-browser`,
`sdk-node` runtime modules, which answer to `check:cohesion` (functions at most 60 lines, complexity
at most 20, on the functions a branch changes; one that cannot be split is argued in
`scripts/check/check-cohesion-baseline.json`). `check:webgpu-only` fails on any trace of the GL family of APIs in
a tracked file or file name, no allowlist.

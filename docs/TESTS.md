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

| Command                  | What it runs                                                        |
| ------------------------ | ------------------------------------------------------------------- |
| `pnpm test`              | every `*.test.ts` under `packages/`, `tests/`, `bench/`, `scripts/` |
| `pnpm run check:changed` | `validate`'s gates and the unit tests the changed files reach       |
| `pnpm run validate`      | every gate, as CI runs it                                           |
| `pnpm run test:gpu`      | the GPU proofs on Dawn                                              |
| `pnpm run test:chrome`   | the Chrome proofs                                                   |
| `pnpm run test:mutation` | mutation measurement of `packages/sdk-core/src`                     |
| `pnpm run perf:all`      | every benchmark of `bench/perf/`, then the aggregated report        |

`check:changed` (`scripts/check/check-changed.ts`) compares with `develop` (`TRILLION3D_BASE_REF`
overrides) and runs the affected unit tests (`scripts/check/affected-tests.ts`); a documentation-only
change runs the gates only. It type-checks (`tsc --noEmit`) every `tsconfig*.json` project owning a
changed TypeScript file (`scripts/check/ts-projects.ts`); a changed file no project reaches fails,
unless a `noEmit` project's `include` covers it and its `exclude` takes it back. A project reading
`trillion3d` from `dist/` needs `pnpm run build` first.

CI ([`quality.yml`](../.github/workflows/quality.yml)) runs `validate` as one parallel job per group
of `scripts/check/validate-steps.ts`; the `unit` group is sharded (`TRILLION3D_TEST_SHARD=i/n`, passed to `node --test --test-shard`). Required check
`validate` runs on every pull request, on `develop` and on pushes of `<issue>-<name>` branches.

### Unit and Integration Tests

No graphics device. A test checks a result, never the literal text of a generated shader or report.

### A Headless World

A test that needs a world but no image — this repository's, or one of an application built on the
engine — makes a headless one: `createWorld`'s own world, ticked by its page, drawing, sounding and
simulating nothing. It stands where Unreal's test world stands (`FTestWorldWrapper::CreateTestWorld`,
made by `UWorld::CreateWorld(Type, false)` and ticked by hand by `TickTestWorld`), with one
difference that a GPU decides: Unreal's keeps its render scene, drawn on the null RHI where no GPU
is, and a physics scene that does not simulate (`ShouldSimulatePhysics(false)`); this engine's
render scene is a session on a WebGPU device, so a world holding none opens none, and its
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
  starts no worker. Its sound plays nothing, as Unreal's world that allows no audio playback: the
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
builds them ([Assets](../bench/runner/README.md#assets)); default `DEFAULT_SCENE` = `'sponza'`
(`bench/runner/assets/scene.ts`). A sibling worktree has none: set `TRILLION3D_ASSETS`.

The ghost measure — how much the live image keeps of what moved — is a bench run, not a proof
([The GPU bench on Dawn](../bench/runner/README.md#the-gpu-bench-on-dawn), "The ghost measure"):
a path's references drawn once (`--ghost`), live plays held to them (`--ghost-from`) or to each
other (`--ghost-aa`). Read its section of the report thus: a frame's error is the LDR-FLIP of the
live image against the reference of the same instant, 0 identical to 1, its mean, 95th percentile
and worst pixel; `window.mean.k` is the error inside what a frame uncovered, k frames later — 0
at every k is an image with no memory of what moved, a slow fall from `+0` is a ghost —;
`still.over3` the share of a still view's pixels that flicker past 3 levels of 255. A number is
read beside its spread over the plays and the A/A floor — each capture of a play past the first held
to the first play's, the mean and 95th percentile of its image error, their mean and their largest
over the captures with the worst capture named (0 expected) —: a difference inside them
is none. Its pure parts (shot plans, options, digests, the report's block) have unit tests beside
them; nothing of it runs in `test:gpu`.

### Chrome Proofs

System Chrome proves absence of WebGPU (`world/no-webgpu`) and per-material fixtures on screen
(`webgpu/material-pixels`). Each is `tests/gpu/<area>/<name>.chrome.ts`, found and excluded by the
same rule; run in a fresh headless Chrome (`tests/kit/device/onChrome.ts`) under the bench lock.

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
lowers the rate. Its world keeps out every history but the one under test (`keepOut`, `keepFrom`),
and the bloom where its mark is a colour; its header says which and why that hides no interaction
it judges, and `isolation.test.ts` holds it (`Isolation`: one history runs, the mover carries its
mark into it). Its proof, `tests/gpu/ghost/<id>.gpu.ts` on the shared code (`ghostProof.ts`), plays
each motion at 12 and 120 images a second slow, normal and very fast, and at 30 normal, on the
world's fixed time step, its temporal sequences running as a page's run them. Each moved world is
drawn image for image beside its twin — the same chart, the same motion, its mark hidden till the
stop's image —, both drawing each image from the same sequences (`world.diagnostic.sequences()`: the
image's number, the noise clock, the jitter's rank, the history's images), else the proof fails
where they part. What differs between the two is what the past holds of the mark:

- **Left pixels.** In motion, at its instants, and after the stop, each image till both hold: a
  pixel the mover left (`wake.ts`, known from the motion) is the twin's to the bit past the images
  its pass takes to follow a mover (`ghostPasses.ts`, `follows`: none till the engine states a
  count — a lag is the trail) and, in motion, the motion blur's streak.
- **At rest.** From the pass's forgetting images after the stop on, every pixel, every channel, is
  the twin's to the residue two histories that followed a change keep, under one display step each
  (`imagesToForget`) — to the bit for a pass that keeps no history; the count by region and the box.

Every bound is the engine's, read where it is defined (`ghostPasses.ts`): the forgetting images, the
images to follow a mover, the resolve's reach past an edge (`taaReachPixels`), the motion blur's
streak. A chart of every pass at once (`car.ts`) is held to their meeting (`lawOf('every')`), its
mark the mover's presence in every pass that lights the room. The mark's signature shows at rest
where the chart says (`showsAt`): the chart's soundness. A chart's proof may name its own plan of
cadences and speeds (`proveChart`).
The proof prints one JSON line of its numbers, and writes the worst image, its twin's and their
difference only when it fails (`.mesure/out/ghost/<id>/`). Each proof names one mutant of its pass
that turns it red.

To add a ghost chart: its module and its line in the index, its isolation and mark; its proof file
calling `proveChart`; a history not yet in `ghostPasses.ts` gets its law there, read from the
engine. A chart a browser must judge — a beat
exists only on a display — names the checker of a play of its page in Chrome
(`bench/runner/charts/<name>Check.ts`, `node bench/runner/sitePlay/sitePlay.ts --chart <id>`, its
settings given by `set:<key>=<value>` paths); a proof another lot writes is named with that lot
(`owed`), and the index test refuses it once on disk with the debt still named.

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

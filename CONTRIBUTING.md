# Contributing to Trillion3D

## The mission

- **Virtualized geometry for the web** (streamed clusters, one DAG cut per frame, visibility buffer,
  TAA, fixed budgets) at the best desktop engines' performance; end goal, real-time dynamic global
  illumination, reflections and shadows within the web's limits, by the measured stages of
  `docs/ENGINE.md` § "Lighting: the target and the stages".
- **A perfect image, then the frame rate**, on web and native: 60 fps at least, 120 at most needed,
  at the screen's resolution and pixel ratio (up to 4K); an open world crossed without a hitch, a
  pop or a hole.
- **Never copy another engine's code, shaders or assets.** Other engines are named only in a
  measurement or comparison table.
- **Parity**: fixed memory and millisecond budgets, residency driven by what the frame reads,
  compression at cook time, no work in a still scene.
- **The engine is the product.** A scene demonstrates it and is never a target: a change is judged
  on generated scenes and on any machine, never on one scene passing.
- **Work follows what is seen.** Every per-frame cost (CPU, GPU, memory, streaming) is bounded by
  the view: 200 m seen cost the same on a 1 km or a 50 km map. Detail follows pixels: a model of
  17 000 triangles covering one pixel draws a few. Per-frame work runs on the GPU; the CPU reacts
  to changes.
- **Design before code.** An engine change states its cost as a formula (what grows with the
  world, the visible objects and the pixels, against the hardware's minimum) and an absolute
  target, and proves it by a law on generated scenes, never by one scene or one machine.

## Building the repository

An application installs `trillion3d` from npm ([README](README.md)); this section is for working on
the repository. Requirements: **Node.js 26** — the CI's, on which the engine's allocation measures
and WebAssembly memories read as in the browsers; an installed package runs from Node 22.18 —,
**pnpm**, and a Rust toolchain with Cargo; the physics cook also needs CMake and a C++17 compiler.
The physics library is a submodule, with Jolt Physics nested in it. Run
`git submodule update --init --recursive` before the cook and before `pnpm test`.

```sh
pnpm install
pnpm run build           # TypeScript → dist/ (ESM + declarations)
pnpm run build:native    # → packages/asset-compiler-rust/target/release/trillion3d-compiler
pnpm test                # unit and integration tests
pnpm run test:native     # cargo test
```

- **Quality bar.** `pnpm run validate` (format, lint, Clippy, unused code, builds, declarations,
  every JS/TS/Rust test) gates each pull request in CI
  ([`quality.yml`](.github/workflows/quality.yml)); `pnpm run test:gpu` adds the proofs on a real
  GPU. The gates: [docs/TESTS.md](docs/TESTS.md#4-quality-gates).
- **Measuring.** Frame time is measured on the GPU bench, which draws its own scene (`bench/kit/`)
  in Node on the machine's GPU through Dawn; a Chrome harness serves the material proof and the
  image proofs. Both, and the reports: [bench/runner/README.md](bench/runner/README.md); the
  rules: "Measure before optimising" below.
- **Architecture.** What each package owns: [packages/README.md](packages/README.md).

## Measure before optimising

- Same input, camera, quality and budgets: image and performance equal or beat `develop`'s. A
  measured regression reopens its issue in 🔴, never holding a merge.
- **Never optimise an unmeasured path**: state its share of the frame on a real scene (the per-step
  CPU profile, the GPU bench), or say it is unknown. A measurement that contradicts a plan wins.
- **Records**: same input, camera, quality, machine, budget, DPR and commit stated; never add CPU
  and GPU times; unmeasured is `null`, never an estimate; before and after interleaved five times at
  least. A per-pass GPU time says _where_, never _how much_: compare frame totals only.
- A pull request proves its change in a minute on the public scene that exercises it
  (`.mesure/assets/`); the full campaign runs once, on the release pull request.
- Outputs go under `.mesure/out/` only (AGENTS.md rule 10); the numbers a claim rests on go in the
  issue's comment.

## Image and fidelity

- No image loss (AGENTS.md rule 1): never a lower displayed resolution or draw distance, never
  transparency turned into masking inside the engine. One exception, a material that was never
  transparent: the compiler cuts a blended material whose base image's alpha is a cutout, from the
  image alone (`texture/cutouts.rs`). A source file is never edited.
- **Two proof classes**, on the pull request's `Image proof class:` line (none declared is class 1):
  1. **Refactor or pure optimisation:** 0 px against `develop`.
  2. **Rendering technique:** within a stated bound of a named reference image (mean and 99.9th
     percentile channel error, mean LDR-FLIP, `bench.ts --reference`), no flicker, trail, hole or
     lost detail.
- A proof needs a stable A/A (0 px); an unstable scene is frozen or replaced. Tolerance: at most
  4 px of A/A on a still capture, isolated to a masked cut-out at the alpha cutoff, declared.

## Streaming, memory and shadows

The rules of #483, for every change to geometry, streaming, memory or shadows:

1. **No hole**: every surface is drawn by the wanted cluster or its nearest resident ancestor.
2. **No image loss**: a still image converges to full detail; coarsening is temporary.
3. **Compiler first**: errors, bounds, cones, page order and roots computed at cook, checked there.
4. **One mechanism per concern**; what a change replaces is deleted in the same pull request.
5. **Fixed budgets, never read from the machine**; out of memory is one level coarser, never a
   crash; a lost device is rebuilt without a reload.
6. **Bounded by the view**, not by the world's size ("Work follows what is seen").
7. **Main thread bounded**: decoding, parsing and IO in workers.
8. **Proven by a test of the invariant**, on two scenes, one an open world.
9. **Nothing rebuilt every frame**: moving content takes the dynamic or GPU-deformation path.
10. **Scenes use the engine**, never a per-frame workaround.

## Code

- Code first, one final test pass, one test per changed behaviour. No dead code (a file or export
  only tests use is dead), no compatibility with abandoned formats, no claim of an unbuilt feature.
- The pre-commit hook checks the format of the staged files and refuses the commit with the command
  that formats them, writing nothing itself; the pre-push hook runs the fast gates,
  `check:changed --push`.
- The pull request's CI is the gate: it runs all of `validate`, the whole suite included.
  `pnpm run check:changed` (changed-file format, lint, types, lines, duplicates, and the unit
  tests the change can affect) reproduces a red here; no merge asks for it.
- Everything in English. Tests, scripts, bench and Rust: 300 lines a file at most; runtime
  modules: no function over 60 lines or a complexity of 20, unless
  `scripts/check/check-cohesion-baseline.json` names it with the reason it cannot be split: it may
  not grow, and its entry falls as it shrinks. The bound reads the functions a branch changes. No duplicated block, no copied helper.
- No list spread into a call that takes any number of arguments (`push(...list)`,
  `Math.max(...list)`, a node's `add(...children)`): past about 100,000 items V8 overflows the
  stack. `packages/math/src/sequence/lists.ts` walks the list instead; the lint refuses the spread
  (`scripts/lint/lint-spread.ts`).
- No buffer capped by `maxByteLength` (a resizable `ArrayBuffer`, a growable `SharedArrayBuffer`):
  it reserves its whole cap of the process's address space, and a renderer refuses buffers once
  its reservations pass about a terabyte. A buffer of the bytes it holds, grown by `resized`
  (`packages/math/src/sequence/resized.ts`); the lint refuses the cap
  (`scripts/lint/lint-buffers.ts`).
- Generic engine: no scene names, no constant tuned on a measurement scene (every value derives
  from what the object carries, or is declared); the engine never reads another project.
- Platform APIs (DOM, filesystem, React, Vite) stay out of the core contracts. `formatVersion`
  apart from `compilerVersion`; unknown formats and incompatible caches refused.
- Build outputs are untracked, except the WebAssembly modules: a change under
  `packages/page-codec-wasm`, or a new pin of `packages/physics-jolt-wasm`, rebuilds and commits
  them.
- `packages/physics-jolt-wasm` is the submodule
  [Trillion3D-Physics](https://github.com/pasquelin/Trillion3D-Physics): change its code there,
  under its own rules and CI. A shared rule reaches it in three steps. `pnpm run
generate:shared-rules` writes its headers in the submodule. Commit and push them in that
  repository. Then commit the new pin here.
- Every browser opens through `launchChrome`, never `chromium.launch`: Chrome for Testing headless,
  the system Chrome visible.
- Personal tools, prompts, indexes and settings stay untracked (`pnpm run check:local`); nothing in
  the workflow requires an assistant.

## Contribution workflow

The path of a change through GitHub. A session on the maintainer's machine lands its work on local
`develop` instead, as AGENTS.md rules 4 and 11 say.

1. Claim the issue (`in progress`, assignee `pasquelin`); branch `<issue>-<name>` from
   `origin/develop` in `.worktrees/<branch>/`, `pnpm install`.
2. Deliver every To-do and Proof item, nothing beyond.
3. Review the whole diff twice: simplification, then correctness against these rules; then
   push: the CI of the pull request, opened as a draft, tests the head (AGENTS.md rule 11).
4. Commit in English, push, add `in review`. Body from `.github/PULL_REQUEST_TEMPLATE.md`,
   `Closes #<issue>` first.
5. Open the pull request, auto-merge on (AGENTS.md rule 11), "Verification" filled: one line per
   To-do and Proof item, `- <item>: delivered in <file:line>, proved by <test>` (the CI checks it).
6. Merged: remove the worktree and branch, set the labels below, check the issue is closed.

**Labels.** Priority `🔴 critical` … `🟢 low`; `in progress` (claimed); `in review` (pushed);
after the merge `to audit`, `to measure` (unless the diff cannot move the frame cost: docs, tests,
scripts, `.github/`), `measuring`, then the recette's `audited` / `audit ko`
and `measure ok` / `measure ko`. On merge, remove `in progress`, `in review`, the assignee and old
verdicts. A ko reopens its issue (`🔴 critical` for frame cost, `🟠 high` otherwise), its comment
starting with the cause (promise, tests, paperwork or design).

**Release** `develop` → `main`: on the boss's word only, its own issue and pull request, when no
issue carries `to audit`, `to measure`, `audit ko` or `measure ko`. Its merge packs the npm packages
(`release.yml`; staged when `NPM_PUBLISH` is `true`, published once the boss approves them in npm's
Staged Packages).

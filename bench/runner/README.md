# Benchmarks and measurement

Two benches, one per question:

- **Frame time: the GPU bench on Dawn** (`bench/dawn/`). The engine draws a scene page in Node on this
  machine's GPU through Dawn, the WebGPU implementation Chrome runs, with no browser, playing a
  scenario identical frame for frame. It is the one bench that times, and its `--ab` the one that
  compares two checkouts' times, or one setting's two values inside one play.
- **Images: the Chrome harness** (`bench/runner/`, this folder). Playwright drives Chrome: the
  engine's image proofs, the screen error of what is drawn, and the published reports. It reads no
  time. A headless run opens Playwright's Chrome for Testing, installed by
  `pnpm exec playwright install chromium`, and a visible one the system Chrome; the channel, and
  the reason (#1635), are in `harness/chrome.ts` alone.
- **Cadence: a site page in Chrome** (`bench/runner/sitePlay/`). An example page of the site played
  in the system's Chrome on the real display, its numbers read off the engine's own stats panel: the
  frame interval a viewer sees, which the bench's virtual clock cannot give
  ([Site pages in Chrome](readme/site-pages-in-chrome.md#site-pages-in-chrome)).

The measurement rules (same input and budgets, `null` for the unmeasured, CPU and GPU never added):
[CONTRIBUTING.md](../../CONTRIBUTING.md#measure-before-optimising). The CPU benchmarks of
`bench/perf/` (`pnpm run perf:all`): [docs/TESTS.md](../../docs/TESTS.md#performance-benchmarks).

Parts, one file per topic: read only the one you need.

- [The GPU bench on Dawn](readme/gpu-bench-usage-and-metrics.md): The `bench/dawn/run.ts` command, the pages and scenarios, the lock, the measured metrics.
- [The GPU bench on Dawn: overlapped passes, dissect, truth images, ghost measure and tools](readme/gpu-bench-dissect-truth-ghost-and-tools.md): Overlapped passes, `--dissect`, truth images, the ghost measure, the sweep tools and the scale laws.
- [The Chrome harness: flags and outputs](readme/chrome-harness.md): The Chrome harness, its flags, its outputs and triangle counters.
- [Assets, reference images, navigation proof, other scenes, single measures and reports](readme/assets-references-and-reports.md): Where scene assets come from, reference images, the navigation image regression proof, measuring another scene, single measures and reports.
- [Site pages in Chrome](readme/site-pages-in-chrome.md): The `sitePlay.ts` command: engine, paths, passes, the cadence chart and the report.

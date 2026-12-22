// The SDK's source entries are public; the GPU proofs run on the bench, outside pnpm test.
// `pageWorker.ts` and `pageIntegrationWorker.ts` are worker entry points: the pool and the
// integration lane load them by URL, never by import; so do the physics session,
// `physicsWorker.ts`, the hardware benchmark, `benchmarkWorker.ts`, and the page's compiler,
// `compilerHostWorker.ts` and `compilerThreadWorker.ts`.
import type { KnipConfig } from 'knip'

const config: KnipConfig = {
  // The root project alone: the other workspaces, the compiler's platform packages
  // (`packages/compiler/*`, #1352), are a `package.json` each and carry no source.
  workspaces: {
    '.': {
      entry: [
        // Served to a bench page as `../runtime/kit.js` (`bench/dawn/page/page.ts`).
        'bench/kit/index.ts',
        // What the site's examples kit imports from the same checkout (`site/examples/kit/*.ts`):
        // the maths it seeds and turns with, and the stats module's corner and source types.
        'packages/math/src/scalar/reals.ts',
        'packages/math/src/constants.ts',
        'packages/sdk-browser/src/modules/stats/index.ts',
        // What the site's name check (its `scripts/check-names-allowed.ts`) imports from the same
        // checkout: the licence identifiers its scan allows too.
        'scripts/check/own-names-allowed.ts',
        'packages/sdk-browser/src/geometry/work/pageWorker.ts',
        'packages/sdk-browser/src/geometry/integration/pageIntegrationWorker.ts',
        'packages/sdk-browser/src/physics/physicsWorker.ts',
        'packages/sdk-browser/src/modules/benchmark/benchmarkWorker.ts',
        'packages/sdk-browser/src/compiler/compilerHostWorker.ts',
        'packages/sdk-browser/src/compiler/compilerThreadWorker.ts',
        // The public API's source (`scripts/sdkApi/sdk-api-model.ts`, `ENTRIES`): the facade below is
        // generated from these four entries, so every name they export is public.
        'packages/sdk-core/src/index.ts',
        'packages/sdk-browser/src/index.ts',
        'packages/sdk-node/src/index.mts',
        'packages/sdk-core/src/llm/index.ts',
        'packages/sdk/{index,browser,node,llm}.{ts,mts}',
        // The second pass of `check:unused` (`scripts/check/check-unused.ts`), read by knip itself.
        'knip.production.config.ts',
        // Every unit test runs by `node --test`: an entry by rule.
        '{packages,bench,tests,scripts}/**/*.test.ts',
        // The scripts `package.json` and the workflows run are found by knip itself. Any other
        // script is dead.
        // Run by hand: the area-light table fit (`ltcTable.ts`).
        'scripts/dev/ltc-fit.ts',
        // Run by hand: the blue noise masks (`blueNoise.bin`).
        'scripts/dev/blue-noise.ts',
        // Run by `scripts/build/build.ts`, steps of `pnpm run build`.
        'scripts/build/{build-witnesses,copy-resources}.ts',
        // Run by git through the one-line shims of `.githooks/`.
        'scripts/git/hooks/{delegate,pre-commit,pre-push}.ts',
        // Loaded by `node --test` in each test process, and as its reporter (`unit-tests.ts`).
        'scripts/check/green/{observe,reporter}.ts',
        // Run by the pre-commit hook.
        'scripts/lint/check-staged-format.ts',
        'bench/runner/bench.ts',
        'bench/runner/sitePlay/sitePlay.ts',
        // Started by the site play as a heavy step, to compile a scene cache in a child of its own.
        'bench/runner/sitePlay/compileJob.ts',
        // The GPU bench in Node (`pnpm run bench:gpu`, `bench:gpu:suite`), its recorder, and the
        // first module of its worker threads, started by URL (`bench/kit/worker.ts`).
        'bench/dawn/{run,suite,recorder}.ts',
        'bench/kit/workerBoot.ts',
        // The cost model's command lines: the scale laws' sweeps, the model itself.
        'bench/dawn/{laws/sweep,laws/cook,laws/table,model/run}.ts',
        // The visible law on Dawn (#1618), launched by hand, and the one path it spawns by file a process.
        'bench/dawn/laws/visible/{run,path}.ts',
        // The water and anisotropy costs on Dawn, launched by hand.
        'bench/dawn/costs/{waterCost,anisotropyCost}.ts',
        // The reference matrix's digest of a run and its report, launched by hand (#1598).
        'bench/dawn/parity/{digest,compare}.ts',
        'bench/runner/trajectory/trajectory.ts',
        'bench/runner/references/reference.ts',
        // The family imports through the network gate, in a browser, launched by hand (#1629).
        'bench/runner/chunkGate/chunkGate.ts',
        // Compiled by path by the public types audit (`public-types-audit.test.ts`), never imported.
        'tests/integration/public-types-union.fixture.ts',
        // Served to the harness page and imported by URL, never by local import.
        'bench/runner/series/cutPage.ts',
        'bench/runner/harness/explorerPage.ts',
        'bench/runner/lighting/lightingPage.ts',
        'bench/runner/references/referencePage.ts',
        'bench/runner/trajectory/trajectoryPage.ts',
        'bench/runner/harness/measurePage.ts',
        'bench/runner/fluids/fluidsPage.ts',
        // Recette imports these measurement/reference modules by URL (bench/runner/README.md).
        'bench/runner/gaze/gazeNetworkPage.ts',
        'bench/runner/harness/limits.ts',
        'bench/runner/screenError/screenErrorPage.ts',
        // The witness entry: bundled into `dist/witnesses/measurement.js` and imported by URL by those
        // pages; it re-exports the engine's measurement seam.
        'bench/witnesses/measurement.ts',
        // The report's export, launched manually.
        'bench/runner/summary/summaryGlobal.ts',
        'bench/runner/counts/pageQuantization.ts',
        'bench/runner/references/oracle.ts',
        // What the public scenes' caches guarantee (`node --test`, off the unit suite: no assets).
        'bench/runner/screenError/screenError.ts',
        'bench/perf/*/*.perf.ts',
        'bench/perf/*.ts',
        // The GPU proofs (render proofs and kebab-case probes), the page modules they load by path,
        // and the public-API fixtures the type-check test compiles by path. Kit, support and fixture
        // helpers are not entries: an export no test imports is reported.
        'tests/gpu/**/*.gpu.ts',
        'tests/gpu/**/*.chrome.ts',
        'tests/gpu/**/*Page.ts',
        'tests/fixtures/public/*.{ts,mts}',
      ],
      project: [
        'packages/**/*.{ts,mts}',
        // The physics library, a submodule: its own repository checks it.
        '!packages/physics-jolt-wasm/**',
        'scripts/**/*.{ts,mts}',
        'tests/**/*.{ts,mts}',
        'bench/**/*.{ts,mts}',
        '*.{ts,mts}',
      ],
      paths: {
        '/packages/sdk-browser/*': ['packages/sdk-browser/*'],
      },
      // Rust and its formatter, CMake, Emscripten and the C++ compiler (a regex: knip reads `c++` as
      // one) are platform tools. The tap runner is a Stryker plugin, loaded by name
      // (`scripts/check/mutation.ts`).
      ignoreDependencies: ['@stryker-mutator/tap-runner'],
      // `ioreg` and `sips`: macOS's own, the GPU bench reads how busy other programs keep the GPU
      // and decodes the images its pages load. `naga`: the WGSL validator the grass's shader tests
      // run where it is installed, skipped where not (`assertNagaValid`, `seed.fixture.ts`).
      ignoreBinaries: ['rustfmt', /^c\+\+$/, 'ioreg', 'sips', 'naga'],
    },
  },
}

export default config

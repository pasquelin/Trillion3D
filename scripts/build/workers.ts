/** The workers, each bundled standalone from its entry module, as `dist/` names it
 *  (`build-bundle.ts`); a file of its own, which a gate reads without loading the bundler
 *  (`check-module-borders.ts`, through `module-doors.ts`). */
export const WORKERS = [
  'sdk-browser/src/geometry/work/pageWorker.js',
  'sdk-browser/src/geometry/integration/pageIntegrationWorker.js',
  'sdk-browser/src/physics/physicsWorker.js',
  'sdk-browser/src/modules/benchmark/benchmarkWorker.js',
  'sdk-browser/src/compiler/compilerHostWorker.js',
  'sdk-browser/src/compiler/compilerThreadWorker.js',
]

// The sources the core must never hold (`NOT_IN_CORE`), group by group, which `coreSources`
// (`core-sources.ts`) checks the core against: a table apart, so each group a module adds is read
// where the others are.
import { NOT_IN_CORE_MODULES } from './not-in-core-modules.ts'

/** A group of sources the core must never hold: the folders and files it covers (`under`, each a
 *  prefix of a source's path under `dist`), and those of it the core holds all the same (`held`,
 *  each one source's whole path, under its folders or moved out of them as core by nature —
 *  `../check/feature-moves.ts` —: a held file the core no longer holds is stale, and refused). A
 *  group's `held` exempts nothing from another group. */
export interface NotInCore {
  readonly name: string
  readonly under: readonly string[]
  readonly held: readonly string[]
}

/**
 * The sources the core must never hold (#1353): the measurement, fetched only in debug mode, the
 * renderer's own code, fetched only by a page that draws, and the instruments, fetched only by a
 * page that reads them (closed, an instrument costs no byte of the core either). A family's own
 * module in the core already fails the gate by name (`familiesInCore`); these are the sources
 * around them. A new source under a group's folders needs no entry: the core refuses it. One the
 * core must hold is a deliberate byte decision, listed in its group's `held` with its reason.
 */
export const NOT_IN_CORE: readonly NotInCore[] = [
  { name: 'measurement', under: ['sdk-browser/src/measurement/'], held: [] },
  // A page fetches the fields' names, defaults and writes with its first field by name (`fields`
  // family).
  {
    name: 'the fields by name',
    under: [
      'sdk-core/src/world/fields/',
      'sdk-browser/src/session/world/settingsByNameCode',
      'sdk-browser/src/physics/physicsByNameCode',
      'sdk-browser/src/api/gridByNameCode',
      'sdk-browser/src/api/sourceByNameCode',
    ],
    held: [
      // The one check of a value, which every maker runs on the options it is given before it
      // makes anything (`light.spot({ ... })`): the fields' kinds and their rules.
      'sdk-core/src/world/fields/fieldCheck.js',
      'sdk-core/src/world/fields/fieldRanges.js',
      'sdk-core/src/world/fields/fieldTables.js',
      // Moved out of the fields (416e042fbb), core by nature: the world options each family holds
      // beside its rules (`PLACED_IN`), which every world reads as its rules resolve at
      // `createWorld` (`session/world/ruledSwitches.ts`).
      'sdk-core/src/runtime/placedOptions.js',
    ],
  },
  // A page fetches the spline meshes with its first `object.splineMesh` (`splineMesh` family).
  { name: 'the spline meshes', under: ['sdk-core/src/world/spline/'], held: [] },
  {
    name: 'the WebGPU renderer',
    under: [
      'sdk-browser/src/frame/backend/',
      'sdk-browser/src/frame/io/',
      'sdk-browser/src/frame/prepare/',
      'sdk-browser/src/frame/render/',
      // The grain's generator and the finishing's layouts: the budget reads `finishSizes.ts`.
      'sdk-browser/src/post/finish/grain.js',
      'sdk-browser/src/post/finish/finishLayout.js',
      // The lists' and the dispatch grid's WGSL: the budget reads `listBytes.ts`.
      'sdk-browser/src/gpu/dispatch/list.js',
      'sdk-browser/src/gpu/dispatch/grid.js',
      // The surface models' WGSL: a surface declared reads `surfaceFamilyModel.ts`.
      'sdk-browser/src/materials/surface/surfaceModel.js',
    ],
    held: [],
  },
  {
    name: 'the WebGPU shadows',
    // The denoiser of the traced shadows, which the sky light's trace and the traced ambient
    // occlusion read too, stands beside them (`lighting/denoise/`).
    under: [
      'sdk-browser/src/lighting/shadows/',
      'sdk-browser/src/modules/shadows/',
      'sdk-core/src/modules/shadows/',
      'sdk-browser/src/lighting/denoise/',
    ],
    // The shadows module's price, which the core reads through its light doors
    // (`modules/shadows/world/engine.ts`, `sdk-core/src/modules/shadows/engine.ts`): the world's
    // gate on their images and its one reading, which its life (`session/world/slotLife.ts`)
    // turns, and the descriptor the table lists. The memory budget the core splits at a world's
    // creation declares its shadow share (`session/memory/shadowBudgetBytes.ts`): no size module.
    held: [
      'sdk-browser/src/modules/shadows/world/gate.js',
      'sdk-core/src/modules/shadows/descriptor.js',
    ],
  },
  {
    // The instruments' readers, the stats module's report and panel, the renderer's own
    // diagnostics and experiments: the diagnostics family (`diagnostic/see/viewCode.js`), the
    // stats panel family (`modules/stats/panel/panel.js`) and the renderer load them.
    name: 'the instruments',
    under: [
      'sdk-browser/src/diagnostic/',
      'sdk-core/src/diagnostic/',
      'sdk-browser/src/modules/stats/',
      'sdk-core/src/modules/stats/',
    ],
    held: [
      // The world's diagnostic channel, its events and log (`createDiagnosticChannel`).
      'sdk-browser/src/diagnostic/events/channel.js',
      'sdk-browser/src/diagnostic/events/engineDiagnostic.js',
      'sdk-browser/src/diagnostic/events/log.js',
      // The engine's one way to say an error it goes on past, on that log and to the page's
      // window (`reportUncaught`), which a world's frame, the interactive loop, the frame
      // scheduler, the session handle and the physics' and terrain's page handlers run: no
      // instrument, the log's own report. Moved out of the instruments (89fe58e332), core by nature.
      'sdk-browser/src/session/thrown.js',
      // `presentationColorDiagnostic`, which every world runs.
      'sdk-browser/src/diagnostic/events/presentationDiagnostic.js',
      // `CLUSTER_STATE`, which the public API exports.
      'sdk-browser/src/diagnostic/inspection/types.js',
      // The rows the frame path files the time and why records into.
      'sdk-browser/src/diagnostic/rowRing.js',
      // `EngineProfiler` and its frame report (`world.telemetry`).
      'sdk-browser/src/diagnostic/time/frameProfile.js',
      'sdk-browser/src/diagnostic/time/telemetry.js',
      // The cadence the readers ask of the GPU timers (`world.diagnostic.time`, debug mode).
      'sdk-browser/src/diagnostic/time/gpu/cadence.js',
      // The time record the frame files into, and the world's clock of its images it keeps
      // (`TimeRecord.clock`), which stamps every image's record.
      'sdk-browser/src/diagnostic/time/imageClock.js',
      'sdk-browser/src/diagnostic/time/record.js',
      // The engine's one CPU clock.
      'sdk-browser/src/diagnostic/time/stopwatch.js',
      // The CPU steps the frame loop stamps.
      'sdk-browser/src/diagnostic/time/stage/cpuStepTable.js',
      // The pass labels and stages every encoder names (`gpuPassStageOf`, `gpuPassBlockOf`).
      'sdk-browser/src/diagnostic/time/stage/mapping.js',
      'sdk-browser/src/diagnostic/time/stage/passDeclaration.js',
      'sdk-browser/src/diagnostic/time/stage/passLabels.js',
      'sdk-browser/src/diagnostic/time/stage/passTable.js',
      // The why record the frame gate stamps, and the names its integers index.
      'sdk-browser/src/diagnostic/why/names.js',
      'sdk-browser/src/diagnostic/why/record.js',
      // `diagnostic`, the world's sample before its first frame and its notices.
      'sdk-browser/src/diagnostic/world/index.js',
      'sdk-browser/src/diagnostic/world/unmeasured.js',
      'sdk-browser/src/diagnostic/world/worldNotices.js',
      // `compareImages`, `frameStatistics` and `DIAGNOSTICS`, which the public API exports.
      'sdk-core/src/diagnostic/compareImages.js',
      'sdk-core/src/diagnostic/frameStatistics.js',
      'sdk-core/src/diagnostic/views.js',
      // `explainFrame`, which the frame report reads.
      'sdk-core/src/diagnostic/frameTime.js',
      // The stats module the world's modules start, and the frames and the `?profile` clock it
      // files from its start, before its panel arrives.
      'sdk-browser/src/modules/stats/filed.js',
      'sdk-browser/src/modules/stats/frameSeries.js',
      'sdk-browser/src/modules/stats/startStats.js',
      'sdk-browser/src/modules/stats/profile.js',
      'sdk-core/src/modules/stats/descriptor.js',
      // The shown image's interval the started module files at each frame (`filed.ts`).
      'sdk-core/src/modules/stats/shownImage.js',
    ],
  },
  {
    // A compiled model's read and the scene tables it builds from, fetched with the manifestLoad
    // family by the first `scene.load` of one (`session/world/models/modelLoad.ts`), and with the
    // session family by the first session.
    name: 'the model and scene reads',
    under: [
      'sdk-browser/src/session/world/models/modelLoad.js',
      'sdk-browser/src/session/world/models/modelFiles.js',
      'sdk-browser/src/scene/manifestRead.js',
      'sdk-browser/src/scene/tables.js',
      'sdk-browser/src/scene/drive/loadScene.js',
      'sdk-browser/src/lighting/importedLights.js',
      'sdk-core/src/scene/core/tablePartition.js',
      'sdk-core/src/scene/core/tableContracts.js',
    ],
    held: [],
  },
  {
    // The saved scene's reader, fetched with the sceneRead family by the first `scene.fromJSON`.
    name: 'the saved scene reader',
    under: [
      'sdk-browser/src/session/saved/read.js',
      'sdk-browser/src/session/saved/legacySky.js',
      'sdk-browser/src/session/saved/offsets.js',
    ],
    held: [],
  },
  // The groups of the modules, each one module's (`./not-in-core-modules.ts`).
  ...NOT_IN_CORE_MODULES,
  {
    // The page install's passes and the batches that run them, fetched with the pageInstall family
    // by the first pool's installer and awaited before its first page is staged.
    name: 'the page install',
    under: ['sdk-browser/src/geometry/pages/install/'],
    // The installer's shell: a page's magic read, and the family asked (`lazyInstaller`).
    held: ['sdk-browser/src/geometry/pages/install/installer.js'],
  },
  {
    // What an HLOD cell shown draws for its view, and the world's cell links: the code that draws
    // the cells holds them; the core checks a view alone (`geometry/hlod/hlodCellView.ts`).
    name: 'the HLOD cells shown',
    under: [
      'sdk-browser/src/geometry/hlod/hlodSolo.js',
      'sdk-browser/src/geometry/dag/worlds/worldLinks.js',
    ],
    held: [],
  },
  {
    // A material graph's calls flattened into one program, which a graph's compile and a node's
    // preview make (`materials/graph/`): the core asks the graph's calls alone (`holdsNode`).
    name: 'the material graph flattened',
    under: ['sdk-core/src/world/material/graph/flatten.js'],
    held: [],
  },
  {
    // The run-time assemblies, fetched with the assemblies family by the first mesh a world seats
    // (`session/world/worldAssemblies.ts`): the core holds that shell alone.
    name: 'the run-time assemblies',
    under: ['sdk-browser/src/session/world/assemblies/'],
    held: [],
  },
  {
    // The settings resolved into the numbers an image draws with, which the renderer alone reads:
    // the core holds their rules, every world validating them at `createWorld`.
    name: 'the settings resolved',
    under: [
      'sdk-core/src/bounce/viewProbeResolve.js',
      'sdk-core/src/contracts/reflectionResolve.js',
      'sdk-core/src/contracts/fieldSkyOcclusionResolve.js',
      'sdk-core/src/contracts/hitShadingResolve.js',
      'sdk-core/src/contracts/meshFieldTraceResolve.js',
    ],
    held: [],
  },
  {
    // The rest of a geometry its rewrites turned dynamic, fetched with the pageWork family, whose
    // tasks cut it, by the first one turned (`session/world/dynamic/dynamic.ts`, `wants`).
    name: 'the rest of dynamic geometry',
    under: ['sdk-browser/src/session/world/dynamic/dynamicSettle.js'],
    held: [],
  },
  {
    // The frames' pace and the cadence it sets with the cap, which the session's scale reads
    // (`frame/scale/`): the world's views read the cap's rule alone (`frame/capRule.ts`). The
    // pace's entry is a prefix: `framePace.js` and every `framePace*.js` beside it.
    name: 'the frame pace',
    under: ['sdk-browser/src/frame/cadence.js', 'sdk-browser/src/frame/framePace'],
    held: [],
  },
  {
    // What the world simulating a vehicle reads of it — its commands and their words, its tyres'
    // words, whether a set makes it again, the ground its wheels touch (`physics/ground/`, which
    // the tyre marks' laying and the vehicle sounds' voicing read after each step) — fetched with
    // the physics family, and its lists' bounds, the LLM kit's (`trillion3d/llm`): the core makes
    // and checks a vehicle alone (`physics/vehicle/vehicle.ts`), reading the layouts' bounds alone
    // (`physics/vehicle/vehicleBounds.ts`) and the ground's words' layout
    // (`physics/groundWords.ts`).
    name: 'the simulated vehicle',
    under: [
      'sdk-core/src/physics/vehicle/vehicleLayout.js',
      'sdk-core/src/physics/vehicle/vehicleCommands.js',
      'sdk-core/src/physics/vehicle/vehicleHosted.js',
      'sdk-core/src/physics/vehicle/vehicleListLimits.js',
      'sdk-core/src/physics/ground/',
    ],
    held: [],
  },
  {
    // A soft body made from its geometry for the SOFT command — its vertices welded, its masses
    // spread, its gas held under what its skin holds —, which the physics family alone makes
    // (`sdk-browser/src/physics/soft/softBodies.ts`): the core reads a soft body's options alone
    // (`physics/soft/soft.ts`), as a node declares its body.
    name: 'the simulated soft body',
    under: ['sdk-core/src/physics/soft/softBody.js'],
    held: [],
  },
  {
    // The states of each tick held for the page's per-step hooks and read in order as they reach
    // them (`createStepReads`), which a world's physics session alone runs: the core holds the
    // hooks and their delay alone (`physics/step/stepHooks.ts`).
    name: 'the step reads',
    under: ['sdk-browser/src/physics/step/stepReads.js'],
    held: [],
  },
]

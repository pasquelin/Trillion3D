// The sources the core must never hold (`NOT_IN_CORE`), group by group, which `coreSources`
// (`core-sources.ts`) checks the core against: a table apart, so each group a module adds is read
// where the others are.

/** A group of sources the core must never hold: the folders and files it covers (`under`, each a
 *  prefix of a source's path under `dist`), and those of them the core holds all the same (`held`,
 *  each one source's whole path: a held file the core no longer holds is stale, and refused). A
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
    under: ['sdk-browser/src/lighting/shadows/'],
    // The constants and lean size modules, which import no pass, pipeline nor other shader text:
    // the world's settings read the shadows' defaults from the constants, and the memory budget
    // the core splits at a world's creation its shadow shares from the size modules
    // (`session/memory/shadowBudgetBytes.ts`).
    held: [
      'sdk-browser/src/lighting/shadows/vsm/constants.js',
      'sdk-browser/src/lighting/shadows/vsm/layout.js',
      'sdk-browser/src/lighting/shadows/vsm/layoutBytes.js',
      'sdk-browser/src/lighting/shadows/vsm/prefilteredConstants.js',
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
  {
    // The guides: their pass, its packer and their pick, fetched with the guides family by the
    // first guide shown, and the transform control's body — its handles built, drawn, picked and
    // dragged —, fetched with the transformControls family by the first `controls.transform`; a
    // world whose guides module is off fetches neither.
    name: 'the guides',
    under: [
      'sdk-browser/src/modules/guides/',
      'sdk-core/src/modules/guides/',
      'math/src/geometry/planarDistance.js',
    ],
    // The module's price, which the core reads through its light doors
    // (`modules/guides/engine.ts`, `transform/index.ts`, `sdk-core/src/modules/guides/engine.ts`):
    // the world's guide set — the declarations a page makes, the module's word on them — and the
    // life its hooks switch; the control a page makes at once — its options checked, its state and
    // events (`transform.ts`, `transformStyle.ts`) — and the `controls` family that names it; and
    // the descriptor the table lists.
    held: [
      'sdk-browser/src/modules/guides/guideObject.js',
      'sdk-browser/src/modules/guides/guideSet.js',
      'sdk-browser/src/modules/guides/guideShape.js',
      'sdk-browser/src/modules/guides/guidesLife.js',
      'sdk-browser/src/modules/guides/transform/index.js',
      'sdk-browser/src/modules/guides/transform/transform.js',
      'sdk-browser/src/modules/guides/transform/transformStyle.js',
      'sdk-core/src/modules/guides/descriptor.js',
    ],
  },
  {
    // The sequencer and the cine camera, fetched with the cinematics family by a page that plays a
    // sequence or looks through a lens; the core holds only the hook the frame moves a playing
    // sequence by (`sdk-core/src/world/animation/sequenceSteps.js`).
    name: 'the cinematics',
    under: [
      'sdk-browser/src/cinematics/',
      'sdk-core/src/world/sequence/',
      'sdk-core/src/world/camera/cine/',
    ],
    held: [],
  },
  {
    // The animation graph and the mixers' rich update — layers, masks, fades, montages, events and
    // root motion —, fetched with the animation graph's family by the first `animation.graph` or
    // the first frame a mixer asks that update in, and composed by the ragdolls' family: the core
    // holds the mixers' plain update alone (`sdk-core/src/world/animation/mixer.js`).
    name: 'the animation graph',
    under: [
      'sdk-browser/src/animation/',
      'sdk-core/src/world/animation/graph/',
      'sdk-core/src/world/animation/mixerRich.js',
      'sdk-core/src/world/animation/richCode.js',
    ],
    held: [],
  },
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
    // The hardware benchmark: a run, its worker, its tests, their times and their arithmetic,
    // fetched with the benchmark family by the first run a world asks.
    name: 'the hardware benchmark',
    under: ['sdk-browser/src/modules/benchmark/', 'sdk-core/src/modules/benchmark/'],
    // The module's price, which the core reads through its light doors
    // (`modules/benchmark/engine.ts` in both packages): the world's benchmark — the result kept for
    // its adapter, read without a run, and the life its module stops —, the levels that result
    // gives, and the descriptor the table lists.
    held: [
      'sdk-browser/src/modules/benchmark/benchmarkSource.js',
      'sdk-core/src/modules/benchmark/benchmarkResult.js',
      'sdk-core/src/modules/benchmark/descriptor.js',
    ],
  },
  {
    // The rest of a geometry its rewrites turned dynamic, fetched with the pageWork family, whose
    // tasks cut it, by the first one turned (`session/world/dynamic/dynamic.ts`, `wants`).
    name: 'the rest of dynamic geometry',
    under: ['sdk-browser/src/session/world/dynamic/dynamicSettle.js'],
    held: [],
  },
  {
    // The terrain, fetched with its families by the first terrain, and with the saved scene's
    // reader for one read while its module is off (`modules/terrain/saved/engine.ts`).
    name: 'the terrain',
    under: ['sdk-browser/src/modules/terrain/', 'sdk-core/src/modules/terrain/'],
    // The module's price, which the core reads through its light door (`modules/terrain/engine.ts`,
    // `sdk-core/src/modules/terrain/engine.ts`): the world's terrains its hooks start and stop, the
    // level a component is drawn at, which the shadows read, and the descriptor the table lists.
    held: [
      'sdk-browser/src/modules/terrain/worldTerrains.js',
      'sdk-browser/src/modules/terrain/lod.js',
      'sdk-core/src/modules/terrain/descriptor.js',
    ],
  },
  {
    // The audio, fetched with its family by the first sound a world plays; a world whose audio
    // module is off fetches none of it.
    name: 'the audio',
    under: ['sdk-browser/src/modules/audio/', 'sdk-core/src/modules/audio/'],
    // The module's price, which the core reads through its light doors (`modules/audio/engine.ts`
    // in both packages): the world's listener and its line-of-sight queries, the sound's two
    // nodes the page's `object` makes, and the descriptor the table lists.
    held: [
      'sdk-browser/src/modules/audio/listener.js',
      'sdk-browser/src/modules/audio/trace.js',
      'sdk-core/src/modules/audio/sound.js',
      'sdk-core/src/modules/audio/audioVolume.js',
      'sdk-core/src/modules/audio/descriptor.js',
    ],
  },
  {
    // The effects' passes, fetched with their family by the first image whose chain holds a pass
    // that can draw; a world whose effects module is off fetches none of it.
    name: 'the effects',
    under: ['sdk-browser/src/modules/effects/', 'sdk-core/src/modules/effects/'],
    // The module's price, which the core reads through its light doors
    // (`modules/effects/world/engine.ts`, `sdk-core/src/modules/effects/engine.ts`): the world's
    // gate on its chain and the life its hooks switch, the rule by which a pass of each kind draws,
    // the bytes the memory budget reserves for the chain's targets, and the descriptor the table
    // lists.
    held: [
      'sdk-browser/src/modules/effects/world/effectsLife.js',
      'sdk-browser/src/modules/effects/world/gate.js',
      'sdk-browser/src/modules/effects/world/kindSwitches.js',
      'sdk-browser/src/modules/effects/effectChainBytes.js',
      'sdk-browser/src/modules/effects/bloom/bloomFilter.js',
      'sdk-browser/src/modules/effects/motionBlur/motionBlurLayout.js',
      'sdk-browser/src/modules/effects/outline/outlineTarget.js',
      'sdk-core/src/modules/effects/descriptor.js',
    ],
  },
]

// The sources the core must never hold that are one module's (`NOT_IN_CORE_MODULES`), group by
// group, each module's in its own: `NOT_IN_CORE` (`not-in-core.ts`) takes them in among its own
// groups, which `coreSources` (`core-sources.ts`) checks the core against.
import type { NotInCore } from './not-in-core.ts'

/** The groups of the modules — the guides, the animation's cinematics and graph, the hardware
 *  benchmark, the terrain, the audio, the effects, the path tracer, the browser compiler, the
 *  deformation, the heterogeneous volumes, the decals, the subsurface scattering, the sampled
 *  lighting, the single-layer water, the ambient occlusion, the hair strands, the fog, the translucency lighting volume, the reflection captures, the light profiles, the automatic exposure, the rect light pictures, the displacement, the virtual textures, the baked light, the foliage, the instruments, the glTF export, the world partition's page control, the sorted translucency —, each with its
 *  folders and the files of it the core holds all the same (`NotInCore`). */
export const NOT_IN_CORE_MODULES: readonly NotInCore[] = [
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
      'sdk-browser/src/modules/guides/weakList.js',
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
  {
    // The path tracer: its code fetched with its family by the first image that wants it, its row
    // read by the renderer alone; a world whose path tracing module is off fetches none of it.
    name: 'the path tracer',
    under: ['sdk-browser/src/modules/pathTracing/', 'sdk-core/src/modules/pathTracing/'],
    // The module's price, which the core reads through its light doors
    // (`modules/pathTracing/world/engine.ts`, `sdk-core/src/modules/pathTracing/engine.ts`): the
    // world's gate on its views, the life its hooks start and stop and the setting followed as the
    // page's word, and the descriptor the table lists.
    held: [
      'sdk-browser/src/modules/pathTracing/world/worldPathTracing.js',
      'sdk-core/src/modules/pathTracing/descriptor.js',
    ],
  },
  {
    // The browser compiler, fetched with its family by the first compilation or ragdoll's fit in
    // the page; its workers and its WebAssembly lie beside the bundle, out of the core's graph.
    name: 'the browser compiler',
    under: ['sdk-browser/src/compiler/', 'sdk-core/src/modules/compiler/'],
    // The module's price, which the core reads through its light doors (`compiler/index.ts`,
    // `compiler/engine.ts`, `sdk-core/src/modules/compiler/engine.ts`): the two public calls that
    // fetch the family and the memory a run takes by default, the gate of a ragdoll's fit, and the
    // descriptor the table lists.
    held: [
      'sdk-browser/src/compiler/browserCompile.js',
      'sdk-browser/src/compiler/fitGate.js',
      'sdk-core/src/modules/compiler/descriptor.js',
    ],
  },
  {
    // The GPU deformation: its stage, and its stop under an open session, fetched with the
    // deformation family by the first session that deforms while its module runs, the rest of it in
    // the renderer's chunk.
    name: 'the deformation',
    under: ['sdk-browser/src/modules/deformation/', 'sdk-core/src/modules/deformation/'],
    // The module's price, which the core reads through its light doors: the labels the core's pass
    // table files the stage's time by (`deformation/labels/engine.ts`), the world's gate on its
    // sessions and the life that turns it (`deformation/world/engine.ts`), and the descriptor the
    // table lists (`sdk-core/src/modules/deformation/engine.ts`).
    held: [
      'sdk-browser/src/modules/deformation/labels/pass.js',
      'sdk-browser/src/modules/deformation/world/gate.js',
      'sdk-core/src/modules/deformation/descriptor.js',
    ],
  },
  {
    // The heterogeneous volumes: their passes, programs, tables and per-view state, fetched with
    // their family by the first image whose session holds a volume its module draws, the renderer's
    // read side and the reader a session makes of their file.
    name: 'the heterogeneous volumes',
    under: ['sdk-browser/src/modules/volumes/', 'sdk-core/src/modules/volumes/'],
    // The module's price, which the core reads through its light doors
    // (`modules/volumes/world/engine.ts`, `sdk-core/src/modules/volumes/engine.ts`): the world's gate
    // on its volumes, which its life (`session/world/slotLife.ts`) turns, and the descriptor the
    // table lists.
    held: [
      'sdk-browser/src/modules/volumes/world/gate.js',
      'sdk-core/src/modules/volumes/descriptor.js',
    ],
  },
  {
    // The decals: their row, their passes, programs and uniforms, fetched with the renderer and
    // their family by the first image of a session whose scene holds one while their module runs.
    name: 'the decals',
    under: ['sdk-browser/src/modules/decals/', 'sdk-core/src/modules/decals/'],
    // The module's price, which the core reads through its light doors
    // (`modules/decals/world/engine.ts`, `sdk-core/src/modules/decals/engine.ts`): the world's gate
    // on its decals, which its life (`session/world/slotLife.ts`) turns, and the descriptor the
    // table lists.
    held: [
      'sdk-browser/src/modules/decals/world/gate.js',
      'sdk-core/src/modules/decals/descriptor.js',
    ],
  },
  {
    // The subsurface scattering: its row, its passes, their programs and debug views, fetched with
    // the renderer and its family by the first image whose surfaces may carry the model while its
    // module runs.
    name: 'the subsurface scattering',
    under: ['sdk-browser/src/modules/subsurface/', 'sdk-core/src/modules/subsurface/'],
    // The module's price, which the core reads through its light doors
    // (`modules/subsurface/world/engine.ts`, `sdk-core/src/modules/subsurface/engine.ts`): the
    // world's gate on its images, which its life (`session/world/slotLife.ts`) turns, and the
    // descriptor the table lists.
    held: [
      'sdk-browser/src/modules/subsurface/world/gate.js',
      'sdk-core/src/modules/subsurface/descriptor.js',
    ],
  },
  {
    // The sampled lighting: its row, its read side, its passes, their programs, the views'
    // histories and the debug views, fetched with the renderer and its family by the first image
    // its module lights.
    name: 'the sampled lighting',
    under: ['sdk-browser/src/modules/sampledLights/', 'sdk-core/src/modules/sampledLights/'],
    // The module's price, which the core reads through its light doors
    // (`modules/sampledLights/world/engine.ts`, `sdk-core/src/modules/sampledLights/engine.ts`):
    // the world's gate on its images, which its life (`session/world/slotLife.ts`) turns, and the
    // descriptor the table lists.
    held: [
      'sdk-browser/src/modules/sampledLights/world/gate.js',
      'sdk-core/src/modules/sampledLights/descriptor.js',
    ],
  },
  {
    // The single-layer water: its row and read side, its passes and their programs, fetched with
    // the renderer and its family by the first image of a scene that holds water while its module
    // runs.
    name: 'the single-layer water',
    under: ['sdk-browser/src/modules/water/', 'sdk-core/src/modules/water/'],
    // The module's price, which the core reads through its light doors
    // (`modules/water/world/engine.ts`, `sdk-core/src/modules/water/engine.ts`): the world's gate on
    // its images, which its life (`session/world/slotLife.ts`) turns, and the descriptor the table
    // lists.
    held: [
      'sdk-browser/src/modules/water/world/gate.js',
      'sdk-core/src/modules/water/descriptor.js',
    ],
  },
  {
    // The ambient occlusion: its row, its passes, their programs and the views' state, fetched
    // with the renderer and its family by the first image that may draw it while its module runs.
    name: 'the ambient occlusion',
    under: [
      'sdk-browser/src/modules/ambientOcclusion/',
      'sdk-core/src/modules/ambientOcclusion/',
    ],
    // The module's price, which the core reads through its light doors
    // (`modules/ambientOcclusion/world/engine.ts`,
    // `sdk-core/src/modules/ambientOcclusion/engine.ts`): the world's gate on its images, which its
    // life (`session/world/slotLife.ts`) turns, and the descriptor the table lists.
    held: [
      'sdk-browser/src/modules/ambientOcclusion/world/gate.js',
      'sdk-core/src/modules/ambientOcclusion/descriptor.js',
    ],
  },
  {
    // The hair strands: their row, their passes, their programs and the views' strands, fetched
    // with the renderer and their family by the first image of a session whose cache carries
    // strands while their module runs; their file's reader and parser, the session's.
    name: 'the hair strands',
    under: [
      'sdk-browser/src/modules/hair/',
      'sdk-core/src/hair/',
      'sdk-core/src/modules/hair/',
    ],
    // The module's price, which the core reads through its light doors
    // (`modules/hair/world/engine.ts`, `sdk-core/src/modules/hair/engine.ts`): the world's gate on
    // its images, which its life (`session/world/slotLife.ts`) turns, and the descriptor the table
    // lists.
    held: [
      'sdk-browser/src/modules/hair/world/gate.js',
      'sdk-core/src/modules/hair/descriptor.js',
    ],
  },
  {
    // The volumetric fog and the local fog volumes: their row, their passes, their programs and the
    // views' volumes, fetched with the renderer and their family by the first image of a session
    // whose fog builds a volume or that holds a local fog volume while their module runs.
    name: 'the fog',
    under: ['sdk-browser/src/modules/fog/', 'sdk-core/src/modules/fog/'],
    // The module's price, which the core reads through its light doors
    // (`modules/fog/world/engine.ts`, `sdk-core/src/modules/fog/engine.ts`): the world's gate on
    // its images and its one reading, which its life (`session/world/slotLife.ts`) turns, and the
    // descriptor the table lists.
    held: ['sdk-browser/src/modules/fog/world/gate.js', 'sdk-core/src/modules/fog/descriptor.js'],
  },
  {
    // The translucency lighting volume: its row, its passes, its programs and the views' volumes,
    // fetched with the renderer and their family by the first image of a session whose blended
    // surfaces are lit from it, or by such layers as they join, while their module runs.
    name: 'the translucency lighting volume',
    under: ['sdk-browser/src/modules/translucencyVolume/', 'sdk-core/src/modules/translucencyVolume/'],
    // The module's price, which the core reads through its light doors
    // (`modules/translucencyVolume/world/engine.ts`, `sdk-core/src/modules/translucencyVolume/engine.ts`):
    // the world's gate on its images and its one reading, which its life
    // (`session/world/slotLife.ts`) turns, and the descriptor the table lists.
    held: [
      'sdk-browser/src/modules/translucencyVolume/world/gate.js',
      'sdk-core/src/modules/translucencyVolume/descriptor.js',
    ],
  },
  {
    // The reflection captures: their row, their passes, their programs and the captures a runtime
    // holds, fetched with the renderer and their family by the first image of a session whose scene
    // holds a capture, while their module runs.
    name: 'the reflection captures',
    under: ['sdk-browser/src/modules/reflectionCaptures/', 'sdk-core/src/modules/reflectionCaptures/'],
    // The module's price, which the core reads through its light doors
    // (`modules/reflectionCaptures/world/engine.ts`, `sdk-core/src/modules/reflectionCaptures/engine.ts`):
    // the world's gate on its images and its one reading, which its life
    // (`session/world/slotLife.ts`) turns, and the descriptor the table lists.
    held: [
      'sdk-browser/src/modules/reflectionCaptures/world/gate.js',
      'sdk-core/src/modules/reflectionCaptures/descriptor.js',
    ],
  },
  {
    // The light profiles: their atlas, its slots, resampling and sync and the frame's step over it,
    // fetched with the renderer, whose frame fills the atlas; the reader of the cache's profile files,
    // the session's; the IES reader, the `lightProfile` family a page's `loader.lightProfile` fetches.
    name: 'the light profiles',
    under: ['sdk-browser/src/modules/lightProfiles/', 'sdk-core/src/modules/lightProfiles/'],
    // The module's price, which the core reads through its light doors
    // (`modules/lightProfiles/world/engine.ts`, `sdk-core/src/modules/lightProfiles/engine.ts`): the
    // world's gate on its images, which its life (`session/world/slotLife.ts`) turns, and the
    // descriptor the table lists.
    held: [
      'sdk-browser/src/modules/lightProfiles/world/gate.js',
      'sdk-core/src/modules/lightProfiles/descriptor.js',
    ],
  },
  {
    // The light functions: their atlas, its texture, its slot programs, the plan and the frame's
    // step over them, fetched with the renderer, whose frame draws the atlas.
    name: 'the light functions',
    under: ['sdk-browser/src/modules/lightFunctions/', 'sdk-core/src/modules/lightFunctions/'],
    // The module's price, which the core reads through its light doors
    // (`modules/lightFunctions/world/engine.ts`, `sdk-core/src/modules/lightFunctions/engine.ts`):
    // the world's gate on its images, which its life (`session/world/slotLife.ts`) turns, and the
    // descriptor the table lists.
    held: [
      'sdk-browser/src/modules/lightFunctions/world/gate.js',
      'sdk-core/src/modules/lightFunctions/descriptor.js',
    ],
  },
  {
    // The automatic exposure: its measure, its programs and the views' measures, fetched with the
    // renderer and its family by the first image whose exposure is measured while its module runs.
    name: 'the automatic exposure',
    under: ['sdk-browser/src/modules/autoExposure/', 'sdk-core/src/modules/autoExposure/'],
    // The module's price, which the core reads through its light doors
    // (`modules/autoExposure/world/engine.ts`, `sdk-core/src/modules/autoExposure/engine.ts`): the
    // world's gate on its images, which its life (`session/world/slotLife.ts`) turns, and the
    // descriptor the table lists.
    held: [
      'sdk-browser/src/modules/autoExposure/world/gate.js',
      'sdk-core/src/modules/autoExposure/descriptor.js',
    ],
  },
  {
    // The rect light pictures: their atlas, its slots' manager, packing and layout, the passes that
    // draw, copy, filter and clear it and the frame's step over it, fetched with the renderer, whose
    // lights' step draws the atlas.
    name: 'the rect light pictures',
    under: [
      'sdk-browser/src/modules/rectLightPictures/',
      'sdk-core/src/modules/rectLightPictures/',
    ],
    // The module's price, which the core reads through its light doors
    // (`modules/rectLightPictures/world/engine.ts`,
    // `sdk-core/src/modules/rectLightPictures/engine.ts`): the world's gate on its images, which its
    // life (`session/world/slotLife.ts`) turns, and the descriptor the table lists.
    held: [
      'sdk-browser/src/modules/rectLightPictures/world/gate.js',
      'sdk-core/src/modules/rectLightPictures/descriptor.js',
    ],
  },
  {
    // The displaced relief: its row, the tessellation's instance, programs, kernels and patterns'
    // table and the shadow maps' chain over it, fetched with the renderer and its family by the
    // first image of a session whose scene holds a displaced surface while its module runs.
    name: 'the displacement',
    under: ['sdk-browser/src/modules/displacement/', 'sdk-core/src/modules/displacement/'],
    // The module's price, which the core reads through its light doors
    // (`modules/displacement/world/engine.ts`, `sdk-core/src/modules/displacement/engine.ts`): the
    // world's gate on its images, which its life (`session/world/slotLife.ts`) turns, and the
    // descriptor the table lists.
    held: [
      'sdk-browser/src/modules/displacement/world/gate.js',
      'sdk-core/src/modules/displacement/descriptor.js',
    ],
  },
  {
    // The virtual textures' streaming: the feedback's reduction and readback, the requests and the
    // pump that serves them, the barrier's convergence and the image's hearing, fetched with the
    // renderer, which every textured scene's first image streams through.
    name: 'the virtual textures',
    under: ['sdk-browser/src/modules/virtualTextures/', 'sdk-core/src/modules/virtualTextures/'],
    // The module's price, which the core reads through its light doors
    // (`modules/virtualTextures/world/engine.ts`, `sdk-core/src/modules/virtualTextures/engine.ts`):
    // the world's gate on its images, which its life (`session/world/slotLife.ts`) turns, and the
    // descriptor the table lists.
    held: [
      'sdk-browser/src/modules/virtualTextures/world/gate.js',
      'sdk-core/src/modules/virtualTextures/descriptor.js',
    ],
  },
  {
    // The baked light: the lightmap's frame step, its resources on the GPU, the cells' streamer and
    // the debug view of its samples, fetched with the renderer, whose lit image reads it; the
    // reader of the cache's file, the session's.
    name: 'the baked light',
    under: ['sdk-browser/src/modules/bakedLight/', 'sdk-core/src/modules/bakedLight/'],
    // The module's price, which the core reads through its light doors
    // (`modules/bakedLight/world/engine.ts`, `sdk-core/src/modules/bakedLight/engine.ts`): the
    // world's gate on its images, which its life (`session/world/slotLife.ts`) turns, and the
    // descriptor the table lists.
    held: [
      'sdk-browser/src/modules/bakedLight/world/gate.js',
      'sdk-core/src/modules/bakedLight/descriptor.js',
    ],
  },
  {
    // The foliage: a compiled model's surface, its tree and file, and the queries at once over the
    // surfaces held and the copies, fetched with the `modelSurface` family by the first
    // `model.surface()` of a world whose foliage runs.
    name: 'the foliage',
    under: ['sdk-browser/src/modules/foliage/', 'sdk-core/src/modules/foliage/'],
    // The module's price, which the core reads through its light doors (`modules/foliage/engine.ts`,
    // `world/engine.ts`, `life/engine.ts`, `sdk-core/src/modules/foliage/engine.ts`): the checks of a
    // query's inputs made at the call, the one reading of the module's word, its life in a world and
    // the descriptor the table lists.
    held: [
      'sdk-browser/src/modules/foliage/surfaceInputs.js',
      'sdk-browser/src/modules/foliage/world/word.js',
      'sdk-browser/src/modules/foliage/life/life.js',
      'sdk-core/src/modules/foliage/descriptor.js',
    ],
  },
  {
    // The instruments: the debug views' row, what decides it and their code (the `debugViews`
    // family), fetched with the renderer and that family by the first image that asks a view while
    // the module runs.
    name: 'the instruments',
    under: ['sdk-browser/src/modules/instruments/', 'sdk-core/src/modules/instruments/'],
    // The module's price, which the core reads through its light doors
    // (`modules/instruments/world/engine.ts`, `sdk-core/src/modules/instruments/engine.ts`): the
    // world's gate on its images, which its life (`session/world/slotLife.ts`) turns, and the
    // descriptor the table lists.
    held: [
      'sdk-browser/src/modules/instruments/world/gate.js',
      'sdk-core/src/modules/instruments/descriptor.js',
    ],
  },
  {
    // The glTF export: the writer of a scene as a .glb or a .gltf document, fetched with the
    // `gltfExport` family by the first export of a scene whose world runs the module.
    name: 'the glTF export',
    under: ['sdk-browser/src/modules/gltfExport/', 'sdk-core/src/modules/gltfExport/'],
    // The module's price, which the core reads through its light doors
    // (`modules/gltfExport/world/engine.ts`, `sdk-core/src/modules/gltfExport/engine.ts`): the
    // refusal of an export while it is off, and the descriptor the table lists.
    held: [
      'sdk-browser/src/modules/gltfExport/world/word.js',
      'sdk-core/src/modules/gltfExport/descriptor.js',
    ],
  },
  {
    // The pawn: the controllers of the character and of a possessed pawn, the spring arm they stand
    // the camera on and the controls' part the family makes, fetched with the `pawn` family by the
    // first world whose controls ask for one while its pawn module runs.
    name: 'the pawn',
    under: ['sdk-browser/src/modules/pawn/', 'sdk-core/src/modules/pawn/'],
    // The module's price, which the core reads through its light doors (`modules/pawn/engine.ts`,
    // `life/engine.ts`, `sdk-core/src/modules/pawn/engine.ts`): whether a kind of controls is the
    // family's and its round, the module's life in a world and its word on the controls, and the
    // descriptor the table lists.
    held: [
      'sdk-browser/src/modules/pawn/pawnUse.js',
      'sdk-browser/src/modules/pawn/life/life.js',
      'sdk-core/src/modules/pawn/descriptor.js',
    ],
  },
  {
    // The world partition's page control: its streaming sources, its grids' loading ranges, its
    // cells' events and the streaming's completion, fetched with the `partition` family by the
    // first `world.partition()` of a world whose partition module runs. The streaming itself is the
    // engine's (`geometry/partition/`), no part of it.
    name: 'the world partition',
    under: ['sdk-browser/src/modules/worldPartition/', 'sdk-core/src/modules/worldPartition/'],
    // The module's price, which the core reads through its light doors
    // (`modules/worldPartition/world/engine.ts`, `life/engine.ts`,
    // `sdk-core/src/modules/worldPartition/engine.ts`): the refusal of a call while it is off and
    // the one reading of its part `hlod`, its life in a world, and the descriptor the table lists.
    held: [
      'sdk-browser/src/modules/worldPartition/world/word.js',
      'sdk-browser/src/modules/worldPartition/life/life.js',
      'sdk-core/src/modules/worldPartition/descriptor.js',
    ],
  },
  {
    // The sorted translucency: its row, its buffers, its combination and its programs, fetched with
    // the renderer and their family by the first image of a session whose blend programs collect the
    // layers a pixel sorts, while their module runs.
    name: 'the sorted translucency',
    under: ['sdk-browser/src/modules/sortedTranslucency/', 'sdk-core/src/modules/sortedTranslucency/'],
    // The module's price, which the core reads through its light doors
    // (`modules/sortedTranslucency/world/engine.ts`, `sdk-core/src/modules/sortedTranslucency/engine.ts`):
    // the world's gate on its images and its one reading, which its life
    // (`session/world/slotLife.ts`) turns, and the descriptor the table lists.
    held: [
      'sdk-browser/src/modules/sortedTranslucency/world/gate.js',
      'sdk-core/src/modules/sortedTranslucency/descriptor.js',
    ],
  },
]

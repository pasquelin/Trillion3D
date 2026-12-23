import type { EngineError } from '../../../../sdk-core/src/contracts/cache.ts'
import { onDemand, orOwnAddress } from './onDemand.ts'
import { createListeners } from '../../../../sdk-core/src/runtime/listeners.ts'
import { requireSdkWasm } from '../../wasm/sdkWasm.ts'
import { waited } from '../../../../sdk-core/src/runtime/sharedRead.ts'

/** Who hears a family's final refusal (`FAMILY_LOAD_FAILED`): each open world, on its error
 *  channel (`world.diagnostic.error`, `world/handles.ts`), until it closes. */
export const familyRefusals = createListeners<[error: EngineError]>()
/** Who hears the final refusal of a family the image is right without (`family`'s `aside`): each
 *  open world, told as a notice (`family-load-failed`, a warning, on its diagnostic channel), never
 *  on its error channel. */
export const familyNotices = createListeners<[error: EngineError]>()
/** One family of the table: its name, the one loader (`onDemand.ts`), its refusal told — an error
 *  (`familyRefusals`), or a notice for a family nothing drawn depends on (`aside`: the image is
 *  right without it, only slower to draw; `familyNotices`); an address of its chunk's own, after a
 *  failed fetch, imported as it is (`orOwnAddress`). */
const family = <M>(name: string, load: () => Promise<M>, aside = false) =>
  onDemand(name, orOwnAddress(load), (error) =>
    (aside ? familyNotices : familyRefusals).emit(error),
  )

/**
 * The engine's optional families, each the code of one module the CDN bundle makes a chunk
 * of its own (`scripts/build/bundle-fold.ts`, `FAMILY_MODULES`): a page whose scene uses none of them
 * downloads none. A family is started where its use becomes known — the scene's load, which
 * reads its objects and materials, or the public call that enables it — and what uses it waits
 * for it as for any other resource of the scene (`familiesArriving`): the session opens once
 * they have arrived, and a frame that would draw one still on its way is not drawn. A family that
 * could not load keeps the frames that draw with it waiting, and is asked again (`onDemand.ts`) —
 * but a pass slot's code (`../../frame/slots/run.ts`): waited for by the preparation alone, after
 * it the frames draw on without its passes and take them in once it arrives.
 */
export const families = {
  /** The engine's renderer: the page raster and every pass it draws with (`../engine/factory.ts`).
   *  The SDK module the engine's tables live in is the engine's making's (`../prepare.ts`). */
  webgpu: family('WebGPU renderer', () => import('../../frame/backend/webgpuCode.ts')),
  /** The explorer session's opening (`../explorer.ts`, with its preparation and engine), fetched when a world opens its first session. */
  session: family('session', () => import('../../session/explorer.ts')),
  /** The physics session and its worker (`../../physics/worldPhysics.ts`). */
  physics: family('physics', () => import('../../physics/session/session.ts')),
  /** The physics' debris on the GPU (`WorldPhysicsOptions.gpuDebris`), fetched by the first session of a
   *  world that asks for them; without it they are the worker's, so a refusal is a notice. */
  debris: family('GPU debris', () => import('../../physics/debris/sessionDebris.ts'), true),
  /** The ragdolls (`model.ragdoll`, `helper.ragdoll`): made, driven, drawn, and their guides. */
  ragdoll: family('ragdoll', () => import('../../physics/ragdoll/ragdollCode.ts')),
  /** The ragdoll's catalogue (`../../physics/ragdoll/catalogueCode.ts`): its behaviours, acts,
   *  closed lists, staging and tuning, the very values the ragdoll family reads, behind
   *  `ragdoll.catalogue()`, fetched by the first call; loading it runs nothing and loads no
   *  ragdoll's code. */
  ragdollCatalogue: family(
    'ragdoll catalogue',
    () => import('../../physics/ragdoll/catalogueCode.ts'),
  ),
  /** A ragdoll's row of the catalogue staged — its scene built, its body brought to where the row
   *  starts — behind `ragdoll.show(id, params, stimulus, world)`, fetched by the first staging. */
  ragdollStage: family('ragdoll staging', () => import('../../physics/ragdoll/ragdollStage.ts')),
  /** The animation graph (`animation.graph`): its state machine, blend grids and marker sync. */
  animationGraph: family('animation graph', () => import('../../animation/graphCode.ts')),
  /** The terrain: its components, levels, stitched sides, writes and streaming (`terrain.create`). */
  terrain: family('terrain', () => import('../../modules/terrain/terrainCode.ts')),
  /** A terrain's grass (`terrain.grass`): laid out, grown and let go by the views' eyes. */
  terrainGrass: family('terrain grass', () => import('../../modules/terrain/grass/grassCode.ts')),
  /** The particle steps and draws. */
  particles: family('particles', () => import('../../modules/particles/particleCode.ts')),
  /** WebGPU transmission: the stages every transmissive surface draws through, and its distortion. */
  transmission: family('transmission', () => import('../../blend/transmission/family.ts')),
  /** WebGPU skinning, morphing and the waves of `mesh.waves`. */
  deformation: family('deformation', () => import('../../modules/deformation/deformationCode.ts')),
  /** The effect chain's passes. */
  effects: family('effects', () => import('../../modules/effects/effectCode.ts')),
  /** The guide passes, and the pick of what they draw (`world.raycast` asked its `guides`). */
  guides: family('guides', () => import('../../modules/guides/guideCode.ts')),
  /** The transform control's body (`../../modules/guides/transform/transformCode.ts`): its handles
   *  built, drawn, picked and dragged, behind `controls.transform`, fetched by the first control. */
  transformControls: family(
    'transform control',
    () => import('../../modules/guides/transform/transformCode.ts'),
  ),
  /** The WebGPU feedback A/B measurements, the frame inspection, the reader of why each image was
   *  drawn and the reader of the frame's time. */
  diagnostics: family('diagnostics', () => import('../../diagnostic/see/viewCode.ts')),
  /** The measurement's build provenance table and frame report. */
  measurement: family('measurement', () => import('../../measurement/measurementCode.ts')),
  /** The hardware benchmark's run, which a page asks (`world.quality.benchmark()`). */
  benchmark: family(
    'hardware benchmark',
    () => import('../../modules/benchmark/hardwareBenchmark.ts'),
  ),
  /** The world pages' server, under their detached source (`../../geometry/hlod/worldRoots.ts`, `stream`). */
  worldStream: family('world stream', () => import('../../geometry/hlod/worldRootPages.ts')),
  /** The stats module's panel (its words and its drawing) and the report it shows, built from the
   *  frames the module filed (`collectStats`), loaded only once a world asks for a panel. */
  statsPanel: family('stats panel', () => import('../../modules/stats/panel/panel.ts')),
  /** The engine's loading indicator over a world's canvas (`../world/loading/follow.ts`), fetched
   *  the first time a world on a canvas of a document has something to say; the image is the same
   *  without it, so a refusal is a notice. */
  loadingIndicator: family(
    'loading indicator',
    () => import('../../session/world/loading/indicator.ts'),
    true,
  ),
  /** The prepared scene's load (`../../scene/drive/scene.ts`): its tables, build, partition cells
   *  and replication, run once a scene is loaded (`../../scene/drive/loadScene.ts`). */
  sceneDrive: family('scene load', () => import('../../scene/drive/scene.ts')),
  /** The CPU geometry-page decoder behind the public `page.decode`, and the format's gate
   *  `page.httpSource` checks each page by: the engine itself decodes no page on the CPU (the GPU
   *  reads them in place), so only a page that asks downloads it. */
  /** The page tasks' worker pool and the CPU kernels they run (`../../geometry/work/host.ts`), loaded by the first task;
   *  and the rest of a geometry its rewrites turned dynamic, which these tasks cut
   *  (`../../session/world/dynamic/dynamicSettle.ts`). */
  pageWork: family('page tasks', () => import('../../geometry/work/workCode.ts')),
  pageCodec: family('page decoder', async () => {
    // The decoder is the SDK module's (`wasm/decode.rs`): the chunk arrives once the module has —
    // its import at an address of its own (`orOwnAddress`) follows its fetch, after the module.
    await requireSdkWasm()
    return import('../../geometry/codec/geometryPage.ts')
  }),
  /** The manifest's read, its pages' checks and the voxel levels (`../../scene/manifestRead.ts`), and a compiled model's read, which
   *  begins with its manifest's (`scene.load`, `../world/models/modelLoad.ts`), fetched by the first model or session that reads one. */
  manifestLoad: family('manifest load', () => import('../../scene/manifestLoad.ts')),
  /** The saved scene's reader behind `scene.fromJSON` (`../../session/saved/read.ts`): every node, shape,
   *  material and light built again, fetched by the first read. */
  sceneRead: family('saved scene read', () => import('../../session/saved/read.ts')),
  /** The glTF 2.0 writer behind `scene.exportGlb` and `scene.exportGltf`
   *  (`../../modules/gltfExport/export.ts`), fetched by the first export. */
  gltfExport: family('glTF export', () => import('../../modules/gltfExport/export.ts')),
  /** The material graph's compiler, and a graph's check and cost and the values its parameters take
   *  (`../../materials/graph/graphCode.ts`): fetched as the preparation of a session whose scene
   *  holds a graph starts, by the first graph a session comes to hold (`graphCompiler.ts`), or by
   *  the first `material.check`, `material.cost` or `material.parameterValue`. */
  materialGraph: family('material graph', () => import('../../materials/graph/graphCode.ts')),
  /** A node's preview with no world (`../../materials/graph/preview/previewRun.ts`), behind
   *  `capture.graphNode`, fetched by the first preview: no page downloads it before its first
   *  image. */
  graphPreview: family(
    'graph preview',
    () => import('../../materials/graph/preview/previewRun.ts'),
  ),
  /** The sequence player and the film camera (`../../cinematics/cinematicsCode.ts`), behind
   *  `animation.sequence`, `animation.curve` and `camera.cine`, fetched by the first of them. */
  cinematics: family('cinematics', () => import('../../cinematics/cinematicsCode.ts')),
  /** The worlds' sound, the audio module's code (`../../modules/audio/audioCode.ts`): the voices,
   *  their attenuation, occlusion and rooms, fetched by the first sound a world plays. */
  audio: family('audio', () => import('../../modules/audio/audioCode.ts')),
  /** The page's audio (`../../api/pageAudioCode.ts`), no module's: the page's one `AudioContext`
   *  and the decoding of a file on it, fetched by the first file `loader.sound` decodes, or with
   *  the audio family, whose code mixes into it. */
  pageAudio: family('page audio', () => import('../../api/pageAudioCode.ts')),
  /** The copies of a model a full-scope compile put in one cell (`object.instances`): the read of
   *  that cell and its rows at every copy (`../../session/world/models/modelCopiesCode.ts`),
   *  fetched by the first copies of such a model. */
  modelCopies: family(
    'model copies',
    () => import('../../session/world/models/modelCopiesCode.ts'),
  ),
  /** What the player drives (`../../modules/avatar/avatarCode.ts`): the character's controls, a
   *  possessed avatar's and the arm camera they stand the camera on, fetched by the first world whose
   *  controls ask for one (`world.controls.kind = 'character'`, `world.controls.possess`). */
  avatar: family('avatar', () => import('../../modules/avatar/avatarCode.ts')),
  /** A compiled model's images shown live in place of their cooked chains, and given back
   *  (`../world/models/modelImagesCode.ts`), behind `model.setImage` and `model.resetImage`,
   *  fetched by the first of them. */
  modelImages: family(
    'model images',
    () => import('../../session/world/models/modelImagesCode.ts'),
  ),
  /** Whether a loaded model a change set brought draws whole, what it replaces drawn till then
   *  (`../../session/world/models/modelArrivalCode.ts`), fetched by the first model replaced. */
  modelArrival: family(
    'model arrival',
    () => import('../../session/world/models/modelArrivalCode.ts'),
  ),
  /** The run-time assemblies (`../../session/world/assemblies/assemblies.ts`): the static
   *  placements a page made, merged cell by cell once quiet, fetched by the first mesh a world seats
   *  that may join one (`../world/worldAssemblies.ts`); until it lands, each placement draws itself.
   *  Aside: refused, the image is the same, so it is told as a notice, not an error. */
  assemblies: family(
    'run-time assemblies',
    () => import('../../session/world/assemblies/assemblies.ts'),
    true,
  ),
  /** A compiled model's collision surface on the page (`../../modules/foliage/surfaceCode.ts`): read and
   *  held by `model.surface()`, which fetches it, and queried at once by `world.raycastNow` and
   *  `world.overlapNow`, which read the surfaces held, none before it arrived. */
  modelSurface: family('model surface', () => import('../../modules/foliage/surfaceCode.ts')),
  /** A compiled model's image taken in its world (`../../api/capture/modelCapture.ts`), behind
   *  `capture.model`, fetched by the first of them. */
  modelCapture: family('model capture', () => import('../../api/capture/modelCapture.ts')),
  /** The model compiler's run in the page (`../../compiler/pageCompile.ts`), behind
   *  `prepareInBrowser`, `listNodesInBrowser` and a ragdoll's fit (`ragdoll.refit`,
   *  `ragdoll.fitPart`), fetched by the first compilation. */
  browserCompiler: family('compiler', () => import('../../compiler/pageCompile.ts')),
  /** The reader of an IES file into a light profile (`../../modules/lightProfiles/ies/iesCode.ts`), behind
   *  `loader.lightProfile`, fetched by the first file read. */
  lightProfile: family('light profile', () => import('../../modules/lightProfiles/ies/iesCode.ts')),
  /** The ambient occlusion's passes (`../../modules/ambientOcclusion/aoCode.ts`), behind its row of
   *  the renderer's pass slots (`../../frame/slots/table.ts`), fetched by the first image that
   *  wants it. */
  ambientOcclusion: family(
    'ambient occlusion',
    () => import('../../modules/ambientOcclusion/aoCode.ts'),
  ),
  /** The path tracer (`../../modules/pathTracing/pathTracingCode.ts`): its traced image, its
   *  denoiser, its tables and the views' accumulations, behind its row of the renderer's pass slots
   *  (`../../frame/slots/table.ts`), fetched by the first image that wants it. */
  pathTracing: family('path tracing', () => import('../../modules/pathTracing/pathTracingCode.ts')),
  /** The density volumes' passes (`../../modules/volumes/volumesCode.ts`): their shadows, the
   *  volumes laid over the lit image, their programs, tables and per-view state, behind their row of
   *  the renderer's pass slots (`../../frame/slots/table.ts`), fetched by the first image of a
   *  session that holds a volume its module draws. */
  volumes: family('density volumes', () => import('../../modules/volumes/volumesCode.ts')),
  /** The decals' passes (`../../modules/decals/decalCode.ts`): laid over the surfaces the resolve
   *  wrote and their emissions added to the lit image, their programs, uniforms and per-view
   *  records, behind their row of the renderer's pass slots (`../../frame/slots/table.ts`), fetched
   *  by the first image of a session whose scene holds a decal its module draws. */
  decals: family('decals', () => import('../../modules/decals/decalCode.ts')),
  /** The grass blades' passes (`../../modules/terrain/grass/blades/bladesCode.ts`): the world's
   *  varieties of blades sown on the GPU and drawn into the surfaces the resolve wrote, before the
   *  decals, their programs, the world's wind and the views' push fields, lists and clipmaps,
   *  behind their row of the renderer's pass slots (`../../frame/slots/table.ts`), fetched by the
   *  first image of a session whose terrains grow a variety of blades. */
  grassBlades: family(
    'grass blades',
    () => import('../../modules/terrain/grass/blades/bladesCode.ts'),
  ),
  /** The tyre marks' pass (`../../modules/marks/markCode.ts`): the world's marks laid over the
   *  surfaces the resolve wrote, after the decals, their program and the nodes' copy, behind their
   *  row of the renderer's pass slots (`../../frame/slots/table.ts`), fetched by the first image of
   *  a session whose world's vehicles laid a mark its module draws. */
  marks: family('tyre marks', () => import('../../modules/marks/markCode.ts')),
  /** The subsurface scattering's passes, their programs and debug views
   *  (`../../modules/subsurface/subsurfaceCode.ts`), behind its row of the renderer's pass slots
   *  (`../../frame/slots/table.ts`), fetched by the first image that wants it. */
  subsurface: family(
    'subsurface scattering',
    () => import('../../modules/subsurface/subsurfaceCode.ts'),
  ),
  /** The sampled lighting's passes, their programs, the views' histories and debug views
   *  (`../../modules/sampledLights/sampledLightsCode.ts`), behind its row of the renderer's pass
   *  slots (`../../frame/slots/table.ts`), fetched by the first image that wants it. */
  sampledLights: family(
    'sampled lights',
    () => import('../../modules/sampledLights/sampledLightsCode.ts'),
  ),
  /** The thin water's passes and their own programs
   *  (`../../modules/water/passes/waterCode.ts`), behind its row of the renderer's pass slots
   *  (`../../frame/slots/table.ts`), fetched by the first image that may draw water. */
  water: family('thin water', () => import('../../modules/water/passes/waterCode.ts')),
  /** Whether a view shows a world's water move (`../../modules/water/sight/waterSight.ts`), behind
   *  its physics' frame, fetched by the first frame of a world that holds water, carried by waves
   *  or thin: until it lands the water moves and is drawn as one in view, so a refusal is a notice. */
  waterSight: family('water sight', () => import('../../modules/water/sight/waterSight.ts'), true),
  /** The volumetric fog's and the fog spheres' own passes — the volume, its lights, static
   *  and traced terms, voxelisation and sun light pattern, the local volumes' plan, lists and sky
   *  term — (`../../modules/fog/fogCode.ts`), behind their row of the renderer's pass slots
   *  (`../../frame/slots/table.ts`), fetched by the first image of a session whose scene's fog
   *  builds a volume or that holds a fog sphere. */
  fog: family('fog', () => import('../../modules/fog/fogCode.ts')),
  /** The translucent light volume's own passes — its GPU work, injection, filters, marks and
   *  the spheres of its debug view — (`../../modules/translucentLightVolume/translucentLightVolumeCode.ts`),
   *  behind their row of the renderer's pass slots (`../../frame/slots/table.ts`), fetched by the
   *  first image of a session whose blended surfaces are lit from it, or by blended layers lit from
   *  it as they join (`../../modules/translucentLightVolume/ahead.ts`). */
  translucentLightVolume: family(
    'translucent light volume',
    () => import('../../modules/translucentLightVolume/translucentLightVolumeCode.ts'),
  ),
  /** The cube captures' passes — the captures made and kept, their look at an image
   *  submitted and their start of the one due, their programs —
   *  (`../../modules/cubeCaptures/cubeCapturesCode.ts`), behind their row of the
   *  renderer's pass slots (`../../frame/slots/table.ts`), fetched by the first image of a session
   *  whose scene holds a cube capture while the settings make them. */
  cubeCaptures: family(
    'cube captures',
    () => import('../../modules/cubeCaptures/cubeCapturesCode.ts'),
  ),
  /** The sorted translucency's own passes — the buffers a pixel's layers are collected in, their
   *  grants, the combination that composes them and its programs, the frame's asks —
   *  (`../../modules/sortedTranslucency/sortedTranslucencyCode.ts`), behind their row of the
   *  renderer's pass slots (`../../frame/slots/table.ts`), fetched by the first image of a session
   *  whose blend programs collect the layers a pixel sorts (the project switch `sortedTranslucentPixels`). */
  sortedTranslucency: family(
    'sorted translucency',
    () => import('../../modules/sortedTranslucency/sortedTranslucencyCode.ts'),
  ),
  /** The planar reflections' passes — the mirrored views drawn before the main view, their images
   *  prefiltered and laid over its reflection, their programs —
   *  (`../../modules/planarReflections/planarReflectionsCode.ts`), behind their row of the
   *  renderer's pass slots (`../../frame/slots/table.ts`), fetched by the first image of a session
   *  whose scene holds a planar reflection. */
  planarReflections: family(
    'planar reflections',
    () => import('../../modules/planarReflections/planarReflectionsCode.ts'),
  ),
  /** The traced reflections' trace — its kernels, encode, groups and stages, the hit shading's own
   *  passes, the probe cache's stage, the see-through surfaces drawn by rays —
   *  (`../../modules/reflections/reflectionsCode.ts`), behind their row of the renderer's pass slots
   *  (`../../frame/slots/table.ts`), fetched as the preparation of every session starts while its
   *  module runs (`reflectionsAhead`), whose step that makes the depth pyramid makes the trace's
   *  kernels with it, as before they moved. */
  reflections: family(
    'traced reflections',
    () => import('../../modules/reflections/reflectionsCode.ts'),
  ),
  /** The bounce's code — the probes and their pool, the probe cache, the view probes, the
   *  diffuse grid, the resampled gather — (`../../modules/bounce/bounceCode.ts`), behind its row
   *  of the renderer's pass slots (`../../frame/slots/table.ts`), fetched as the preparation of a
   *  session whose image would run it starts (`bounceAhead`), whose frame entries rig the probes once
   *  it arrived, as they did before it moved. */
  bounce: family('bounce', () => import('../../modules/bounce/bounceCode.ts')),
  /** The shadows' code — the shadow maps, the classic atlas and the field shadows, the capsule,
   *  contact, first-person, per-object and ray-traced shadows — (`../../modules/shadows/shadowsCode.ts`),
   *  behind their row of the renderer's pass slots (`../../frame/slots/table.ts`), fetched as the
   *  preparation of a session where a light takes a shadow starts (`shadowsAhead`), whose step that
   *  makes the maps' pipelines waits for it, as it made them before they moved. */
  shadows: family('shadows', () => import('../../modules/shadows/shadowsCode.ts')),
  /** The sky's code — the sky light's capture, the clouds, their shadow maps, the backdrop and the
   *  sky meshes' capture — (`../../modules/sky/skyCode.ts`), behind its row of the renderer's pass
   *  slots (`../../frame/slots/table.ts`), fetched as the preparation of a session whose view draws
   *  the lit image and whose world's sky module runs starts (`skyAhead`), or by the first such image
   *  after: a world whose sky is off, or a raw view, downloads none of it. */
  sky: family('sky', () => import('../../modules/sky/skyCode.ts')),
  /** The hair strands' passes — their visibility, lighting, composition, shadow over the surfaces
   *  and debug views — (`../../modules/hair/hairCode.ts`), behind their row of the renderer's pass
   *  slots (`../../frame/slots/table.ts`), fetched by the first image of a session whose cache
   *  carries strands while they are on. */
  hair: family('hair strands', () => import('../../modules/hair/hairCode.ts')),
  /** The automatic exposure's measure — the histogram's and the basic method's programs, setup,
   *  texts and pass, the measure's buffers and the metering mask's texture —
   *  (`../../modules/autoExposure/autoExposureCode.ts`), behind its row of the renderer's pass
   *  slots (`../../frame/slots/table.ts`), fetched by the first image whose exposure is measured. */
  autoExposure: family(
    'automatic exposure',
    () => import('../../modules/autoExposure/autoExposureCode.ts'),
  ),
  /** The tessellation of the displaced surfaces — the instance a raster holds, its programs,
   *  kernels and patterns' table, the shadow maps' chain over it —
   *  (`../../modules/displacement/displacementCode.ts`), behind its row of the renderer's pass
   *  slots (`../../frame/slots/table.ts`), fetched by the first image of a session that may
   *  tessellate: its setting on and its scene holding a displaced surface. */
  displacement: family(
    'displacement',
    () => import('../../modules/displacement/displacementCode.ts'),
  ),
  /** The debug views drawn over the composed image that belong to no module behind a row of its
   *  own (`../../modules/instruments/debugViewsCode.ts`), behind their row of the renderer's pass
   *  slots (`../../frame/slots/table.ts`), fetched by the first image that asks one. */
  debugViews: family('debug views', () => import('../../modules/instruments/debugViewsCode.ts')),
  /** The spline meshes (`../../api/splineMeshCode.ts`): the curve, its bake and its node, behind
   *  `object.splineMesh`, fetched by the first of them. */
  splineMesh: family('spline meshes', () => import('../../api/splineMeshCode.ts')),
  /** The fields by name (`../../api/fieldsCode.ts`): the reflection data of the objects' and the
   *  world's fields — the tables of their names, kinds and bounds — and their checks, behind
   *  `fields()`, which loads it once (`../../api/fieldsFamily.ts`). */
  fields: family('fields', () => import('../../api/fieldsCode.ts')),
  /** The headless worlds (`../../api/headlessCode.ts`): a world that draws and simulates nothing,
   *  behind `headless()`, which loads it once (`../../api/headlessFamily.ts`). */
  headless: family('headless worlds', () => import('../../api/headlessCode.ts')),
  /** A world's partition (`../../modules/worldGrid/partitionCode.ts`): its streaming sources, its grids' loading
   *  ranges, its cells' events and the streaming's completion, behind `world.partition()`. */
  partition: family('partition', () => import('../../modules/worldGrid/partitionCode.ts')),
  /** The geometry page install passes, their WGSL and the batches that run them
   *  (`../../geometry/pages/install/installCode.ts`), fetched with the page cache and awaited before
   *  its first page is staged. */
  pageInstall: family('page install', () => import('../../geometry/pages/install/installCode.ts')),
}

/** Each family's chunk in the CDN bundle, by its name in `families`, as the bundle's build writes
 *  it (`scripts/build/bundle-fold.ts`, `chunkPlaceholders`) — blank for a family whose module the
 *  core holds, which has none; none outside that bundle — the module
 *  tree, another bundler's chunks —, whose imports are asked again as they are (`onDemand`). */
declare const __TRILLION3D_FAMILY_CHUNKS__: Readonly<Record<string, string>> | undefined
const BUNDLE_CHUNKS =
  typeof __TRILLION3D_FAMILY_CHUNKS__ === 'undefined' ? undefined : __TRILLION3D_FAMILY_CHUNKS__

/** Where this module lies, in the bundle beside every chunk: a base, never a file for a bundler to
 *  follow — the chunks are the bundle's own. */
const HERE = import.meta.url

// Each family told its chunk, beside this module in the bundle: an import whose fetch failed goes
// again to an address of that chunk's own.
for (const [name, family] of Object.entries(families)) {
  const chunk = BUNDLE_CHUNKS?.[name]?.trim()
  if (chunk) family.at(new URL(chunk, HERE).href)
}
export type FamilyName = keyof typeof families

/**
 * Starts every family of `names`; answers a promise that settles once each round in flight is over —
 * arrived, or refused and told —, `undefined` when all have arrived. A caller that may go on without
 * a family (`aside`: a capture, drawn with what has arrived) waits for none refused within its pause
 * (`resting`), whose next round would wait the pause out first, and leaves the wait with `signal`
 * (its session closed).
 */
export function familiesArriving(
  names: Iterable<FamilyName>,
  aside?: { signal?: AbortSignal },
): Promise<void> | undefined {
  let waits: Promise<void>[] | undefined
  for (const name of names) {
    const family = families[name]
    if (aside && family.resting()) continue
    family.get()
    if (!family.arrived) (waits ??= []).push(family.settled())
  }
  const all = waits && Promise.all(waits).then(() => undefined)
  return all && waited(all, aside?.signal)
}

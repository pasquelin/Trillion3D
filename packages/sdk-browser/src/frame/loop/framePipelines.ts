import type { ShadeClasses } from '../../visibility/passes/shadePipelines.ts'
import type { ShadeCensus } from '../../visibility/passes/shadeCensus.ts'
import { askGuidePass } from '../render/encodeGuides.ts'
import { askParticles } from '../../modules/particles/gpu/engine.ts'
import { ensureGpuRaster } from '../render/encodeVisSetup.ts'
import { askPrimeHiz } from '../render/primeHiz.ts'
import { startComposeKernels } from '../../placement/compose/gpuComposeFrame.ts'
import { askVisibleStages } from '../render/visibleTables.ts'
import { askRootPasses, startRootPasses } from '../../placement/roots/rootPasses.ts'
import { askBlendReach } from '../../blend/askReach.ts'
import { startFrontStages } from '../../blend/frontPass.ts'
import { startObjectShadowStage } from '../../blend/objectShadow/objectShadowDraw.ts'
import { sortedTranslucencyCode } from '../../modules/sortedTranslucency/engine.ts'
import { askEntryCorners } from '../../blend/transparent/entryCorners.ts'
import { wantsEmissiveAo } from '../prepare/emissiveAoLayer.ts'
import {
  askLobedPrograms,
  planLitTables,
  startBounceLitPrograms,
  startLobedProgram,
} from '../prepare/contractLight.ts'
import { shadowsCode } from '../../modules/shadows/engine.ts'
import { wantsContractLighting } from '../prepare/lit.ts'
import { askAtmosphere } from '../render/encodeAtmosphere.ts'
import { noticeVolumesUnseen } from '../render/volumeFogNotice.ts'
import { bounceCode } from '../../modules/bounce/engine.ts'
import { askTraceFrontStage } from '../../modules/reflections/engine.ts'
import { log } from '../../diagnostic/events/log.ts'
import { takeRefusals } from '../../lighting/deferred/compileLedger.ts'
import { grassBladesWanted } from '../../modules/terrain/grass/engine.ts'
import { askDeviceNoise } from '../prepare/blueNoiseAsk.ts'
import { askFinish } from '../../post/finish/frame.ts'
import { askEffectPrograms, askFusedVelocity } from '../../modules/effects/engine.ts'
import { askEffectChain } from '../render/effectsFrame.ts'
import { askVelocity, startTaaReach } from '../../post/taa/velocityFrame.ts'
import { startDisplacedClasses } from '../../visibility/tessellation/prismFrame.ts'
import { classSetLanded } from '../../placement/append/classGate.ts'
import { followTessellationReady } from '../../visibility/tessellation/ready.ts'
import { presentClassKeys } from '../../gpu/core/presentClasses.ts'
import { takeGraphRefusals } from '../../materials/graph/kept.ts'
import {
  askGraphCompiler,
  enterGraphFrame,
  leaveGraphFrame,
} from '../../materials/graph/graphCompiler.ts'
import { releaseGraphClasses } from '../../materials/graph/surfaceClasses.ts'
import { followGraphRasters } from '../prepare/lateGraphs.ts'
import { atlasOn, sceneHoldsImprints } from '../../lighting/surfaceAtlas/frame.ts'
import { startScreenReflectionPrograms } from '../../lighting/screenSpaceTracing/stage.ts'
import { startDistanceFieldPrograms } from '../../lighting/distanceField/frame.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { askPassSlots, pruneSlots } from '../slots/run.ts'
import { displacementOn } from '../../modules/displacement/engine.ts'

/** The class set each census last asked its classes of. */
const asked = new WeakMap<ShadeCensus, ShadeClasses>()

/** Whether the frames switch to the set writing the emission layer (`withEmissiveAo`): the image
 *  needs the layer and the set in place does not write it. */
const layerOwed = (rt: WebgpuPagesRuntime) =>
  (wantsEmissiveAo(rt) || rt.vis.emissiveAoShown) && !rt.vis.writesEmissiveAo

/**
 * The census's classes, asked of the set in place once taken anew or once the set was replaced (a
 * feedback variant installed). Once the image needs the layer (`wantsEmissiveAo`: a surface of the
 * census can emit or occlude) and the set does not write it, they are compiled in the set writing it
 * (`withEmissiveAo`) alone (`classSetLanded`) — before the session's first image the frames wait for
 * them; after it the images go on with the set in place, without the layer, each landing drawing
 * the view again (`programLanded`) —, which replaces the set at the first frame entry that finds
 * them all compiled. A class let go — by this session's census or another world's — leaves its
 * sets at the first frame entry after (`pruneLetGo`). Nothing is read or allocated while nothing
 * moved. The twins the surface atlas's capture shades with (`imprints`) are its own to swap in, none
 * asked here (`../../lighting/surfaceAtlas/capture/imprintClasses.ts`).
 */
function askShadeClasses(rt: WebgpuPagesRuntime, device: GPUDevice) {
  const { vis } = rt,
    census = vis.shadeCensus,
    classes = vis.shadeClasses
  if (!census || !classes) return
  const retaken = census.retake()
  // The classes of the graphs no surface of any session wears any more give their keys back: this
  // session's are its own, by its visibility state, whatever another world's census says.
  if (retaken) {
    releaseGraphClasses(
      [...census.keys, ...vis.pathTracedClasses, ...presentClassKeys(vis.imprintClasses)],
      vis,
    )
    // A graph that joined the session: the set holding it made aside, then swapped in, no frame held.
    followGraphRasters(rt, device, census)
  }
  pruneLetGo(device, classes)
  if (layerOwed(rt)) {
    const layered = classes.withEmissiveAo()
    if (!classSetLanded(rt, device, layered)) return
    // The drawn view's surfaces take the layer before the resolve (`followEmissiveAo`).
    vis.shadeClasses = layered
    vis.writesEmissiveAo = true
    asked.set(census, layered)
  } else if (retaken || asked.get(census) !== classes) {
    // The classes of an object that joined were compiled before it did (`placement/append/classGate.ts`), and those a value written in place moves a surface into before its rows carry them (`materials/table/materialHold.ts`): the census counts the rows' (`tableRows`). A set replaced found them all landed before it was put in place (`classSetLanded`): its asks are reads. One asked here is a class a drawable came to wear anew.
    for (const key of census.keys) classes.of(key).ask()
    asked.set(census, classes)
  }
}

/** The classes let go since `classes` was last pruned (`classLetGo`) leave its sets and those the
 *  pass slots' arrived codes keep on `device` (`pruneSlots`: the path tracer's shade), whichever
 *  session's census let them go: the
 *  last set that held one drops its pipelines, which the device keeps a while. Each is read once a
 *  census was taken since its last prune (`censusGate`), nothing walked meanwhile. */
function pruneLetGo(device: GPUDevice, classes: ShadeClasses) {
  classes.prune()
  pruneSlots(device)
}

/** The capture's class set and the census revision whose classes it last started (`startImprintClasses`). */
const imprintsStarted = new WeakMap<ShadeCensus, { imprints: ShadeClasses; revision: number }>()

/** The resolve classes the surface atlas's capture shades with (`ShadeClasses.imprints`), started for
 *  every class of the census — those the scene declares and no page wears yet too
 *  (`ShadeCensus.ahead`) — before the cache stands, where the scene carries imprints
 *  (`sceneHoldsImprints`) and the options demand the cache — the bounce's probes read it at their hits
 *  (`demandSurfaceAtlas`), the atlas on (`atlasOn`) —, of the set the frames switch to (`askShadeClasses`): the cache's first
 *  capture finds them made, or starts what is not (`imprintClassesCompiled`). Once a census and a
 *  set: an entry that moved neither walks no class, as `startDisplacedClasses`. */
function startImprintClasses(rt: WebgpuPagesRuntime) {
  const { vis } = rt,
    census = vis.shadeCensus,
    classes = vis.shadeClasses
  if (
    rt.surfaceAtlas ||
    !rt.bounce.wanted ||
    !census ||
    !classes ||
    !atlasOn(rt) ||
    !sceneHoldsImprints(rt)
  )
    return
  const imprints = (layerOwed(rt) ? classes.withEmissiveAo() : classes).imprints()
  const at = imprintsStarted.get(census)
  if (at?.imprints === imprints && at.revision === census.revision) return
  imprintsStarted.set(census, { imprints, revision: census.revision })
  for (const key of census.keys) imprints.of(key).start()
  // And those of the classes the scene declares and no page wears yet (`ShadeCensus.ahead`): a
  // session prepared before its meshes' cuts landed finds them made as each joins (#1677).
  for (const key of census.ahead) imprints.of(key).start()
}

/** The class set, the census revision and whether the session tessellated, whose declared classes
 *  were last started (`startDeclaredClasses`). */
const declaredStarted = new WeakMap<
  ShadeCensus,
  { classes: ShadeClasses; revision: number; displaced: boolean }
>()

/** By each frame entry, and by prepare once the programs the first image binds landed
 *  (`startProgramsAhead`): the classes the surfaces the scene declares and no page wears yet will
 *  draw under (`ShadeCensus.ahead`), and their displaced pipelines where the session tessellates,
 *  started in the set the frames switch to (`askShadeClasses`), no image holding on them (#1677): a
 *  session opened before its scene's cuts landed finds them made as each mesh joins
 *  (`../../placement/append/classGate.ts`). Once a census revision, a set and a tessellation switch,
 *  as `startImprintClasses`: the tessellation turned on later starts the displaced ones. */
function startDeclaredClasses(rt: WebgpuPagesRuntime) {
  const { vis } = rt,
    census = vis.shadeCensus,
    set = vis.shadeClasses
  if (!census || !set || !census.ahead.length) return
  const classes = layerOwed(rt) ? set.withEmissiveAo() : set,
    displaced = displacementOn(rt)
  const at = declaredStarted.get(census)
  if (at?.classes === classes && at.revision === census.revision && at.displaced === displaced)
    return
  declaredStarted.set(census, { classes, revision: census.revision, displaced })
  for (const key of census.ahead) classes.of(key).start()
  if (displaced) for (const key of census.aheadDisplaced) classes.displaced(key).start()
}

/** The engine's blue noise, asked of the device at a frame's entry once a lit image can read it
 *  (the shadow projection, the view probes), a surface dithers its cutout, or blades grow, whose
 *  coming near ones it cuts (`askDeviceNoise`): no frame waits for its file, the light does, and
 *  its landing draws a held view again. */
function askBlueNoise(rt: WebgpuPagesRuntime, device: GPUDevice) {
  if (wantsContractLighting(rt) || rt.vis.materialTable.dithers || grassBladesWanted(rt))
    askDeviceNoise(rt, device)
}

/**
 * Asks, at a frame's entry, the pipelines the frame binds that something which entered the scene
 * since needs — a resolve class a material changed into, the classes writing the emission layer,
 * the guide pass once a guide is shown, the particles' routed draw, the seed of the share the
 * transparents write, the decode and the bins of the visible clusters, the transparent
 * entries' pass once a transparent table is made, the roots' boxes — these
 * four once the session's cut is adopted or made for its first roots, never queued ahead of its
 * compiles —, the
 * lobe code of a lobed surface (`askLobedPrograms`), the per-light path's projection and lit pipelines (`askPerLightLights`), the transparent pass's responsiveness,
 * refraction, display-filter and holdout pipelines (`askBlendReach`), the atmosphere's passes once the scene
 * declares one (`askAtmosphere`), the scene's volume objects its fog shows nowhere named
 * (`noticeVolumesUnseen`; the fog's volume is its code's, asked with the pass slots', and so are the bounce's probes once a lamp, a sky light or a surface that gives light rigs them, with the view probes' kernels once the level casts them, the bounce's code's ask, asked once the first image's programs landed: `PassSlot.ahead`), the blue noise the shadows and the probes read (`askBlueNoise`; the automatic exposure's measure is its code's, asked with the pass slots'), the local exposure's passes once its settings
 * ask them and the compositions that finish the image (`askFinish`), the programs an effect pass that
 * draws needs — the bloom's convolution (`askEffectPrograms`) —, the velocity stage's program once a pass reads the motion
 * (`askVelocity`), the visibility raster once the targets it spans are made —,
 * each compiled off the thread (`PreparedPipeline.ask`): the frame is held while one compiles
 * (`deviceAnswering`), showing the previous image, never compiling one itself. At prepare
 * (`preparing`) the first image waits for the kinds of the effect chain — the motion blur's aside,
 * started once those landed (`KindRules.ahead`) — and the compositions that finish it too, drawn whole; one that a stand-in draws the same image without, or that only a later
 * image binds, is started by each frame entry, no frame held, and by prepare once every program the
 * first image binds landed (`startProgramsAhead`). After the first image the classes writing the
 * emission layer are swapped in (`compiledOrSwapped`), and so are the particles' routed, holdout and
 * picture programs, the local exposure's, the tone table's baking and the fused velocity — known
 * ahead here, the image drawn without them until they land (`askedWhileLoading`) —, and after prepare the programs an effect pass
 * needs are started, not asked: the image is drawn without them until they landed, then with them,
 * never held. Every ask is keyed by the options and what the
 * scene holds, never by what is in view: prepare asks them the same way before the first frame, and
 * a frame after the first image finds them asked (`../../session/world/programsAhead.test.ts`). A
 * session lost, or not prepared, asks nothing.
 */
export function askFramePipelines(rt: WebgpuPagesRuntime, preparing = false) {
  if (rt.gpu.device) {
    const refused = takeRefusals(rt.gpu.device)
    if (refused) {
      // Said on the console too: a refused pipeline leaves its pass undrawn, which with no
      // diagnostic channel open — the default — would leave nothing to read.
      log.warn(`WebGPU pipeline refused: ${refused.join(', ')}`)
      rt.diag.engineDiagnostic('pipeline-refused', 'The device refused to compile a pipeline', {
        pipelines: refused,
      })
    }
  }
  stampAsked(rt)
  // The lit program's tables are decided here, once for the frame, before any ask reads them.
  planLitTables(rt)
  askAll(rt, preparing)
}

/** What the last ask saw: the image and cut it was asked at, the three revisions, and what the asks
 *  read besides — the targets' views (a resize, a format or sample-count change makes them anew), the adopted cut's selection, the census's class set, the surface atlas, the
 *  dithering flag. A new class, a variant of the settings or a lighting program moves one of them
 *  or a revision; a frame that moved none asks nothing the entry did not. */
type Asked = {
  image: number
  cut: number
  frame: number
  scene: number
  view: number
  res: number
  hdr: unknown
  depth: unknown
  selection: unknown
  classes: unknown
  cache: unknown
  dithers: boolean
}
const lastAsked = new WeakMap<WebgpuPagesRuntime, Asked>()

function stampAsked(rt: WebgpuPagesRuntime) {
  const { run, gpu, vis } = rt,
    { revisions } = run.gate
  let at = lastAsked.get(rt)
  if (!at) lastAsked.set(rt, (at = {} as Asked))
  at.image = run.imageRevision
  at.cut = run.cutEpoch
  at.frame = run.frame
  at.scene = revisions.scene
  at.view = revisions.view
  at.res = revisions.resources
  at.hdr = gpu.hdrView
  at.depth = gpu.depthView
  at.selection = run.gpuSelection
  at.classes = vis.shadeClasses
  at.cache = rt.surfaceAtlas
  at.dithers = vis.materialTable.dithers
}

/** The ask again where the frame moved since the entry's: a held frame, which drew nothing and
 *  moved nothing the asks read, asks what the entry just asked, and nothing more. */
export function askFramePipelinesMoved(rt: WebgpuPagesRuntime) {
  const at = lastAsked.get(rt),
    { run, gpu, vis } = rt,
    { revisions } = run.gate
  if (
    at &&
    at.image === run.imageRevision &&
    at.cut === run.cutEpoch &&
    at.frame === run.frame &&
    at.scene === revisions.scene &&
    at.view === revisions.view &&
    at.res === revisions.resources &&
    at.hdr === gpu.hdrView &&
    at.depth === gpu.depthView &&
    at.selection === run.gpuSelection &&
    at.classes === vis.shadeClasses &&
    at.cache === rt.surfaceAtlas &&
    at.dithers === vis.materialTable.dithers
  )
    return
  askFramePipelines(rt)
}

function askAll(rt: WebgpuPagesRuntime, preparing: boolean) {
  const device = rt.gpu.device
  if (!device || rt.run.lost) return
  // A pass that asks the material graph's compiler in these asks asks it for this runtime, none after.
  const within = enterGraphFrame(rt)
  try {
    askEach(rt, device, preparing)
  } finally {
    leaveGraphFrame(within)
  }
}

/** Every ask of a frame's entry (`askAll`), in their order, on the runtime's live `device`. */
function askEach(rt: WebgpuPagesRuntime, device: GPUDevice, preparing: boolean) {
  for (const reason of takeGraphRefusals())
    rt.diag.engineDiagnostic('material-graph-refused', 'A material graph was refused', { reason })
  askShadeClasses(rt, device)
  // The image's word on the tessellation, once the class set it shades with is chosen and before
  // any ask reads it: its programs asked before the first image, swapped in after it.
  followTessellationReady(rt, device)
  askGuidePass(rt, device)
  askParticles(rt, device)
  // The passes beside the cut — the decode and the bins of its clusters, the transparent entries,
  // the roots — once it is adopted, or made for the first roots an empty session takes
  // (`GrowthInFlight.spare`): asked before, they would queue ahead of its own compiles; asked with
  // it, the image those roots join waits on none. The composition's kernels are no frame's to ask:
  // started ahead, a parent links once they landed (`takesLinks`).
  if (rt.run.gpuSelection || rt.growth?.spare) {
    askVisibleStages(rt, device)
    askEntryCorners(rt, device)
    askRootPasses(rt, device)
    // The per-light path's pipelines (`askPerLightLights`), beside the cut's: asked once the cut is adopted too.
    shadowsCode()?.askPerLightLights(rt, device)
  }
  askLobedPrograms(rt, device, preparing)
  askBlendReach(rt)
  askAtmosphere(rt, device)
  noticeVolumesUnseen(rt)
  askBlueNoise(rt, device)
  askFinish(rt, device, preparing)
  askEffectPrograms(rt, device, preparing)
  askEffectChain(rt, device, preparing)
  askVelocity(rt, device)
  askFusedVelocity(rt)
  if (rt.gpu.depthView) ensureGpuRaster(rt, device)
  // The primed pyramid's targets and kernel, once a view asks one (`hizPrime`).
  askPrimeHiz(rt)
  // The code of the pass slots' rows the image wants, fetched: waited for at the preparation, swapped
  // in after it; and the programs of the rows whose code arrived, asked (`askPassSlots`).
  askPassSlots(rt, device, preparing)
  // The material graph's compiler, once a pass asked it before it arrived: waited for at the
  // preparation, swapped in after it (`askGraphCompiler`).
  askGraphCompiler(rt, device, preparing)
  if (!preparing) startProgramsAhead(rt)
}

/**
 * The programs no frame waits for that the options and the scene's content reach — the classes the
 * surface atlas's capture shades with, the displaced classes of the scene's displaced surfaces, the
 * lobed lit program of its lobed surfaces, the bounce's lit programs and its translucent light
 * volume's kernels (`startBounceLitPrograms`, `askTranslucentBounce`), the front stages of its transparents — the traced
 * reflections' front layer's among them (`askTraceFrontStage`) — and the depth stage
 * of their object shadows, the sorted translucency's combination where the project sorts it, the
 * temporal pass's steps over smaller translucency, the kernels of the tree the cut follows, the
 * root boxes kernel and the composition's kernels whatever the scene
 * holds, the one-pass shadow projection's variant the per-light path falls back to, the mark of the shadow
 * pages its transparents read, the distance
 * fields' passes and their run-time kernel where the session's scene will be one of fields —, started after every program a frame binds was asked: by each frame entry, and by prepare
 * once those the first image binds landed (`finishPreparation`), so they never delay it; the image
 * that first needs one finds it made.
 */
export function startProgramsAhead(rt: WebgpuPagesRuntime) {
  const device = rt.gpu.device
  if (!device || rt.run.lost) return
  // The root boxes kernel, every session's; the tree's kernels, once the cut its roots' passes run
  // beside is adopted or made for the first roots (`startRootPasses` reads that cut).
  startRootPasses(rt, device)
  // The composition's: the first parent that moves — at load, or brought after the first image —
  // finds them made (`takesLinks`).
  startComposeKernels(device)
  startImprintClasses(rt)
  startDisplacedClasses(rt)
  startDeclaredClasses(rt)
  startLobedProgram(rt)
  // The bounce's, which no image waits for, the first one included (#1677): its lit programs, and the
  // translucent light volume's kernels, its code's (none asked while it is absent).
  startBounceLitPrograms(rt)
  bounceCode(rt)?.askTranslucentBounce(rt, device)
  startFrontStages(rt)
  // The front stage the trace's front layer is drawn with: no image waits for it, the trace read
  // ready once it landed (`askTraceFrontStage`, #1677).
  askTraceFrontStage(rt)
  // The screen reflections' programs, which no image waits for: the first image the method names the screen in finds them made (#1677).
  startScreenReflectionPrograms(rt)
  startObjectShadowStage(rt)
  sortedTranslucencyCode()?.startOitStages(rt, device)
  startTaaReach(rt, device)
  shadowsCode()?.startOnePassVariants(rt)
  shadowsCode()?.startLayerMarks(rt)
  // The distance fields' (`startDistanceFieldPrograms`): the image that makes the scene of fields — the first, or the one a mesh made
  // by code first joins — finds them made; the object grid's where the surface atlas that reads it holds imprints.
  startDistanceFieldPrograms(rt, device, sceneHoldsImprints)
}

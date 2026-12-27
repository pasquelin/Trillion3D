import { landMeshLight } from '../../lighting/meshLight.ts'
import { arrivalShown } from './arrivalDither.ts'
import { blueNoiseLanded } from '../../gpu/noise/blueNoiseTextures.ts'
import { cpuNow } from '../../diagnostic/time/stopwatch.ts'
import type { ViewCamera } from '../../camera/world.ts'
import { renderGpuCut } from './gpuCut.ts'
import { shadowsFollowSurfaces } from '../../lighting/shadows/casters/followChanges.ts'
import { CAUSE, NOT_DRAWN } from '../../diagnostic/why/names.ts'
import { uploadWorlds } from './worldUpload.ts'
import { holdWebgpuFrame, imageNotDrawn } from '../loop/hold.ts'
import { releaseHeld } from '../loop/slot.ts'
import { countMainImage, taaRuns } from '../backend/state/renderScale.ts'
import { advanceImageNumber } from '../loop/imageNumber.ts'
import { tellOwedShown } from '../loop/slotShown.ts'
import { followFirstImage } from '../loop/firstImage.ts'
import { requestFrameTargets } from '../prepare/targetGrant.ts'
import { refreshBlendScene } from '../../blend/sceneRefresh.ts'
import { copyFadesOf } from './placementTables.ts'
import { followBlendScene, followsItemLayout, mountBlendResources } from '../../blend/resources.ts'
import { followDrawnItems } from '../../blend/itemRanks.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { followLiveTextures } from '../io/memory.ts'
import { followFeedback } from '../prepare/feedbackVariant.ts'
import { followBlendGraphs, followBlendWorld } from '../../blend/growth.ts'
import { enterGraphFrame, leaveGraphFrame } from '../../materials/graph/graphCompiler.ts'
import { followModelSwitches } from '../prepare/lobesTarget.ts'
import { followContactShadows } from '../prepare/lightPrograms.ts'
import { followLamps, followSimpleLights } from './encodeLights.ts'
import { followClosureLimit } from '../prepare/closures.ts'
import { lightingPhase } from '../../lighting/surfaceAtlas/lighting/phase.ts'
import { askFramePipelines } from '../loop/framePipelines.ts'
import { joinLandedRoots } from '../../placement/webgpuGrownCut.ts'
import { imageTimeMs, takeGraphClocks } from '../../materials/graph/clocks.ts'
import { followSkyQuality } from './airState.ts'
import { followOffsets } from './offsetReach.ts'
import { beginTimingFrame } from '../prepare/timing.ts'
import { enterCameraContext } from './cameraPost.ts'
import { captureDrawing } from '../io/captureSlot.ts'
import { imageEntered } from '../../lighting/deferred/compileLedger.ts'

/** Renders one image in the context of the camera it is drawn from (`enterCameraContext`): the
 *  session's own, or its camera's post-process over it, for that image alone. */
export function renderWebgpuPages(rt: WebgpuPagesRuntime, camera: ViewCamera, aspect?: number) {
  landMeshLight(rt)
  const base = rt.context,
    context = enterCameraContext(rt, camera)
  // A pass that asks the material graph's compiler in this image asks it for this runtime, none
  // after it.
  const within = enterGraphFrame(rt)
  rt.context = context
  try {
    return renderImage(rt, camera, aspect)
  } finally {
    rt.context = base
    leaveGraphFrame(within)
  }
}

/** An image asked while a capture draws aside is not drawn, never refused: every view keeps the
 *  image it shows, and the first frame after the capture draws the one owed (`captureDrawing`) —
 *  its frame published all the same, telling what went on the canvas since the frame before
 *  (`tellOwedShown`). A closed or lost session's is refused as ever (`enterImage`). Whether the
 *  capture held it. */
function heldByCapture(rt: WebgpuPagesRuntime) {
  const { run, capture } = rt
  if (!capture.capturing || capture.surfaceRenderAllowed || run.lost || rt.signal.aborted)
    return false
  if (rt.views.active === rt.views.main) tellOwedShown(run)
  captureDrawing(capture)
  return true
}

/** Renders one image: refreshes the scene inputs a row depends on, then hands the frame to the GPU
 *  cut, the engine's one cut (#1483), whichever view is drawn. */
function renderImage(rt: WebgpuPagesRuntime, camera: ViewCamera, aspect: number | undefined) {
  const { run } = rt
  if (heldByCapture(rt)) return
  // A frame that holds its submit for its last image's slot is sent before any other image
  // begins: nothing reaches the device ahead of its work, the image it waited for drawn aside for
  // its own slot (`../loop/slot.ts` `releaseHeld`).
  releaseHeld(rt)
  const main = isMainImage(rt)
  const gpuDevice = enterImage(rt, camera, aspect)
  // The poses the last drawn frame drew are kept as the main view's image opens the frame, held or
  // drawn, before it sends one: every view's main pass of the frame tests against them, and every
  // velocity measures from them (`../../geometry/dag/previousPoses.ts`).
  if (rt.views.active === rt.views.main) run.gpuSelection?.keepPoses()
  // Targets that no longer fit the view are asked: made at once, the frame draws into them; asked
  // the held way, it is held until granted.
  void requestFrameTargets(rt, gpuDevice)
  // A view that asks more detail (`ViewOverrides.lodScale`) cuts at a finer tolerance, one of 1 as is.
  const pixelError = run.gate.pixelError / rt.views.active.overrides.lodScale,
    cam = run.gate.cam
  followSceneInputs(rt, gpuDevice)
  // The session's images are shown from the first drawn once the main view has loaded.
  followFirstImage(rt)
  // Neither the scene, nor the view, nor the resources have moved, and nothing is in flight: the
  // previous image is this one. No CPU step is run below.
  // A measurement draws such an image again instead (`drawsForced`, in the hold).
  const held = holdWebgpuFrame(rt, gpuDevice)
  let ended = false
  // The frame's number moves once, whatever happens, after the passes have encoded: every pass of an image reads the number its hold's decision took.
  try {
    if (held) return
    // What landed before this image is drawn by it, where it is the main view's: no barrier draws
    // again for it (`swapsLanded`). A capture or a side view draws the main view with nothing.
    if (main) imageEntered(gpuDevice)
    // Being drawn: its newcomers take their poses as its cut syncs; the next frame keeps the poses
    // this one draws at once it is submitted (`imageDrawn`).
    run.gpuSelection?.posesDrawing()
    drawFrameInputs(rt, gpuDevice, pixelError, cam)
    const cpuStart = cpuNow()
    resetFrameCounters(rt)
    renderGpuCut(rt, cam, pixelError, cpuStart)
    ended = true
  } finally {
    // An image asked that no exit said drawn or not was not submitted, or threw: never said drawn.
    if (!held) imageNotDrawn(rt, ended ? NOT_DRAWN.unsubmitted : NOT_DRAWN.encodeFailed)
    // An image asked and not drawn is no image: the images counted are the next one drawn's; its
    // frame moves on, every pass's memo of one frame keyed on it (`advanceImageNumber`).
    advanceImageNumber(run, held, main ? rt.timing.clock : null, run.frameVerdict !== 'notDrawn')
    // The images drawn for their slot put on since the last frame told are this frame's to tell.
    if (main) tellOwedShown(run)
  }
}

/** Whether the image under way is the main view's own, not a capture: the one the display's
 *  cadence and the frame's time read, and the world numbers (`ImageClock`). */
const isMainImage = ({ views, capture }: WebgpuPagesRuntime) =>
  views.active === views.main && !capture.capturing

/** The image's entry: the session checked, the grown placements joined, the scale paced and the
 *  gate entered. Returns the device the image draws on. */
function enterImage(rt: WebgpuPagesRuntime, camera: ViewCamera, aspect: number | undefined) {
  const { run, gpu, context } = rt,
    { source } = rt.setup,
    gpuDevice = gpu.device
  // A closed session refuses its image as aborted; an engine disposed under a live session says
  // its device is lost (`WEBGPU_LOST`), the contract a host reads.
  context.signal?.throwIfAborted()
  if (run.lost) throw new Error('WEBGPU_LOST')
  if (!gpuDevice || !gpu.cache) throw new Error('WEBGPU_UNAVAILABLE')
  rt.timing.marks.preStart = cpuNow()
  // Placements grown in place join with the cut made over them, between two images; the growths
  // since the last image take the room of a cut, which they join in this very image, or ask one
  // cut more, made beside this one.
  joinLandedRoots(rt)
  // The display's cadence, read on the main view's frames at the frame's rAF timestamp: the
  // render-scale budget, and its cost where the device cannot timestamp.
  if (isMainImage(rt)) {
    countMainImage(rt)
    // The main image's number kept for its frame's time, and the work outside the images since
    // the last frame closed with it (`world.diagnostic.time`).
    beginTimingFrame(rt)
  }
  run.lastCamera = camera
  // Image entry: order and its guarantees live in `../gate/gateCore.ts`, which also copies the host
  // camera into the engine's — everything that follows only reads the latter. The list of nodes
  // the host can write is only built at a scene change, never per image — twelve instances of the
  // same model re-read that model once.
  run.gate.enterFrame(context, camera, rt.setup.viewport, source, rt.watchedSources, aspect)
  return gpuDevice
}

/** The surfaces whose rows took the values a write in place held them from
 *  (`MaterialTable.followReleased`): the scene moves in place now, as at a material written
 *  (`../io/refreshMaterials.ts`) — the write moved it while the rows still drew the values they
 *  wore —, so what follows the scene's revision draws them anew: a path traced image starts over,
 *  never mixing in samples of the values they wore. The shadow pages over their clusters cut them
 *  as they now are, and the blend programs are checked against the blended ones
 *  (`followBlendGraphs`). */
function heldValuesTaken(rt: WebgpuPagesRuntime, surfaces: ReadonlySet<object>) {
  rt.run.gate.movedInPlace(CAUSE.materialChanged)
  shadowsFollowSurfaces(rt, surfaces)
  followBlendGraphs(rt, surfaces)
}

/** The scene inputs followed before the hold: the atlases' records, the surfaces' records, the
 *  live textures, the feedback output and the pipelines asked. */
function followSceneInputs(rt: WebgpuPagesRuntime, gpuDevice: GPUDevice) {
  const { vis } = rt
  // The atlases' records brought up to their host textures once for the image (#360, #361): a
  // sampling or a placement moved rewrites the texture's header, a resource change that releases a
  // held image. A filter rule switched on or off moves the resolve class of the pages that wear
  // the texture (`FLAG_SAMPLED`): their clusters' records and the transparent records are written again. So
  // does a surface rewritten since in what its clusters read beside its record — a flag, its class —
  // (`follow`, `../../materials/table/materialTable.ts`): a colour, a factor, a map's slot writes its one
  // record and no cluster's.
  // The closures per pixel the surfaces' programs are compiled for, before the records follow them.
  followClosureLimit(rt)
  const sampling = !!vis.textures?.followSampling()
  if (vis.materialTable.follow(vis) || sampling) {
    rt.layout.clusters.infoEpoch++
    vis.shadeCensus?.moved()
    followBlendScene(rt, gpuDevice)
  }
  // A surface whose rows took the values a write in place held them from, once the classes they
  // move into landed (`materialHold.ts`): the scene moved in place now (`heldValuesTaken`).
  vis.materialTable.followReleased(heldValuesTaken, rt)
  followLiveTextures(rt)
  followSkyQuality(rt)
  // The lights' contact shadows folded with them, before the hold asks the lit program their key.
  followContactShadows(rt)
  // The simple lights take the run's settings, before the view's lit state and the program's key read their count.
  followSimpleLights(rt)
  // The lights turned on or off, before any pass of the image reads whether they shine.
  followLamps(rt)
  // The surfaces' format turned since the last image: the scene moved in place.
  followModelSwitches(rt)
  // Textures that came or went switch the pipelines' feedback output, the target following.
  followFeedback(rt, gpuDevice)
  // A water exclusion volume or the object shadow switch that came or went asks the blend programs built again.
  followBlendWorld(rt, gpuDevice)
  // What entered the scene since has its pipelines asked, compiled off the thread: the frame is
  // held on them below (`deviceAnswering`), never compiles one.
  askFramePipelines(rt)
}

/** What a drawn frame brings up before its cut: tiles, worlds, deformation, the view the occluder
 *  history follows and the transparent scene. */
function drawFrameInputs(
  rt: WebgpuPagesRuntime,
  gpuDevice: GPUDevice,
  pixelError: number,
  cam: WebgpuPagesRuntime['run']['gate']['cam'],
) {
  const { run, blendState } = rt,
    marks = rt.timing.marks
  run.diagnosticPixelError = pixelError
  // Nothing is held by default: only adoption of an already-read readback declares it, and every
  // path that does not go through it — a pending image, a view's first cut — remakes everything.
  run.cutHeld = run.cutPosesHeld = false
  marks.gateEnd = cpuNow()
  const worldsMoved = uploadWorlds(rt)
  // The GPU deformation of this image, on the poses just uploaded (#357).
  rt.vis.deformationCode?.updateWebgpuDeformation(rt, cam)
  // The reach the surfaces' offsets add to their roots' bounds, and the shadows they stale.
  followOffsets(rt)
  marks.blendStart = cpuNow()
  // A transparent item READS the world matrix of its source mesh: nothing is to be copied. Only
  // its world box, which is a computation, is remade — and only when the scene has changed matrices.
  // A blended row turned to draw as its HLOD 0 actor or back writes its items' flags too, and a
  // copy's random number or fade its words (`writeItemCopy`).
  const fades = copyFadesOf(rt)
  if (gpuDevice) followDrawnItems(rt, gpuDevice)
  // The records laid out again for the programs in place where those read the other layout: a graph
  // that reads what a copy carries joined, or left (`blendItemWords`).
  if (gpuDevice && followsItemLayout(rt)) {
    blendState.copyFades = fades
    mountBlendResources(rt, gpuDevice)
  } else if (
    (worldsMoved || blendState.proxiesMoved || fades !== blendState.copyFades) &&
    gpuDevice
  ) {
    blendState.proxiesMoved = false
    blendState.copyFades = fades
    // Records, boxes and the plan follow the scene, not the camera: it is here, and nowhere in
    // the image, that the transparent list is walked again — its poses alone while no material
    // moved (`refreshBlendScene`).
    refreshBlendScene(rt, gpuDevice, worldsMoved ? 'moved' : 'proxies')
  }
}

/** The image's counters, zeroed before its cut, and the clocks its graphs read, taken once and given
 *  to the masks that read them. */
function resetFrameCounters(rt: WebgpuPagesRuntime) {
  const { run, context, vis, gpu } = rt
  run.overBudget = false
  run.submittedTriangles = 0
  run.blendPagedTriangles = 0
  run.blendSubmittedTriangles = 0
  run.blendDrawCalls = 0
  takeGraphClocks(run.graphClocks, context.worldClock, imageTimeMs(rt))
  // The masks that read a clock, and the offsets that move vertices, read the clocks and the camera
  // from the graph frame every raster binds (`graphFrameWgsl.ts`).
  const device = gpu.device
  vis.graphFrame.write(
    device,
    run.graphClocks,
    run.gate.cam.eye,
    !!device && blueNoiseLanded(device),
    lightingPhase(rt),
    // The noise walks the image only where a temporal pass averages it and the sequences run.
    taaRuns(rt) && context.freezeTemporalSequences !== true,
    // The rows that arrive are dithered in the page's own view alone, never in a capture.
    arrivalShown(rt),
  )
  run.feedbackWritten = false
  run.hizPyramidFresh = false
  run.depthDrawn = false
  run.gpuMetricsReady = false
}

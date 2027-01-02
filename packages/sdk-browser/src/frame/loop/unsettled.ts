import { viewKey } from '../backend/state/viewKey.ts'
import { shownRootWaits } from '../../placement/growth/growthOf.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { shadowsUnsettled } from '../backend/state/lights.ts'
import { slotsSettling } from '../slots/run.ts'
import { skyCode } from '../../modules/sky/engine.ts'
import { reflectionsPending } from '../../lighting/reflections/gpu.ts'
import { keepsLitImage, reflectionsSettling } from '../../lighting/reflections/frame.ts'
import { drawsNoLight } from '../backend/state/viewOverrides.ts'
import { screenTracesSettling } from '../../lighting/screenSpaceTracing/settling.ts'
import { translucentLightVolumeSettling } from '../../lighting/translucency/read.ts'
import { translucentBounceSettling } from '../../lighting/translucentBounce/frame.ts'
import { texturesVerifying } from '../../modules/virtualTextures/hearing/engine.ts'
import { exposureAdapting, exposureChanged } from '../../post/exposure/frame.ts'
import { finishMoving } from '../../post/finish/frame.ts'
import { worldTimeMoved } from '../../materials/graph/clocks.ts'
import { ALL_ASKS, UNSETTLED_REASONS, type UnsettledReason } from '../../diagnostic/why/names.ts'
import { bitNames } from '../../diagnostic/why/naming.ts'
import { castersSettling, layersOwed } from '../prepare/castersSettling.ts'
import { litProbes } from '../prepare/lit.ts'
import { layersGranting } from '../prepare/layerGrowth.ts'
import { VIEW_CONE_HALF_ANGLE, veilHoldsBox, viewStep } from '../../geometry/streaming/viewBand.ts'
import { DEG2RAD } from '../../../../math/src/constants.ts'
import { length2 } from '../../../../math/src/vector/vector.ts'

/** What can still change the frame, one bit each (`UNSETTLED_REASONS`); `unsettledReasons` names them. */
const BIT = Object.fromEntries(
  UNSETTLED_REASONS.map((reason, index) => [reason, 1 << index]),
) as Record<UnsettledReason, number>
export const TEXTURES_PENDING = BIT.texturesPending,
  SHADOWS_PENDING = BIT.shadowsPending,
  /** The work a camera's move leaves owed by itself, which the move names before (`drawnBecause`,
   *  `hold.ts`): the cut taken under the pose before (`cutMoving`), its readback not adopted yet
   *  (`metricsPending`: every new cut's, and every residency change's, `gpuCutStream.ts`), the pages
   *  it asks still awaited (`cutPending`) and streamed (`residencyBusy`). The textures, the shadows
   *  and the HLOD warming a move also asks stay named first: their own work, not the cut's. */
  CAMERA_MOVE_WORK = BIT.cutMoving | BIT.metricsPending | BIT.cutPending | BIT.residencyBusy,
  /** The final image of an establishment, drawn at the canonical phase of the noise before the view is held (`finalNoiseImage`). */
  NOISE_PHASE = BIT.noisePhase
/** The bits that say the view has not loaded what its scene holds yet: the root cover and the cut's
 *  readback (`viewLoading`, which reads the clusters' records beside them). The finer pages the cut asks past the roots stream
 *  in after, image by image, as they would once shown. */
const LOADING = BIT.bootstrap | BIT.metricsPending
/** What only lights a view, or finishes its image, which a view that draws no light (`drawsNoLight`) never waits for,
 *  though the runtime's own state says it is under way. */
const LIT_WORK =
  BIT.shadowsPending |
  BIT.casterSettling |
  BIT.exposure |
  BIT.finishing |
  BIT.bounceProbes |
  BIT.fogVolume |
  BIT.translucentLightVolume |
  BIT.translucentBounce |
  BIT.viewProbes |
  BIT.screenIndirect |
  BIT.occlusion |
  BIT.fieldsBuilding

/** The run's own state: loss, capture, frame, cut and budget flags, and an image not drawn. */
function runMask(rt: WebgpuPagesRuntime) {
  const { run, capture, timing, layout } = rt
  let mask = 0
  if (run.lost) mask |= BIT.lost
  if (capture.capturing) mask |= BIT.capturing
  if (capture.capturePending) mask |= BIT.capturePending
  if (timing.frameEncoder) mask |= BIT.frameEncoder
  // The image's GPU cut has not been read back yet: its counts are still on their way.
  if (!run.gpuMetricsReady) mask |= BIT.metricsPending
  // A cut taken under other poses or another camera: the next readback may still ask pages. Its lists themselves may
  // move with the view still: the occlusion verdicts wander under the jitter, the image unchanged,
  // and the pages a still cut asks are waited for by `cutPending` and `residencyBusy`.
  if (!run.cutPosesHeld) mask |= BIT.cutMoving
  // A cut past the page budget is a steady state: its surface is drawn by the nearest resident
  // ancestor, and the pages the pool accepted are counted by `cutPending` below.
  if (run.overBudget) mask |= BIT.overBudget
  // Only opaque clusters need occluder history; sky and blend alone do not.
  if (run.noOccluderHistory && layout.packedPages.length > layout.blendedPageCount)
    mask |= BIT.noOccluderHistory
  if (run.deferredDrops.size) mask |= BIT.deferredDrops
  // The view's last image asked was not drawn (`imageNotDrawn`, `hold.ts`): the image it shows is
  // not the one asked, and the next frame draws it, whatever its hold would say.
  if (run.frameVerdict === 'notDrawn') mask |= BIT.notDrawn
  return mask
}
/** The clusters' records, the pages, the shadows and the run-time meshes' fields still on their way. */
function loadMask(rt: WebgpuPagesRuntime) {
  const { run, vis, lights, services } = rt
  let mask = 0
  if (!services.bootstrapState.ready) mask |= BIT.bootstrap
  if (services.residency.busy) mask |= BIT.residencyBusy
  if (services.clustersOwed()) mask |= BIT.clustersOwed
  // Pending tiles must render on arrival, and settle must read what the pose requests: a whole round heard to ask nothing more after the last tile (`verifying`).
  if (vis.textures?.counters.pending || texturesVerifying(rt) || run.textureConverging)
    mask |= BIT.texturesPending
  // A shadow page stale and read, a request report on its way: each must find a frame
  // (`shadowsUnsettled`).
  if (shadowsUnsettled(lights)) mask |= BIT.shadowsPending
  // A caster that moved stays cached as dynamic until enough still frames are drawn
  // (`castersSettling`): a view held before shows other shadows. So does one whose layers asked their pages before something moved.
  if (castersSettling(rt) || layersOwed(rt)) mask |= BIT.casterSettling
  // Pending cut pages must land before holding; the cut difference keeps this count.
  if (services.cutPending.count) mask |= BIT.cutPending
  // Placements placed or moved past what one flush looks at wait for the next (`FLUSH_COST`,
  // `../../placement/coplanar/coplanarLayers.ts`), and those lifted to a layer whose slots are being
  // granted draw on layer 0 meanwhile (`layersGranting`): a still view keeps drawing till every one
  // is layered and drawn on its layer.
  if (vis.coplanar?.layers.pending || layersGranting(rt)) mask |= BIT.coplanarPending
  // An HLOD switch waiting on its actor's warm-up switches on a later cut: a still view keeps
  // drawing till it has (`../prepare/hlodWarm.ts`).
  if (run.gpuSelection?.world?.warming) mask |= BIT.hlodWarming
  // A mesh made at run time has its distance field built a chunk an image the page submits once the
  // first image is shown (`VoxelPace.turn`): a view held before the build ends would stall it, and
  // hold an image whose traces never meet the mesh. Before it, a build waits for no image
  // (`VoxelPace.loading`): a view drawn for it would only take the device from it.
  const runtime = rt.runtimeFields
  if (runtime?.fields.building && !runtime.pace.loading()) mask |= BIT.fieldsBuilding
  // The copies of a mesh whose field took a mip are composited again a few cells an image, the main view's (`refinedCells.ts`).
  if (rt.distanceFields?.scene.refining && rt.views.active === rt.views.main)
    mask |= BIT.fieldsBuilding
  return mask | exposureMask(rt)
}
/** The automatic exposure still adapting toward what the image asks (`exposureAdapting`) or its
 *  settings not yet shown (`exposureChanged`), or the finishing's settings or composition not yet
 *  shown (`finishMoving`). While the world's clock stands (a reference's hold), which never moves
 *  the adaptation on, only the exposure's or the finishing's settings not yet shown: a reason of
 *  its own, `finishing`. A paused world's adaptation stands with its time (`worldTimeMoved`): only its settings not yet shown are asked
 *  then. The settings' test, which lists the curves anew, is left while the adaptation draws. */
function exposureMask(rt: WebgpuPagesRuntime) {
  if (rt.run.gate.hold.asks === ALL_ASKS) {
    const moved = worldTimeMoved(rt)
    if ((moved && exposureAdapting(rt)) || finishMoving(rt)) return BIT.exposure
    if (exposureChanged(rt)) return moved ? BIT.exposure : BIT.finishing
  } else if (exposureChanged(rt) || finishMoving(rt)) return BIT.finishing
  return 0
}
/** The temporal histories still advancing: bounce probes, deformation, the fog's volume, the view probes', the screen indirect light's and the occlusion's. */
function historyMask(rt: WebgpuPagesRuntime, frame: number | undefined) {
  const { vis, bounce } = rt
  let mask = 0
  // Closed probe series hold; a pending unrefused series still needs a frame. Switched off, or in a view that does not work them, nothing is waited for.
  const probes = litProbes(rt)
  const view = viewKey(rt.gpu)
  if (
    probes
      ? probes.workingFor(view)
      : bounce.wanted && !bounce.probes && bounce.pending && !bounce.reason
  )
    mask |= BIT.bounceProbes
  // The translucent light volume's own cache closes its series the same way, unless it rests in this view: no image of it works them. The
  // diffuse grid's too.
  if (
    probes &&
    bounce.translucency?.probes?.workingFor(view) &&
    !rt.gpu.translucentBounce?.rest?.images
  )
    mask |= BIT.bounceProbes
  if (probes && bounce.diffuseGrid?.probes?.workingFor(view)) mask |= BIT.bounceProbes
  // Deformation advances its own temporal history; its answers serve `frame`'s update alone.
  if (vis.deformation?.frame.pending(frame)) mask |= BIT.deforming
  // The fog's volume blends its history in over images: a still view draws till it is whole.
  if (rt.gpu.fogVolume?.gpu?.settling) mask |= BIT.fogVolume
  // The translucent light volume's temporal filter blends its history in the same way.
  if (translucentLightVolumeSettling(rt.gpu)) mask |= BIT.translucentLightVolume
  // The translucency global illumination volume's temporal filter blends its history in the same way.
  if (translucentBounceSettling(rt.gpu)) mask |= BIT.translucentBounce
  // The histories of the pass slots' passes converge over the images they are drawn on — the horizon occlusion's, and the view
  // probes', built over the frames they hold at most (`slotsSettling`).
  mask |= slotsSettling(rt, BIT)
  // The screen indirect light accumulates its history over the images it is traced on (`screenTracesSettling`).
  if (screenTracesSettling(rt, 'indirect')) mask |= BIT.screenIndirect
  // The traced sky light's denoised history converges over the images it is traced on (`skyLightTracedSettling`).
  if (skyCode()?.skyLightTracedSettling(rt) === true) mask |= BIT.occlusion
  return mask
}
/**
 * Pending work that can change the frame. Read by hold and the barrier without allocation, but for
 * the exposure's change test, whose curves are listed anew (`exposureCurvesOf`); the
 * hold names the `frame` it is about to draw, whose update then reuses what was read. The
 * reflections' bit says that the view holds no lit image of itself yet (`reflectionsPending`), or
 * that their history, the scene's trace's or the screen's, has not yet forgotten the view's last
 * change (`reflectionsSettling`, `screenTracesSettling`); a view that keeps no lit image waits for
 * none (`keepsLitImage`).
 */
export function unsettledMask(rt: WebgpuPagesRuntime, frame?: number) {
  const other = runMask(rt) | loadMask(rt) | historyMask(rt, frame)
  if (drawsNoLight(rt.views.active.overrides)) return other & ~LIT_WORK
  return keepsLitImage(rt) &&
    (reflectionsPending(rt.gpu.reflection) ||
      reflectionsSettling(rt) ||
      screenTracesSettling(rt, 'reflections'))
    ? other | BIT.reflections
    : other
}
/**
 * Whether the active view still loads: one of its loading bits set (`LOADING`), a page the pool holds that its
 * cut has not read (`clustersMissing`: not a surface written, which a scene may do at every image), a world's cell
 * wished and not visible yet — its content not loaded, its placements' roots not resident
 * (`WorldCells.shown`) —, or
 * content the world still has on its way to the session (`EngineContext.arriving`): a scene made
 * while the session opened — a terrain whose material's program compiles seconds — joins the
 * session after its opening, outside the image until its classes compiled (`classGate.ts`), and its
 * first image would show the sky's ground where it stands —, or what joined in that view and waits for the cut
 * that takes it (`shownRootWaits`): a dense world's first image showed its sky alone (#1606).
 * What the session's first image waits for (`firstImage.ts`): the streaming of the cells
 * completed and what the scene held joined; then, a bounded time, a part the loaded
 * view would lack (`firstImageWaits.ts`). The fields of the meshes made at run time, textures, shadows, the finer pages and the
 * temporal histories refine an image already shown, and wait for nothing here: a world of blocks showed nothing for 7 s while its
 * fields built (`../../lighting/distanceField/runtime/sessionFields.ts`).
 */
export function viewLoading(rt: WebgpuPagesRuntime) {
  const world = rt.run.gpuSelection?.world,
    holds = bandOne(rt)
  return (
    ((runMask(rt) | loadMask(rt)) & LOADING) !== 0 ||
    rt.services.clustersMissing() ||
    (!!world && !world.shown) ||
    rt.context.arriving?.(holds) === true ||
    shownRootWaits(rt.growth, holds)
  )
}

/** The view's eye, its axis, its cone's half angle and its pixels per radian as `bandOne` last
 *  read them. */
const band = {
  eye: new Float64Array(3),
  axis: new Float64Array(3),
  cone: VIEW_CONE_HALF_ANGLE,
  pixelsPerRadian: 0,
}
/** Whether the box `box` holds the first image (`veilHoldsBox`): in the view's cone or under the
 *  eye, bare — what the world holds beside its partitions has no loading radius, all of it loads —,
 *  or nearer than its stand-in, of error `standIn` metres, strays by a pixel. */
const inBandOne = (box: ArrayLike<number>, standIn?: number) => veilHoldsBox(band, box, standIn)

/**
 * The test of the boxes that hold the first image (`veilHoldsBox`), for the camera of the last
 * image (`gate.cam`):
 * its eye, the way it looks — its world matrix's −Z —, its cone at least `VIEW_CONE_HALF_ANGLE`
 * and at least its field's half diagonal, so the image is always inside, and its pixels per
 * radian, the viewport's height over twice its half field's tangent; none before a camera is
 * known, or under an orthographic projection, when everything holds.
 */
export function bandOne(rt: WebgpuPagesRuntime) {
  const cam = rt.run.gate.cam
  // An orthographic view sees a slab, no cone: everything holds.
  if (!cam?.world || cam.perspective !== 1) return undefined
  const w = cam.world
  band.eye.set(cam.eye)
  band.axis[0] = -w[8]
  band.axis[1] = -w[9]
  band.axis[2] = -w[10]
  const half = Math.tan((cam.fov || 0) * (DEG2RAD / 2))
  band.cone = Math.max(VIEW_CONE_HALF_ANGLE, Math.atan(half * length2(1, cam.aspect || 1)))
  // A field of none sees no pixel apart: every stand-in strays, the bare test alone holds.
  band.pixelsPerRadian = half > 0 ? rt.setup.viewport[1] / (2 * half) : Infinity
  return inBandOne
}
/** Whether the box `box` stands ahead in the view `bandOne` last read — in its cone, however far:
 *  what that view can show. */
export const bandAhead = (box: ArrayLike<number>) =>
  viewStep(band.eye, band.axis, box, 0, Infinity, band.cone) === 0
/** Names of the bits that are set: what the barrier publishes when the pose does not settle. */
export const unsettledReasons = (mask: number) => bitNames(UNSETTLED_REASONS, [mask])

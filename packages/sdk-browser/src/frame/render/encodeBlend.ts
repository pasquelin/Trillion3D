import { laidOverWater } from '../../post/taa/frameState.ts'
import { beginTranslucencyScale } from '../../blend/reducedView.ts'
import { cpuNow, msSince } from '../../diagnostic/time/stopwatch.ts'
import { countBlendDraws, drawBlendPass, encodeHoldout } from '../../blend/draw.ts'
import { writeBlendView } from '../../blend/uniforms.ts'
import { cutSkyItems } from '../../blend/expand/expansionViews.ts'
import { viewSky } from './skyRoots.ts'
import { viewKey } from '../backend/state/viewKey.ts'
import type { BlendGpuItem } from '../../blend/state.ts'
import { drawnBlendItems } from '../../blend/drawnItems.ts'
import type { EngineCamera } from '../../camera/engineCamera.ts'
import { encodeBlendExpansion } from '../../blend/expand/expansionFrame.ts'
import { orderBlendPasses } from '../../blend/order/order.ts'
import { encodeTransparentInstances } from '../../blend/transparent/draw.ts'
import { encodeDistortion } from '../../blend/distortion.ts'
import { onlyWaterUnseen, waterViewOf } from '../../modules/water/engine.ts'
import { encodePoint } from '../slots/run.ts'
import { encodeAfterWater, encodeCloudDebugView } from './encodeClouds.ts'
import { drawParticles, encodeParticles } from '../../modules/particles/gpu/engine.ts'
import { beginImage, forget } from '../../blend/translucency.ts'
import { layerDraws } from '../../blend/translucencyPhase.ts'
import { reflectionsCode } from '../../modules/reflections/engine.ts'
import { directLightResources, heldDirectLightResources } from '../prepare/contractLight.ts'
import { holdoutOn } from '../prepare/alphaHoldout.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import type { ContractKey } from '../../lighting/deferred/contractCuts.ts'
import { transparentCounts } from '../backend/state/transparentCounts.ts'
import { bindBlendGroups, composeOnto } from './composeLayers.ts'

const NO_SKY: ReadonlySet<BlendGpuItem> = new Set()

/** World-space eye of the image, the view uniform's: with no camera the lists keep their order. */
const blendEye = (rt: WebgpuPagesRuntime) => (rt.run.lastCamera ? rt.run.gate.cam.eye : undefined)

/** Whether the transparent pass draws an item and holds what it draws it with. */
export const passReady = ({ gpu, vis, blendState }: WebgpuPagesRuntime) =>
  !!(
    drawnBlendItems(blendState) > 0 &&
    // The target the pass draws into (`drawBlendPass`).
    gpu.hdrView &&
    gpu.depthView &&
    vis.blendBindGroupLayout &&
    vis.blendPipelines &&
    vis.textures &&
    vis.mapsSampler &&
    vis.concatPos &&
    vis.concatUv &&
    vis.concatNrm &&
    gpu.zeroUv &&
    blendState.itemBuffer &&
    blendState.viewBuffer &&
    blendState.argsBuffer &&
    blendState.expandedBuffer
  )

/**
 * The transparents of an image, selected, ordered and expanded ahead of anything that draws them:
 * `false` without the pass's resources, or with no item it draws (`drawnBlendItems`) — every item
 * of the session retired by a class move: nothing of the pass is encoded, as in a session that
 * never held a blend —, or where all it draws is a water out of view (`onlyWaterUnseen`), which covers
 * no pixel: the image is encoded as one without transparents, but for the shadow the water casts, which prepares its own (`transparentsReady`). The compaction reads the mask this very frame's cluster cut
 * wrote, a few commands earlier in the same buffer, and writes the instance list the runs draw from; the sky surfaces it expands are
 * those the view of `cam` draws (`viewSky`). `skyOnly`: a face of the sky meshes
 * prepares the sky view alone: no occlusion test of the main view strips its clusters, the sky view is the one expanded, the
 * main image's views and verdict counts are left as they are, and the frustum verdict runs on the planes of the face's own camera (`orderBlendPasses`).
 */
export function prepareBlend(
  rt: WebgpuPagesRuntime,
  encoder: GPUCommandEncoder,
  cam: EngineCamera,
  skyOnly = false,
): boolean {
  const { run, timing, blendState } = rt
  if (!passReady(rt)) return false
  if (!skyOnly && onlyWaterUnseen(rt)) {
    run.blendFrustumRejected = drawnBlendItems(blendState)
    return false
  }
  const cpuStart = cpuNow()
  // A face of the sky meshes strips nothing the main view's occlusion test hid (`encodeTransparentInstances`).
  encodeTransparentInstances(rt, encoder, !skyOnly)
  const main = rt.views.active === rt.views.main
  // With no sky surface it clears the cut words a scene that had some left.
  cutSkyItems(
    blendState,
    blendState.skyItems.length ? viewSky(rt, cam.viewSet, main).items : NO_SKY,
  )
  // The few own entries' order on the CPU, the frame's head for the GPU — the eye, the frustum
  // planes —; the GPU judges every item and sorts them far to near (a blend writes no depth).
  orderBlendPasses(blendState, blendEye(rt))
  // The GPU judges, orders and expands the plan: instances, one indirect argument per slot.
  encodeBlendExpansion(rt, encoder, skyOnly)
  // The image's reject count is its view's own, the GPU's, read back a few images late (`verdictRead.ts`).
  if (!skyOnly)
    run.blendFrustumRejected = blendState.expand?.peekVerdict(viewKey(rt.gpu))?.latest.rejected ?? 0
  if (!skyOnly) blendState.preparedFrame = run.frame
  const elapsed = msSince(cpuStart)
  timing.transparentPrepareMs += elapsed
  return true
}

/**
 * What the transparents of an image draw with, once `prepareBlend` prepared them, before any pass of
 * theirs but those the page marking reads (`encodeMarkedLayers`) — the front pass the reflection trace
 * reads (`encodeFrontPass`) and the blend pass —: the blend view, the material records the item
 * records name, and the groups, a real resource voiding a placeholder's group. Returns the frame's
 * lights' key, which picks the blend programs (`createForwardVariants`). `held`: the lights are those
 * the lit pass just resolved (`heldDirectLightResources`), none made since: they are not resolved again.
 */
export function bindBlend(rt: WebgpuPagesRuntime, device: GPUDevice, held = false) {
  const { timing } = rt
  const cpuStart = cpuNow()
  writeBlendView(rt, device)
  const contract = held ? heldDirectLightResources() : directLightResources(rt)
  bindBlendGroups(rt, device, contract)
  const elapsed = msSince(cpuStart)
  timing.transparentPrepareMs += elapsed
  return contract
}

/**
 * What the sky surfaces draw with, bound ahead of the atmosphere, the fog and the clouds of the image: the groups over the lights of
 * `contract`, and nothing the image makes later. A sky surface is unlit and takes no fog of its own, so the cloud image, the clouds' shade
 * and the volumes' camera map are their stand-ins (`blendLightResources`'s `sky`), none held for the image: `bindBlend` binds the real
 * ones before the transparents. The blend view is not written here: the one write of the image (`bindBlend`, or the caller's)
 * is the one the commands read. `held`: the lights are those the lit pass just resolved (`bindBlend`). Returns the frame's lights' key.
 */
export function bindSkySurfaces(rt: WebgpuPagesRuntime, device: GPUDevice, held = false) {
  const cpuStart = cpuNow()
  const contract = held ? heldDirectLightResources() : directLightResources(rt)
  bindBlendGroups(rt, device, contract, true)
  rt.timing.transparentPrepareMs += msSince(cpuStart)
  return contract
}

/** The alpha holdout, once every layer is drawn: all of them, whichever pass they are composed in. The
 *  pools' layers join the accumulation only where the alpha holdout is not in effect (`holdoutOn`), a
 *  premultiplied pool then letting `1 − coverage` through as a premultiplied layer does; in effect, a
 *  premultiplied or additive pool touches nothing of it, as such a layer does not. */
function encodeAlphaHoldout(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  contract: Partial<ContractKey>,
  tone?: ArrayLike<number>,
) {
  const particles =
    tone && !holdoutOn(rt)
      ? (held: GPUTextureView) => drawParticles(rt, encoder, tone, undefined, held)
      : undefined
  countBlendDraws(rt, encodeHoldout(rt, device, encoder, contract, particles))
}

/** The trace of an image's transparent encoding. */
function traceTransparentEncoding(rt: WebgpuPagesRuntime) {
  const { run, timing, blendState, diag } = rt
  if (diag.traceEnabled)
    diag.traceDiagnostic(
      'transparent-encoding',
      'Transparent surfaces selected and encoded',
      () => ({
        frame: run.frame,
        submission: run.imageRevision,
        ...transparentCounts(rt),
        transmissiveMeshes: blendState.transmissive,
        encodeMs: timing.transparentPrepareMs + timing.transparentDrawMs,
      }),
    )
}

/** The layers of an image, drawn at the place `encodeBlend` gives them: `before` the water (the camera under it; the layers go into the
 *  image at once) or after it, where `water` is the surface the water shaded, none where it drew none. After the water, what the image
 *  held back for it is laid first. */
function drawLayers(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  contract: Partial<ContractKey> | undefined,
  tone: ArrayLike<number> | undefined,
  draws: ReturnType<typeof layerDraws>,
  before: boolean,
  water: GPUTextureView | undefined,
) {
  const { vis, gpu, blendState } = rt
  const main = gpu.translucency
  // The layers drawn smaller than the image: their size, once the water has written its depth: the scene's depth at it is taken at the first pass that draws (`layersReady`).
  beginTranslucencyScale(rt, device)
  // The sky, the fog, the haze and the clouds the image held back, over the water now shaded, before any layer is drawn over them.
  if (!before) encodeAfterWater(rt, water)
  // The passes of the `beforeLayers` point: the hair strands, over the sky and the fog laid, before
  // any layer is drawn when their setting puts them there.
  encodePoint(rt, 'beforeLayers', device, encoder, rt.run.gate.cam)
  if (contract)
    countBlendDraws(rt, encodeDistortion(rt, device, encoder, vis.blendPipelines?.transmission))
  // The see-through surfaces drawn by rays in the lit image, where the image can trace them — by the traced reflections' code, none while it is
  // absent or its module off —: the raster draws of the transparents are left out then (particles are still drawn).
  const traced = !!reflectionsCode(rt)?.encodeTracedTranslucency(rt, device, encoder)
  if (traced && !before) laidOverWater(rt)
  for (const { at, active, only } of draws) {
    if (!active) continue
    // The late layers draw into their own targets, which the draws read as the translucency target; under the water there are none.
    if (at === 2 && !before) gpu.translucency = main!.late
    // The draw whose translucency the temporal pass reads (the middle one, after the water) draws the
    // layers' motion it follows.
    if (contract && !traced)
      drawBlendPass(rt, device, encoder, contract, blendState.drawViews[at], at === 1 && !before)
    if (tone) drawParticles(rt, encoder, tone, only || undefined)
    gpu.translucency = main
    if (at === 0 || before) {
      composeOnto(rt, device, encoder, gpu.hdrView!)
      if (!before) laidOverWater(rt)
      // What the temporal pass reads of the translucency is that of the later pass.
      if (main) forget(main)
    }
  }
}

/** Draws the translucent layers of an image — the transparents bound by `bindBlend`, lit with the
 *  lights' key `contract` it returned (none where they were not prepared), then the particles `tone`
 *  shows (none: not drawn) — after the distortion of the opaque scene, so refraction bends only
 *  what lies behind. They go into the translucency target, which the image composes once the depth
 *  of field has read it (`encodeDistortion`, `drawBlendPass`, `drawParticles`, `composeLayers`) —
 *  but for the layers of the pass before it, which the depth of field blurs, and the thin water,
 *  shaded over the scene before any of them (its pass slot's row, `inTransparents`): with the depth of field
 *  drawn and layers in both passes (`splitsTranslucency`), the same draws run once for them,
 *  composed onto the lit image at once, then for the others —, and the layers of the pass after the
 *  motion blur, which go into the second set of targets (`TranslucencyTargets.late`). Where
 *  the layers make more than one draw, each draws the layers of its passes alone (`layerDraws`, `expansionViews.ts`). */
export function encodeBlend(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  contract: Partial<ContractKey> | undefined,
  tone?: ArrayLike<number>,
) {
  const { timing, gpu } = rt
  // The translucency targets hold nothing of this image until a pass draws (`drawBlendPass`).
  const main = gpu.translucency
  if (main) beginImage(main)
  // Every image reaches this stage: the particles step here.
  encodeParticles(rt, encoder)
  const prepared = cpuNow()
  // The draws of the layers (`layerDraws`): each expands and draws the items of its own passes alone.
  const draws = layerDraws(rt)
  // The camera under the water has the layers drawn before the water, composed at once into the
  // image the water is shaded over; the others have the water first, then the layers.
  const before = waterViewOf(rt).stage === 'before'
  if (before) drawLayers(rt, device, encoder, contract, tone, draws, true, undefined)
  // The thin water (its pass slot's row), over the scene without it, before the layers that
  // refract or blend it: the surface it shaded, none where it drew none — its code absent included.
  // Out of view it draws nothing, and keeps ready what the image it enters in reads (`openWaterFrame`).
  const water =
    contract || onlyWaterUnseen(rt)
      ? encodePoint(rt, 'inTransparents', device, encoder, rt.run.gate.cam).water
      : undefined
  if (!before) drawLayers(rt, device, encoder, contract, tone, draws, false, water)
  // The passes of the `afterLayers` point: the hair strands, over the layers composed in the lit
  // image, before the translucency composed after the depth of field.
  encodePoint(rt, 'afterLayers', device, encoder, rt.run.gate.cam)
  // The debug view of the cloud tracing replaces the clouds, over the translucent layers drawn.
  encodeCloudDebugView(rt)
  if (!contract) return
  encodeAlphaHoldout(rt, device, encoder, contract, tone)
  timing.transparentDrawMs += cpuNow() - prepared
  traceTransparentEncoding(rt)
}

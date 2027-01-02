import { layersDepth, layersReady, layersSize } from '../../../blend/reducedView.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { anyMoving } from './poolStates.ts'
import { viewProj } from '../../../frame/backend/helpers.ts'
import { routedFilter } from '../../../blend/display/displayFilter.ts'
import { particleCode } from '../particleFamily.ts'
import { opensDisplayFilter } from '../../../frame/render/encodeDisplayFilter.ts'
import { keepsBeautyChain } from '../../../visibility/shader/shadeMode.ts'
import { viewClipPlane } from '../../../frame/render/viewClip.ts'
import { openTranslucency } from '../../../blend/drawColour.ts'
import { anyDrawn } from '../drawOrder.ts'
import { holdoutOn, holdoutPassOn } from '../../../frame/prepare/alphaHoldout.ts'
import type { SeenView } from './webgpuParticles.ts'
import { frameRecord } from '../../../frame/frameRecord.ts'
import { firstImageShown, NO_GATE } from '../../../lighting/deferred/compileLedger.ts'
import { poolPasses } from '../../../blend/translucencyPasses.ts'
import { showPoolPasses, shownPoolPasses } from '../../../blend/shownPools.ts'
import { prepareGrantedTranslucency } from '../../../frame/prepare/translucencyPrograms.ts'
import { CAUSE } from '../../../diagnostic/why/names.ts'

/** True while one of the world's pools moves: the image changes, and is not held. */
export const particlesMoved = (rt: WebgpuPagesRuntime) => anyMoving(rt.context.particles)

/** What the step culls the pools against and collides them with (`SeenView`), rewritten at each
 *  image, the runtime's gate given before each use (`encodeParticles`): none named at rest, an
 *  inert gate until then. */
const seen: SeenView = frameRecord({
  viewProj,
  eye: [0, 0, 0],
  time: 0,
  gate: NO_GATE,
})

/** The world's pools on this image, stepped in the image's command buffer ahead of its
 *  transparent stage, which draws them into the translucency target (#755, `drawParticles`), once
 *  a frame whatever the views drawn; culled against the main view, its eye and the world's clock
 *  (`../../../materials/graph/clocks.ts`, which a pause holds). */
export function encodeParticles(rt: WebgpuPagesRuntime, encoder: GPUCommandEncoder) {
  const pools = rt.context.particles
  // Once made, the step runs with no pool left too: it gives a released pool's buffers back.
  if (!pools || (!pools.length && !rt.gpu.particles)) return
  // One step a frame, the main view's: a view drawn beside it draws the pools as they stand. The
  // step was made at the frame's entry (`askParticles`).
  if (rt.views.active !== rt.views.main || !rt.gpu.particles) return
  const camera = rt.run.gate.cam
  seen.eye = camera.eye
  seen.world = camera.world
  seen.time = rt.run.graphClocks.time
  seen.depth = rt.gpu.depthView
  seen.drawn = rt.gpu.targetSize
  seen.gate = rt.run.gate
  rt.run.gpuComputeDispatches += rt.gpu.particles.run(pools, encoder, seen)
}

/** The renderer's particles given back whole — their pools' states, the arenas, the pipelines, the
 *  sort's kit and the counts' readbacks —, made again by the next frame with a pool: the session's
 *  close (`../../../frame/io/metrics.ts`) and the particles module's stop
 *  (`Engine.releaseParticles`), the only places they go: while the module runs, the last pool let
 *  go keeps them for the next. Their buffers are retired, never destroyed under an image still
 *  open. Whether there were any: none drew a particle where none was made. */
export function releaseParticles(gpu: Pick<WebgpuPagesRuntime['gpu'], 'particles'>) {
  const made = gpu.particles
  if (!made) return false
  made.dispose()
  gpu.particles = undefined
  return true
}

/** At a frame's entry (`../../../frame/loop/framePipelines.ts`): the world's pools' step, made by the
 *  main view's first frame with a pool, its code arrived, its pipelines compiling from then; the
 *  programs of the keys its sorted pools sort by, which the step runs whatever the view shows
 *  (`PoolSorts.ask`); and the program of the pictures' levels, those routed through the display layers once the image can
 *  route a pool and the alpha holdout's, known ahead: the session's first image waits for them,
 *  after it they are started, no frame held, the image that draws with them swapping them in
 *  (`webgpuParticleDraw.ts`, `pictures.ts`). */
export function askParticles(rt: WebgpuPagesRuntime, device: GPUDevice) {
  if (rt.views.active !== rt.views.main) return
  askPrograms(rt, device)
  showLanded(rt, device)
}

/** The passes whose pools this image and its targets count (`shownPoolPasses`): each one before the
 *  session's first image, which waits for its pools' programs; after it those with a pool whose
 *  look landed, the programs of the targets that hold them landed too. One shown stays while it has
 *  a pool: a pool culled gives its state back, never its targets. */
function showLanded(rt: WebgpuPagesRuntime, device: GPUDevice) {
  const pools = rt.context.particles,
    made = rt.gpu.particles
  if (!firstImageShown(device)) return showPoolPasses(rt, poolPasses(pools))
  const kept = shownPoolPasses(rt)
  if (!pools?.length || !made) return showPoolPasses(rt, kept)
  const waited = poolPasses(pools) & ~kept
  let granting = grants.get(made)
  if (waited && (waited & (granting?.passes ?? 0)) !== waited) {
    const next = { passes: waited, settled: false }
    grants.set(made, (granting = next))
    const settle = () => {
      next.settled = true
      rt.run.gate.resourcesChanged(CAUSE.programLanded)
    }
    prepareGrantedTranslucency(rt, waited)?.then(settle, settle)
  }
  const come = waited && granting?.settled ? made.landed(pools, opensDisplayFilter(rt)) : 0
  showPoolPasses(rt, kept | (come & waited))
}
/** The passes whose targets' programs a session's pools asked, and whether they settled. */
const grants = new WeakMap<object, { passes: number; settled: boolean }>()

/** The programs the pools' step and draw want at a frame's entry (`askParticles`). */
function askPrograms(rt: WebgpuPagesRuntime, device: GPUDevice) {
  if (!rt.context.particles?.length) return
  if (!rt.gpu.particles) {
    // The step's code, which the frame waited for (`../../../session/host/families.ts`).
    const fail = (error: unknown) => rt.diag.diagnosticFailure('particles-unavailable', error)
    const code = particleCode()
    if (!code) return
    // Cut at a view's plane in every world: a planar mirror's view writes its plane (`planeClippingFor`).
    rt.gpu.particles = code.createWebgpuParticles(device, fail, rt.setup.planeClipping)
  }
  const pools = rt.context.particles
  rt.gpu.particles.askSorts(pools, rt.run.gate)
  if (!drawsParticles(rt)) return
  rt.gpu.particles.askPictures(pools)
  if (opensDisplayFilter(rt)) rt.gpu.particles.askRouted(pools)
  // The pools lay the holdout where only the layers' own blending asks it (`encodeAlphaHoldout`).
  if (holdoutPassOn(rt) && !holdoutOn(rt)) rt.gpu.particles.askHoldout(pools)
}

/** Whether this image draws the world's pools: it has some, and shows beauty, its chain whole
 *  (`keepsBeautyChain`). */
const drawsParticles = (rt: Pick<WebgpuPagesRuntime, 'context' | 'run'>) =>
  !!rt.context.particles && keepsBeautyChain(rt.run.diagnostic)

/** The stepped pools into the translucency target, in beauty, with the blends of the layers
 *  (`BLENDS`); `tone`, the scale, curve and pre-exposure (`directTiles`), shows a routed disc. With
 *  `passes`, the pools of that set of passes of the image alone (`ParticlePool.translucencyPass`, the
 *  bits of `translucencyPassBit`), every pool without. The target is opened (`openTranslucency`) once a pool draws: none, no pass.
 *  With `holdout`, the alpha holdout's target (`../../../blend/holdout.ts`), the premultiplied pools lay what they let through
 *  there instead. */
export function drawParticles(
  rt: WebgpuPagesRuntime,
  encoder: GPUCommandEncoder,
  tone: ArrayLike<number>,
  passes?: number,
  holdout?: GPUTextureView,
) {
  const { depthView, particles } = rt.gpu,
    { run, context } = rt
  const pools = context.particles
  if (!pools || !particles || !depthView || !run.lastCamera) return
  if (!drawsParticles(rt)) return
  const eye = run.gate.cam.eye
  if (!anyDrawn(pools, passes)) return
  // The smaller layers wait for their depth, made here (`layersReady`).
  if (!holdout && !layersReady(rt.gpu, rt.gpu.device!, run.gate, encoder)) return
  // Into the alpha holdout's target the pools draw into no translucency target of their own.
  const target = holdout ?? openTranslucency(rt, encoder)
  if (!target) return
  run.gpuDrawCalls += particles.draw(pools, {
    encoder,
    target,
    depth: holdout ? depthView : layersDepth(rt.gpu),
    passes,
    size: holdout ? rt.gpu.targetSize : layersSize(rt.gpu),
    viewProj,
    world: run.gate.cam.world,
    eye,
    filter: routedFilter(rt.gpu.displayFilter),
    tone,
    bake: rt.gpu.deferred?.toneLut.words,
    unlit: rt.lights.store.unlit,
    clipPlane: viewClipPlane(rt, run.gate.cam),
    holdout,
    gate: run.gate,
  })
}

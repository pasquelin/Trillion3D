import { renderWebgpuPages } from '../../frame/render/render.ts'
import {
  SHADOWS_PENDING,
  TEXTURES_PENDING,
  unsettledMask,
  unsettledReasons,
} from '../../frame/loop/unsettled.ts'
import { taaPhaseCount } from '../../post/taa/frame.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { followTexturePressure } from '../../frame/io/memory.ts'
import { shadowsAwaited } from '../../frame/backend/state/lights.ts'
import { pipelinesSettled } from '../../lighting/deferred/compileLedger.ts'
import { rayTracingLanding } from '../../lighting/rays/sceneTrace/runtimeRays.ts'
import { convergeBound, texturesConverged, drainsAgain } from './convergeRules.ts'
/** Images a barrier grants at most to the shadow pages' round trips: a report read, casters
 *  loaded, pages drawn again. A still camera takes a few; a moving camera voids pages
 *  every image and never converges: the bound is there for it. */
const SHADOW_DRAIN_LIMIT = 64
/** Texture → shadow round-trips at most: each turn that redraws a sun page can move what the shadow
 *  asks of textures. */
const POSE_ROUNDS = 4

/** One image of the pose's settle, `textureConverging` for it alone — a capture drawn aside
 *  between two of them never reads it —; whether it was drawn: none while a capture draws aside,
 *  whose turn would draw nothing (`render.ts`): the settle stops, and the flush settles again once
 *  the capture is over (`flushWebgpuPages`). */
function settleImage(rt: WebgpuPagesRuntime) {
  const { run, capture } = rt
  if (capture.capturing) return false
  run.textureConverging = true
  try {
    renderWebgpuPages(rt, run.lastCamera!)
  } finally {
    run.textureConverging = false
  }
  return true
}

/**
 * Converges the textures of a pose: the image is rendered with all its pixels on feedback, every
 * other row naming the first of its picks whose tile is missing (`everyPick`), the others the tile
 * they read, stamped so that the pool keeps it (`feedbackMissing`); what they ask is served with
 * no budget, and we start over until no requested tile is missing. At a capture's barrier
 * (`pictured`) each image draws the next jitter phase, as any temporal image does, and a whole
 * round of the cycle's phases must ask nothing: every phase then finds every tile it reads
 * resident. A tile whose
 * level is still being read is waited for; a refused tile is not — the pool is full for this view,
 * nothing will come, the coarse level holds (`textureTilesRefused`). The pool never yields what the
 * previous image was looking at, so a turn cannot undo the previous turn: the barrier converges or
 * refuses, it does not spin on itself.
 *
 * Nothing is released here: a tile stays resident until the pool, full, yields the least looked-at
 * — the GPU queue's rule (`../../gpu/sort/slotOrder.ts`). A barrier that released what the last
 * image had not named would let a
 * request that wavers from one image to the next — three tiles of a pane, named one image in seven
 * — entered and left on every capture, changed the resource revision and kept the image from
 * settling. An extra tile changes no read: the camera reads the level it asked for, and it is
 * resident. Returns the number of tiles served.
 */
async function convergeTextures(rt: WebgpuPagesRuntime, gpuDevice: GPUDevice, pictured: boolean) {
  const { vis, run } = rt
  const textures = vis.textures!
  // Nothing streamed — no texture, or all in their queue —: no feedback can name anything, and the
  // image need not be redone.
  if (textures.feedback.entries === 0) return 0
  let total = 0,
    quiet = 0
  const phasesOf = () => (pictured ? taaPhaseCount(rt) : 1)
  for (let image = 0; image < convergeBound(phasesOf()); image++) {
    if (!settleImage(rt)) break
    await gpuDevice.queue.onSubmittedWorkDone()
    await textures.settled()
    const { served, pending } = textures.pump(run.frame, true)
    total += served
    // A lane that found no place for a tile grows its pool, and the barrier asks again once it
    // has: the pose never settles on a pool still at its floor.
    const held = rt.setup.texturePools?.pool
    await followTexturePressure(rt)
    const grown = rt.setup.texturePools?.pool !== held
    // A served tile is shown only by the next image: we stop only after a round that asked
    // nothing more, or on a wait that nothing will fill. Nothing is deferred under a lifted
    // budget: what is pending waits for its bytes.
    quiet = served || grown ? 0 : quiet + 1
    if (texturesConverged(quiet, phasesOf(), pending, textures.reading)) break
    if (pending) await textures.settled()
  }
  return total
}

/**
 * The scene's triangles an image of the pose asked for (`askRayTracing`) are waited for, outside the barrier's own images, which the wait
 * for a large file must not hold under their rules, and the pose drawn with them: an image that asks their programs, those compiled, an
 * image that casts its rays through them. Whether it was.
 */
async function landRayTracing(rt: WebgpuPagesRuntime, gpuDevice: GPUDevice) {
  const landing = rayTracingLanding(rt)
  if (!landing) return false
  await landing
  const { run, capture } = rt
  const live = () => !!rt.context.rayTracing && !!run.lastCamera && !run.lost && !capture.capturing
  if (!live()) return false
  renderWebgpuPages(rt, run.lastCamera!)
  await pipelinesSettled(gpuDevice)
  if (!live()) return false
  renderWebgpuPages(rt, run.lastCamera!)
  await gpuDevice.queue.onSubmittedWorkDone()
  return true
}

/**
 * Drains shadow maps: images are rendered until the virtual shadow maps settle at a capture's
 * barrier (`pictured`), whatever staled their pages: a moving camera, a placement that moved, a
 * surface that changed; until they arrive at a wait for pages alone, which a caster moving on
 * every image would otherwise hold to the bound (`shadowsAwaited`). Each image's loads are
 * awaited, and a page made resident after the last image draws one more, so its arrivals reach the
 * maps here and not in the first still frame after the barrier. Returns the number of frames
 * drained.
 */
async function drainShadows(rt: WebgpuPagesRuntime, gpuDevice: GPUDevice, pictured: boolean) {
  const { lights, services } = rt
  const revision = () => rt.gpu.cache?.residencyRevision
  let drains = 0,
    seen = revision()
  const again = () => drainsAgain(seen, revision(), () => shadowsAwaited(lights, pictured))
  for (; drains < SHADOW_DRAIN_LIMIT && again(); drains++) {
    if (!settleImage(rt)) break
    seen = revision()
    await gpuDevice.queue.onSubmittedWorkDone()
    await services.residency.pending
  }
  return drains
}

/**
 * A drained pose: textures converged AND shadows drained, alternating until calm, and the same
 * predicate as the held image (`unsettledMask`) to say whether it is acquired. Order alone is not
 * enough: what a foliage shadow asks of textures is read at the sun levels
 * (`../../visibility/shader/request.ts`), and a page redrawn by the drain moves that request. A turn
 * whose drain redrew nothing has converged its textures on the final pages: that is the stop.
 *
 * These images are ordinary images of the pose (`textureConverging`): every pixel speaks, the
 * temporal pass runs on them as on any other, none is held. What the barrier did, and what still keeps the pose
 * from settling, goes in one diagnostic, `pose-settle`.
 */
export async function settlePose(
  rt: WebgpuPagesRuntime,
  gpuDevice: GPUDevice | undefined,
  pictured: boolean,
) {
  const { run, vis, capture, diag } = rt
  if (!gpuDevice || !run.lastCamera || run.lost || capture.capturing) return
  let rounds = 0,
    served = 0,
    drains = 0,
    rayTracingWaited = false
  for (let again = true; again;) {
    // Cluster records the per-image time budget left owed are part of the pose: a barrier image,
    // with the budget lifted, writes them all, and the GPU cut the barrier then adopts sees every
    // page.
    if (rt.services.clustersOwed() && settleImage(rt)) await gpuDevice.queue.onSubmittedWorkDone()
    for (let round = 0; round < POSE_ROUNDS && !capture.capturing; round++, rounds++) {
      if (vis.textures) served += await convergeTextures(rt, gpuDevice, pictured)
      const drained = await drainShadows(rt, gpuDevice, pictured)
      drains += drained
      if (!drained) break
    }
    // At most once more: nothing asks the file twice.
    again = await landRayTracing(rt, gpuDevice)
    rayTracingWaited ||= again
  }
  const mask = unsettledMask(rt)
  if (served || drains || rayTracingWaited || mask & (TEXTURES_PENDING | SHADOWS_PENDING))
    diag.engineDiagnostic('pose-settle', 'What the barrier did to settle the image', {
      rounds,
      tilesServed: served,
      shadowFrames: drains,
      rayTracingWaited,
      reasons: unsettledReasons(mask),
    })
}

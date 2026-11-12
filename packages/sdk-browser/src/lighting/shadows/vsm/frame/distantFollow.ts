import type { WebgpuPagesRuntime } from '../../../../frame/backend/runtime.ts'
import { landedSoFar } from '../../../surfaceCache/surfacesChanged.ts'
import { clockMoves } from '../../../../materials/graph/clocks.ts'
import { presentClassKeys, type PresentClasses } from '../../../../gpu/core/presentClasses.ts'
import type { CastDiffAsk } from '../../casters/castDiff.ts'
import type { VsmCacheManager } from '../cacheManager.ts'

/** The numbers of the world a plan reads (`VsmWorldWatch.note`), rewritten by each: those every view
 *  reads alike, and the view's own — its view revision, then its camera. */
const shared = [0, 0, 0, 0, 0]
const own: number[] = []

/** The clocks (`timeReadOf`) the resident casters' shadows move with: the masks the tally
 *  `WebgpuVisState.casterClocks` holds now, one a cluster record the maps draw — opaque, masked,
 *  frosted blended, displaced or tessellated —, each the clocks its surface's raster outputs read
 *  (`rasterClocksOf`: cutout, depth offset, height, vertex offset; never its colour). A caster that
 *  leaves the pool, removed or evicted, leaves the tally with its record. */
function castersClocks(tally: PresentClasses) {
  let read = 0
  for (const clocks of presentClassKeys(tally)) read |= clocks
  return read
}

/**
 * What the distant lights' maps are drawn from, read for the plan about to be set up for the active
 * view, seen through `viewProjection` (`VsmWorldWatch`): every writer of what such a map draws.
 *  - The gate's revisions: the scene (a placement's pose, a caster come or gone, a material, a
 *    light) and the resources (a page or a tile landed or dropped, a cut adopted, a texture
 *    appended, a device gone), which every view shares; the view's (its camera, its settings),
 *    which is each view's own (`useViewHold`), read with the view's camera.
 *  - What has landed (`landedSoFar`): the geometry pages finer casters are drawn from, the texture
 *    tiles a cutout reads.
 *  - The pool's resolution bias, and the deformation's records (`DeformationFrame.revision`): a
 *    skinned or morphed caster's pose.
 *  - Beside them, `moved`: the casts' diff asked (`diff`: a placement's world or word written —
 *    a parent composed on the GPU, a caster hidden —, the roots grown), the world's change boxes (a
 *    cell switched to its HLOD), a cut not yet taken under the view's poses, a clock that moved
 *    which a raster output of a resident caster's graph reads (`castersClocks`: an offset, a cutout,
 *    a depth offset or a height that animates), what the animation banks' roots draw changed at
 *    this image (`createBankTracks().moved`: skinned crowds the GPU poses — a track playing or
 *    looping, a root switched to another, never one finished, paused or stopped).
 *  - The view's camera — the casters' level of detail — and its view revision, read against the
 *    view's own last plan: two views drawn in turn each read their own.
 * The light's own pose, shape and record are its entry's (`VsmLightCache.noteRecord`); the settings
 * of what a page holds, a set made anew — a device regained — redraw every map already.
 */
export function followDistantWorld(
  rt: WebgpuPagesRuntime,
  cache: VsmCacheManager,
  viewProjection: ArrayLike<number>,
  diff: CastDiffAsk | null,
) {
  const { run, vis, lights } = rt
  const { revisions } = run.gate
  shared[0] = revisions.scene
  shared[1] = revisions.resources
  shared[2] = landedSoFar(rt)
  shared[3] = cache.pressureBias
  shared[4] = vis.deformation?.frame.revision ?? 0
  own.length = viewProjection.length + 1
  own[0] = revisions.view
  for (let k = 0; k < viewProjection.length; k++) own[k + 1] = viewProjection[k]
  const moved =
    !!diff?.diff ||
    lights.changes.count() > 0 ||
    !run.cutPosesHeld ||
    clockMoves(rt, castersClocks(vis.casterClocks)) ||
    !!vis.deformation?.tracks.moved
  cache.world.note(cache.frameStamp + 1, shared, rt.views.active.id, own, moved)
}

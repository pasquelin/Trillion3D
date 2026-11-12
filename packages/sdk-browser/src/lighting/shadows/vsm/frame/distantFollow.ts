import type { WebgpuPagesRuntime } from '../../../../frame/backend/runtime.ts'
import { landedSoFar, surfacesChanged } from '../../../surfaceCache/surfacesChanged.ts'
import { clockMoves, WORLD_TIME } from '../../../../materials/graph/clocks.ts'
import type { CastDiffAsk } from '../../casters/castDiff.ts'
import type { VsmCacheManager } from '../cacheManager.ts'

/** The numbers of the world a plan reads (`VsmWorldWatch.note`), rewritten by each. */
const words = [0, 0, 0, 0, 0, 0]

/**
 * What the distant lights' maps are drawn from, read for the plan about to be set up for the active
 * view, seen through `viewProjection` (`VsmWorldWatch`): every writer of what such a map draws.
 *  - The gate's revisions: the view (its camera, its settings), the scene (a placement's pose, a
 *    caster come or gone, a material, a light) and the resources (a page or a tile landed or
 *    dropped, a cut adopted, a texture appended, a device gone).
 *  - What has landed (`landedSoFar`): the geometry pages finer casters are drawn from, the texture
 *    tiles a cutout reads.
 *  - The pool's resolution bias, and the deformation's records (`DeformationFrame.revision`): a
 *    skinned or morphed caster's pose.
 *  - Beside them, `moved`: the casts' diff asked (`diff`: a placement's world or word written —
 *    a parent composed on the GPU, a caster hidden —, the roots grown), the world's change boxes (a
 *    cell switched to its HLOD), a cut not yet taken under the view's poses, a graph whose clock
 *    moved (`surfacesChanged`: an offset or a cutout that animates), the animation banks' tracks
 *    under a world's clock that moved (`createBankTracks`: skinned crowds the GPU poses).
 *  - The view's camera, its own last plan's against it: the casters' level of detail.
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
  words[0] = revisions.view
  words[1] = revisions.scene
  words[2] = revisions.resources
  words[3] = landedSoFar(rt)
  words[4] = cache.pressureBias
  words[5] = vis.deformation?.frame.revision ?? 0
  const moved =
    !!diff?.diff ||
    lights.changes.count() > 0 ||
    !run.cutPosesHeld ||
    surfacesChanged(rt, false) ||
    (!!vis.deformation?.tracks.count && clockMoves(rt, WORLD_TIME))
  cache.world.note(cache.frameStamp + 1, words, rt.views.active.id, viewProjection, moved)
}

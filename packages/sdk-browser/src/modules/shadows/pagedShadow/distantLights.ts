/**
 * THE DISTANT LIGHTS: a local light whose shadow map fits in one page — the map's finest mip
 * needed by the view is the last (`pagedShadowLocalMipLevel`) — takes one page, the last mip's, whatever
 * its size, always marked. A distant light is drawn once and then kept, whatever moves: the
 * invalidations of the casters leave it alone (`PagedShadowLightCache.mayHoldCachedPages`), and it is drawn
 * again only on a turn, or at once where its own key changes: it moved, was turned, was resized, or
 * stopped being distant. A turn is given only to a light that owes one — kept, drawn before what it
 * would draw last changed (`PagedShadowLightCache.owesTurn`, `distantWorld.ts`) — and only by a plan that
 * draws it: each view's plan gives turns to its own lights, `shadowMaxDistantUpdatePerFrame` a
 * scene frame, the ones left longest first (`giveDistantTurns`). A still world owes none, and a
 * still view rests; a light seen by two views is drawn by the first plan that gives it its turn.
 */
import { PAGED_SHADOW_MIPS } from '../../../lighting/shadows/pagedShadow/constants.ts'
import type { PagedShadowCacheManager } from './cacheManager.ts'
import type { PagedShadowLightCache } from './lightCache.ts'
import { frameRecord } from '../../../frame/frameRecord.ts'

/** Whether a light whose view needs the mip `finestMip` at the finest is distant under `mode`
 *  (`shadowDistantLightMode`): 0 none are, 1 the lights of the last mip alone, 2 all of them. */
export const pagedShadowDistantOf = (mode: number, finestMip: number) =>
  mode === 2 || (mode === 1 && finestMip === PAGED_SHADOW_MIPS - 1)

// The turns' picks and their ages, a handful at most, rewritten by index by each plan: the first
// `pickedCount`, every pick let go once the plan gave its turns.
const picked: (PagedShadowLightCache | undefined)[] = frameRecord([])
const ages: number[] = []
let pickedCount = 0

/**
 * The distant lights' turns of the plan of `view`, once its local lights are set up (`setups`, each
 * its entry) and before their ids are claimed: of the lights the plan draws that owe a turn
 * (`PagedShadowLightCache.owesTurn`), the `maxPerFrame` left longest without one are drawn again — marked
 * at the scene frame `sceneFrame` (`markScheduled`), invalidated, their maps' records told so
 * (`PagedShadowMapCache.update`). A negative `maxPerFrame` gives every one a turn, 0 none — then no distant
 * light is drawn again until its key changes —; none is given while the cache is off. Each view's
 * plan gives turns once a scene frame: a view set up twice in one gives none the second time. A
 * light owed in a plan therefore takes its turn within as many of that view's scene frames as it
 * has lights owed, never waiting on another view's plan; one the first view drew is owed nothing
 * to the second.
 */
export function giveDistantTurns(
  cache: PagedShadowCacheManager,
  setups: readonly { readonly cacheEntry: PagedShadowLightCache }[],
  maxPerFrame: number,
  sceneFrame: number,
  view: string,
) {
  const most = maxPerFrame < 0 ? Infinity : maxPerFrame
  if (most === 0 || !cache.cacheEnabled || !cache.takeTurns(view, sceneFrame)) return
  pickedCount = 0
  for (let k = 0; k < setups.length; k++) {
    const entry = setups[k].cacheEntry
    if (!entry.owesTurn(cache.world.changedAt)) continue
    const age = sceneFrame - entry.scheduledFrame
    if (pickedCount < most) {
      picked[pickedCount] = entry
      ages[pickedCount++] = age
      continue
    }
    // Full: a light left longer than the least of the picks takes its place.
    let least = 0
    for (let at = 1; at < pickedCount; at++) if (ages[at] < ages[least]) least = at
    if (ages[least] < age) {
      picked[least] = entry
      ages[least] = age
    }
  }
  for (let k = 0; k < pickedCount; k++) {
    const entry = picked[k]!
    entry.markScheduled(sceneFrame)
    entry.invalidate()
    for (let m = 0; m < entry.mapCaches.length; m++) entry.mapCaches[m].update(entry)
  }
  // The slots name no entry past the plan, its own picks among them, kept for their storage: a light
  // removed after its turn is held by none while no later plan gives turns.
  for (let k = 0; k < picked.length; k++) picked[k] = undefined
}

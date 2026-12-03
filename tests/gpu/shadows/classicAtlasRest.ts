// What keeps a still classic view drawing, read from its engine's runtime at a steady step that did not hold
// (`classicAtlasPage.ts`): the shadows' settle term (`pagedShadowSettle.ts`) — its frames, the pages its last count drew, the
// resolution bias, whether the device counts pages, the invalidation's threads, what the plan said moved — and each
// shadow cache entry's state; the textures' term (`frame/loop/unsettled.ts` `texturesPending`): the tile pump's counters.
import type { WebgpuPagesRuntime } from '../../../packages/sdk-browser/src/frame/backend/runtime.ts'

/** What the plan said moved (`PagedShadowMapMoves`), the light store by its count of lights added and removed. */
function movesOf(rt: WebgpuPagesRuntime) {
  const moves = rt.lights.pagedShadow?.state.maps.moves
  if (!moves) return undefined
  const { lights, settings, casters, texels } = moves
  return { members: lights.membersEpoch, settings, casters, texels }
}

/** The shadows' settle and cache entries of `rt`'s last frame. */
function shadowRest(rt: WebgpuPagesRuntime) {
  const pagedShadow = rt.lights.pagedShadow
  if (!pagedShadow) return undefined
  const { frame, causeFrame, arrivalFrame, landedFrame, landedRendered, lodBias } =
    pagedShadow.settle
  const entries = [...pagedShadow.state.cache.entries.values()].map((entry) => ({
    key: entry.key,
    uncached: entry.isUncached,
    invalidated: entry.isInvalidated(),
    distant: entry.distant,
    scheduledFrame: entry.scheduledFrame,
  }))
  return {
    ...{ frame, causeFrame, arrivalFrame, landedFrame, landedRendered, lodBias },
    ...{
      countersOn: pagedShadow.countersOn,
      invalidationThreads: pagedShadow.stats.invalidationThreads,
    },
    moves: movesOf(rt),
    entries,
  }
}

/** The tile pump's counters of `rt`'s last pass: what the textures' term reads (`pending`, `quiet`) and what fed it. */
function textureRest(rt: WebgpuPagesRuntime) {
  const counters = rt.vis.textures?.counters
  if (!counters) return undefined
  const { pending, pendingCoarse, served, requested, deferred, quiet, worked } = counters
  return { pending, pendingCoarse, served, requested, deferred, quiet, worked }
}

/** Both terms of `rt`, none without a runtime. */
export const restOf = (rt: WebgpuPagesRuntime | undefined) =>
  rt && { shadows: shadowRest(rt), textures: textureRest(rt), converging: rt.run.textureConverging }

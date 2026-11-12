// What the tests of the surface cache's placements (`placements.ts`) make: placements that stop hearing the
// surfaces' writes once their test ends, roots of run-time primitives, a cache.
import { resolveSettings } from '../../../../sdk-core/src/contracts/settingRules.ts'
import { SURFACE_CACHE_RULES } from '../../../../sdk-core/src/contracts/surfaceCacheOptions.ts'
import { createSurfaceCache } from '../../../../sdk-core/src/lighting/surfaceCache/state.ts'
import type { MeshCards } from '../../../../sdk-core/src/lighting/meshCardsFile.ts'
import { createCardPlacements, type CardRoot } from './placements.ts'

/** The placements each test made: each stops hearing the surfaces' writes once its test ends (`disposeMade`). */
const made: ReturnType<typeof createCardPlacements>[] = []
export const placementsOf = (cards: readonly MeshCards[]) => {
  const placements = createCardPlacements(cards)
  made.push(placements)
  return placements
}
export const disposeMade = () => {
  for (const placements of made.splice(0)) placements.dispose()
}

/** An empty cache under the default settings. */
export const cacheOf = () => createSurfaceCache(resolveSettings(SURFACE_CACHE_RULES, {}))

export const identity = (x = 0) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, 0, 0, 1]
/** A box of two metres a side, shared by every placement of a primitive. */
const BOX = Float64Array.of(-1, -1, -1, 1, 1, 1)
/** A root at `x` metres along, of mesh 0, cut at run time where `runtime` says so. */
export const root = (x: number, runtime: boolean): CardRoot => ({
  world: { elements: identity(x) },
  mesh: 0,
  runtime,
  localBox: BOX,
  worn: { surface: { version: 0, transparent: false, emissive: [0, 0, 0] } },
})

/** The cards of mesh 7: one card, a box of two metres a side. */
export const MESH_SEVEN = {
  mesh: 7,
  hlodCell: false,
  mostlyTwoSided: false,
  min: [-1, -1, -1],
  max: [1, 1, 1],
  cards: [
    {
      origin: [0, 0, 0],
      extent: [1, 1, 0.1],
      axisX: [1, 0, 0],
      axisY: [0, 1, 0],
      axisZ: [0, 0, 1],
      direction: 5,
    },
  ],
} satisfies MeshCards

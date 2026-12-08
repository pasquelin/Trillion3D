// What the tests of the surface atlas's placements (`placements.ts`) make: placements that stop hearing the
// surfaces' writes once their test ends, roots of run-time primitives, a cache.
import { resolveSettings } from '../../../../sdk-core/src/contracts/settingRules.ts'
import { SURFACE_ATLAS_RULES } from '../../../../sdk-core/src/contracts/surfaceAtlasOptions.ts'
import { createSurfaceAtlas } from '../../../../sdk-core/src/lighting/surfaceAtlas/state.ts'
import type { MeshImprints } from '../../../../sdk-core/src/lighting/meshImprintsFile.ts'
import { createImprintPlacements, type ImprintRoot } from './placements.ts'
import { translationList } from '../../../../math/src/matrix/matrix4.fixture.ts'

/** The placements each test made: each stops hearing the surfaces' writes once its test ends (`disposeMade`). */
const made: ReturnType<typeof createImprintPlacements>[] = []
export const placementsOf = (imprints: readonly MeshImprints[]) => {
  const placements = createImprintPlacements(imprints)
  made.push(placements)
  return placements
}
export const disposeMade = () => {
  for (const placements of made.splice(0)) placements.dispose()
}

/** An empty cache under the default settings. */
export const cacheOf = () => createSurfaceAtlas(resolveSettings(SURFACE_ATLAS_RULES, {}))

export { translationList as identity }
/** A box of two metres a side, shared by every placement of a primitive. */
const BOX = Float64Array.of(-1, -1, -1, 1, 1, 1)
/** A root at `x` metres along, of mesh 0, cut at run time where `runtime` says so. */
export const root = (x: number, runtime: boolean): ImprintRoot => ({
  world: { elements: translationList(x) },
  mesh: 0,
  runtime,
  localBox: BOX,
  worn: { surface: { version: 0, transparent: false, emissive: [0, 0, 0] } },
})

/** The imprints of mesh 7: one imprint, a box of two metres a side. */
export const MESH_SEVEN = {
  mesh: 7,
  hlodCell: false,
  mostlyTwoSided: false,
  min: [-1, -1, -1],
  max: [1, 1, 1],
  imprints: [
    {
      origin: [0, 0, 0],
      extent: [1, 1, 0.1],
      axisX: [1, 0, 0],
      axisY: [0, 1, 0],
      axisZ: [0, 0, 1],
      direction: 5,
    },
  ],
} satisfies MeshImprints

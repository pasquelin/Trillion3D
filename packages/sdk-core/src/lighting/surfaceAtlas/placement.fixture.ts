// The placements the surface atlas's tests build: one by hand of an empty mesh (`update.test.ts`,
// `gpuDriven.test.ts`), and boxes scattered from a seed (`cacheWalkCost.test.ts`,
// `planMemo.test.ts`).
import { lcgRandom } from '../../../../math/src/sequence/random.ts'
import type { MeshImprints } from './imprintTypes.ts'
import { setPlacement, type PlacementSource } from './placements.ts'
import type { Placement, SurfaceAtlas } from './state.ts'

/** A placement of an empty mesh, opaque, wanting mesh imprints, of the box `bounds` and the extent
 *  `extentMax`; `changes` over it. */
export const placementOf = (
  bounds: readonly number[],
  extentMax: number,
  changes: Partial<Placement> = {},
): Placement => ({
  id: 0,
  order: 0,
  world: new Float64Array(16),
  mesh: {
    imprints: [],
    min: [0, 0, 0],
    max: [0, 0, 0],
    mostlyTwoSided: false,
  } as unknown as MeshImprints,
  shareId: -1,
  emissive: false,
  opaqueOrMasked: true,
  lightGroups: 1,
  bounds: new Float64Array(bounds),
  extentMax,
  visible: false,
  validMeshImprints: true,
  meshImprints: -1,
  ...changes,
})

/** How boxes are scattered: their scale, from `least` to `least + spread` metres; the square of
 *  `across` metres about the origin they lie over in x and z; the height `rise` they lie up to. */
export interface Scatter {
  least: number
  spread: number
  across: number
  rise: number
}

/** `count` boxes scattered into `cache` from the seed `seed` as `scatter` says, `rest(id)` the rest
 *  of each one's placement. */
export function scatterBoxes(
  cache: SurfaceAtlas,
  count: number,
  seed: number,
  { least, spread, across, rise }: Scatter,
  rest: (id: number) => Omit<PlacementSource, 'world'>,
) {
  const random = lcgRandom(seed)
  for (let id = 0; id < count; id++) {
    const [k, x, y, z] = [
      least + random() * spread,
      (random() - 0.5) * across,
      random() * rise,
      (random() - 0.5) * across,
    ]
    setPlacement(cache, id, {
      world: [k, 0, 0, 0, 0, k, 0, 0, 0, 0, k, 0, x, y, z, 1],
      ...rest(id),
    })
  }
  return cache
}

// What the tests of the tracker make it of: one field, an atlas that holds nothing, a root.
import type { MeshField } from '../../../../sdk-core/src/lighting/distanceFieldFile.ts'
import { IDENTITY_MATRIX4 } from '../../../../math/src/matrix/matrix4.ts'
import type { AtlasState } from './atlasState.ts'
import { createObjectTracker, type EndedFields, type TrackedRoot } from './objectTracker.ts'

export const field = {
  mesh: 0,
  min: [-1, -1, -1],
  max: [1, 1, 1],
  mostlyTwoSided: false,
} as unknown as MeshField
export const atlas = {
  reference: () => 0,
  assetOf: () => 0,
  release: () => undefined,
} as unknown as AtlasState

export type Root = { -readonly [K in keyof TrackedRoot]: TrackedRoot[K] }

/** A root of mesh 0 at `x`. */
export const rootAt = (x: number): Root => {
  const elements = Float64Array.from(IDENTITY_MATRIX4)
  elements[12] = x
  return { mesh: 0, world: { elements }, worldAt: 0 }
}

/** The world `root` stands at, to write. */
export const elementsOf = (root: Root) => root.world.elements as Float64Array

/** A tracker over one root of the given mark, and the flags it gives the placement. */
export function tracked(mark?: number) {
  const tracker = createObjectTracker(new Map([[0, [field]]]), atlas)
  const root: Root = { mesh: 0, world: { elements: Float64Array.from(IDENTITY_MATRIX4) }, mark }
  const roots = [root]
  tracker.sync(roots, () => false, 0, 1e9)
  return { tracker, root, roots, flags: () => tracker.sourceOf(0).flags }
}

/** A tracker over 64 roots, read once, that place every kind of field: a mesh's two tiles, a field
 *  built at run time, an HLOD cell's stand-in; `ended`, where given, the builds it follows. What the
 *  allocation tests read again as a whole. */
export function placingEveryKind(ended?: EndedFields) {
  const tiles = [field, { ...field, tile: 1 }] as MeshField[]
  const cell = { ...field, mesh: 9, hlodCell: true } as MeshField
  const built = { ...field, mesh: -1 } as MeshField
  const roots: TrackedRoot[] = Array.from({ length: 64 }, (_, k) => {
    const root = rootAt(k * 10)
    if (k % 4 === 1) return { ...root, runtime: true }
    if (k % 4 === 2) return { ...root, field: cell, instance: k & 4, standsFor: 0 }
    return root
  })
  const tracker = createObjectTracker(new Map([[0, tiles]]), atlas, () => built, ended)
  const moving = () => false
  tracker.sync(roots, moving, 0, 1e9)
  return { tracker, roots, moving }
}

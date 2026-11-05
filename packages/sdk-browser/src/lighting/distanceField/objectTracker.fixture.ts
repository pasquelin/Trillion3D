// What the tests of the tracker make it of: one field, an atlas that holds nothing, a root.
import type { MeshDistanceField } from '../../../../sdk-core/src/lighting/distanceFieldFile.ts'
import type { AtlasState } from './atlasState.ts'
import { createObjectTracker, type TrackedRoot } from './objectTracker.ts'

export const field = {
  mesh: 0,
  min: [-1, -1, -1],
  max: [1, 1, 1],
  mostlyTwoSided: false,
} as unknown as MeshDistanceField
export const atlas = { reference: () => 0, release: () => undefined } as unknown as AtlasState

export const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
export type Root = { -readonly [K in keyof TrackedRoot]: TrackedRoot[K] }

/** A root of mesh 0 at `x`. */
export const rootAt = (x: number): Root => {
  const elements = new Float64Array(IDENTITY)
  elements[12] = x
  return { mesh: 0, world: { elements }, worldAt: 0 }
}

/** The world `root` stands at, to write. */
export const elementsOf = (root: Root) => root.world.elements as Float64Array

/** A tracker over one root of the given mark, and the flags it gives the placement. */
export function tracked(mark?: number) {
  const tracker = createObjectTracker(new Map([[0, [field]]]), atlas)
  const root: Root = { mesh: 0, world: { elements: new Float64Array(IDENTITY) }, mark }
  const roots = [root]
  tracker.sync(roots, () => false, 0, 1e9)
  return { tracker, root, roots, flags: () => tracker.sourceOf(0).flags }
}

// A partition's sources (`sourceSet.ts`) as their tests make them: two flat grids named as the
// compile names them and one of a root before names, a loose grid of a chain, a page's source at a
// point, its shapes, and a frame of the set.
import { resolveWorldStreaming } from '../../../../sdk-core/src/contracts/worldStreamingOptions.ts'
import { STREAMING_SHAPE_RULES } from '../../../../sdk-core/src/contracts/streamingSourceOptions.ts'
import { resolveSettings } from '../../../../sdk-core/src/contracts/settingRules.ts'
import type { StreamingSourceShape } from '../../../../sdk-core/src/contracts/streamingSourceOptions.ts'
import { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { createStreamingSource } from './source.ts'
import { createSourceSet } from './sourceSet.ts'
import type { LoadingCell } from './loadOrder.ts'
import type { PartitionFeed, SourceRecord } from './sourceFeed.ts'
import { flatMainGrid } from './flatGrid.fixture.ts'
import { IDENTITY_MATRIX4 } from '../../../../math/src/matrix/matrix4.ts'

/** A main grid loading within 100 m and an HLOD grid within 50 m, both flat, named as the compile
 *  names them; and a grid of a root compiled before grids were named. */
export const grids = [
  { range: 100, level: 0, main: true, flat: true, name: 'MainPartition' },
  { range: 50, level: 1, main: false, flat: true, name: 'MainPartition:far' },
]
export const unnamed = { range: 100, level: 0, main: true, flat: true }
/** A flat loose grid of `cell` metres at HLOD level `level` (-1: the main grid) streamed within
 *  `range` metres. */
export const looseGrid = (cell: number, range: number, level: number) => ({
  ...flatMainGrid(cell, range),
  ...{ level, files: level < 0, main: level < 0 },
})
const IDENTITY = Float64Array.from(IDENTITY_MATRIX4)
/** A box 1 m wide at `(x, z)` on the ground. */
export const box = (x: number, z = 0) => [x, 0, z, x + 1, 1, z + 1]
export const cell = (): LoadingCell => ({
  key: 0,
  extent: 0,
  level: 0,
  priority: 0,
  distance: 0,
  raw: 0,
})

/** The sources of a partition of `scheme` over the settings `options`. */
export function setOf(
  options: Parameters<typeof resolveWorldStreaming>[0] = {},
  scheme: 'hashSet' | 'spatialHash' = 'hashSet',
  flat = true,
) {
  const partition = { scheme, flat, hlod: { grids: [...grids, unnamed] } }
  const streaming = resolveWorldStreaming(options)
  const camera = createStreamingSource(streaming, partition)
  return { set: createSourceSet(camera, streaming, partition), streaming, camera }
}

/** A page's source at `(x, y, z)`, its settings `own` over the defaults. */
export function sourceAt(x: number, y: number, z: number, own: Partial<SourceRecord> = {}) {
  const object = new Object3D()
  object.position.set(x, y, z)
  return {
    ...{ object, enabled: true, priority: 128, targetState: 'activated' as const },
    ...{ targetGrids: [], targetBehavior: 'include' as const, shapes: [] },
    ...own,
  }
}
/** A page's source at `(x, 0, 0)` asking the cells `targetState`. */
export const sourceAlong = (x: number, targetState: SourceRecord['targetState']) =>
  sourceAt(x, 0, 0, { targetState })
export const shape = (options: StreamingSourceShape) =>
  resolveSettings(STREAMING_SHAPE_RULES, options)

/** A frame of `set`: the feed's sources adopted, posed under no root, set with the camera at `eye`
 *  looking along `-z`. */
export function frame(
  set: ReturnType<typeof setOf>['set'],
  feed: PartitionFeed | undefined,
  eye = [0, 0, 0],
) {
  set.adopt(feed)
  set.pose(IDENTITY)
  set.set(eye, [0, 0, -1])
}

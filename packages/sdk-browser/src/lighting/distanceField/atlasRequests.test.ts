// One frame of the atlas's streaming (`stepAtlas`): it names the meshes whose field took a mip once their placements were composited,
// whose regions the global field composites again (`noteRefined`).
import test from 'node:test'
import assert from 'node:assert/strict'
import type {
  DistanceFieldMip,
  MeshDistanceField,
} from '../../../../sdk-core/src/lighting/distanceFieldFile.ts'
import { createDeferred } from '../../../../sdk-core/src/runtime/deferred.ts'
import { createAtlasState, type AtlasBudget, type AtlasState } from './atlasState.ts'
import { stepAtlas } from './atlasRequests.ts'

/** A mip of `brickCount` bricks, held whole unless `read` reads it: all the atlas reads of it. */
const mip = (brickCount: number, read?: () => Promise<unknown>) =>
  ({ indirectionSize: [1, 1, 1], brickCount, read }) as unknown as DistanceFieldMip

/** A mesh's field of three mips, the finest first. */
const fieldOf = (coarsest = mip(1)) =>
  ({ mips: [mip(4), mip(2), coarsest] }) as unknown as MeshDistanceField

const BUDGET: AtlasBudget = {
  sizeXY: 16,
  maxDepth: 16,
  blockBricks: 8,
  uploadBytes: 1 << 30,
  reverseOrder: false,
}

/** The meshes a step of `atlas` names. */
const refinedAt = (atlas: AtlasState, answer?: number[]) => [
  ...stepAtlas(atlas, BUDGET, answer && new Uint32Array(answer)).refined,
]

test('a step names a mesh that took a finer mip, and none that took its first or dropped one', () => {
  const atlas = createAtlasState()
  const asset = atlas.reference(fieldOf())
  assert.deepEqual(refinedAt(atlas), [], 'its coarsest mip comes in with its placements')
  // The GPU wants two mips of it: the second is asked for this frame and comes in at the next.
  assert.deepEqual(refinedAt(atlas, [1, asset, 2]), [])
  assert.deepEqual(refinedAt(atlas), [asset], 'its second mip comes in')
  // It wants one again: its finest is dropped, the shape composited from it finer still.
  assert.deepEqual(refinedAt(atlas, [1, asset, 1]), [])
  assert.equal(atlas.assets[asset]!.mips.length, 1)
})

test('a coarsest mip read after its placements were composited names its mesh', async () => {
  const read = createDeferred<unknown>()
  const atlas = createAtlasState()
  const asset = atlas.reference(fieldOf(mip(1, () => read.promise)))
  assert.deepEqual(refinedAt(atlas), [], 'it is still being read')
  read.resolve({})
  await read.promise
  assert.deepEqual(refinedAt(atlas), [asset])
})

// One frame of the atlas's streaming (`stepAtlas`): it names the meshes whose field took a mip once their placements were composited,
// whose regions the global field composites again (`noteRefined`).
import test from 'node:test'
import assert from 'node:assert/strict'
import type {
  DistanceFieldMip,
  MeshField,
} from '../../../../sdk-core/src/lighting/distanceFieldFile.ts'
import { createDeferred } from '../../../../sdk-core/src/runtime/deferred.ts'
import { createAtlasState, type AtlasBudget, type AtlasState } from './atlasState.ts'
import { stepAtlas } from './atlasRequests.ts'

/** A mip of `brickCount` bricks, held whole unless `read` reads it: all the atlas reads of it. */
const mip = (brickCount: number, read?: () => Promise<unknown>) =>
  ({ indirectionSize: [1, 1, 1], brickCount, read }) as unknown as DistanceFieldMip

/** A mesh's field of three mips, the finest first. */
const fieldOf = (coarsest = mip(1)) =>
  ({ mips: [mip(4), mip(2), coarsest] }) as unknown as MeshField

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

test('an atlas whose room is spent keeps each mesh’s coarsest mip and loads no finer one, until a mesh goes', () => {
  const atlas = createAtlasState()
  // No layer for the finer mips once the coarsest ones took a block.
  const full: AtlasBudget = { ...BUDGET, sizeXY: 1, maxDepth: 2, blockBricks: 1 }
  const step = (answer?: number[]) => stepAtlas(atlas, full, answer && new Uint32Array(answer))
  const [kept, joined] = [atlas.reference(fieldOf()), atlas.reference(fieldOf())]
  step()
  const mips = () => atlas.assets.map((asset) => asset?.mips.length)
  assert.deepEqual(mips(), [1, 1], 'each has its coarsest, a model joined too')
  step([1, kept, 2])
  step()
  assert.deepEqual(mips(), [1, 1], 'no finer one while the room is spent')
  atlas.release(joined)
  step([1, kept, 2])
  step()
  assert.deepEqual(mips(), [2, undefined], 'the room a mesh gives back is taken')
})

test('200 meshes come and go with their finer mips: the atlas grows no deeper than for one', () => {
  const atlas = createAtlasState()
  atlas.reference(fieldOf())
  refinedAt(atlas)
  const [used, depths] = [atlas.blocks.used, new Set<number>()]
  for (let k = 0; k < 200; k++) {
    const joined = atlas.reference(fieldOf())
    refinedAt(atlas)
    refinedAt(atlas, [1, joined, 2])
    refinedAt(atlas)
    assert.equal(atlas.assets[joined]!.mips.length, 2)
    depths.add(Math.max(...atlas.assets[joined]!.mips.flatMap(({ blocks }) => blocks)))
    atlas.release(joined)
    refinedAt(atlas)
    assert.equal(atlas.blocks.used, used)
  }
  assert.equal(depths.size, 1, 'the same blocks, taken again each time')
  assert.equal(atlas.assets.filter(Boolean).length, 1)
})

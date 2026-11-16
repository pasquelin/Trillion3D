// The lighting's sizes (`params.ts`): what the reference defaults light, and the memory that follows the shape.

import test from 'node:test'
import assert from 'node:assert/strict'
import { lightsPerTile } from '../../../../../sdk-core/src/lighting/surfaceAtlas/lightingMath.ts'
import { MAX_LIGHTS_PER_TILE } from '../../../../../sdk-core/src/contracts/surfaceAtlasOptions.ts'
import { CONTEXT_ARGS, CONTEXT_AT, CONTEXT_HEADER_WORDS, contextLayout } from './layout.ts'
import { blankShape, sameShape, shapeOf, sizesOf } from './params.ts'
import { lightingSettings as settings } from './params.fixture.ts'
import { WORD_LIGHT_FORMAT } from '../../../gpu/core/lightAtlasFormat.ts'

test('the lighting is sized by the reference defaults: an atlas of 4096 lights 8281 tiles directly and 4096 by radiosity', () => {
  const shape = shapeOf(settings, 4096, false, WORD_LIGHT_FORMAT)
  assert.equal(shape.directTiles, 91 ** 2)
  assert.equal(shape.indirectTiles, 64 ** 2)
  assert.equal(shape.maxLights, 8)
  assert.equal(shape.spacing, 4)
  assert.equal(shape.hemisphere, 4)
  // A probe a tile of 4 × 4 texels: four to a tile of the imprints' tiles.
  assert.equal(shape.radiosityTiles, 4 * 64 ** 2)
  assert.equal(shape.probesPerTile, 1)
  assert.equal(shape.raysPerProbe, 16)
})

test('the memory follows the shape: the probes at the spacing, a square of rays a probe', () => {
  const sizes = sizesOf(shapeOf(settings, 4096, false, WORD_LIGHT_FORMAT))
  assert.equal(sizes.probeAtlas, 1024)
  assert.equal(sizes.traceAtlas, 4096)
  assert.equal(sizes.depthRangeWords, 91 ** 2)
  // The light tiles the cull appends, the compaction places and each tile lists: at most eight a tile of the list, two words each; and where each tile's begin.
  assert.equal(sizes.lightTileWords, 91 ** 2 * 8 * 2)
  assert.equal(sizes.imprintTileOffsetWords, 91 ** 2 * 2)
  assert.equal(sizes.filteredWords, 4 * 64 ** 2 * 16)
  // The lists follow the header, one after the other, the pages' lists after the tiles'.
  const layout = contextLayout(10, 20, 30)
  assert.deepEqual(
    [
      layout.directAt,
      layout.indirectAt,
      layout.radiosityAt,
      layout.directPagesAt,
      layout.indirectPagesAt,
      layout.words,
    ],
    [
      CONTEXT_HEADER_WORDS,
      CONTEXT_HEADER_WORDS + 10,
      CONTEXT_HEADER_WORDS + 30,
      CONTEXT_HEADER_WORDS + 60,
      // A page list holds no more pages than its update has tiles.
      CONTEXT_HEADER_WORDS + 70,
      CONTEXT_HEADER_WORDS + 90,
    ],
  )
  assert.ok(
    CONTEXT_AT.args + Object.keys(CONTEXT_ARGS).length * 4 <= CONTEXT_HEADER_WORDS,
    'the dispatch arguments are in the header',
  )
  // Without radiosity nothing of it is made.
  const off = sizesOf(
    shapeOf({ ...settings, surfaceAtlasRadiosity: false }, 4096, false, WORD_LIGHT_FORMAT),
  )
  assert.deepEqual([off.probeAtlas, off.traceAtlas, off.filteredWords], [1, 1, 1])
})

test('a spacing under 4 puts a whole imprint tile in a radiosity tile, its probes many', () => {
  const shape = shapeOf(
    { ...settings, surfaceAtlasRadiosityProbeSpacing: 2 },
    4096,
    false,
    WORD_LIGHT_FORMAT,
  )
  assert.equal(shape.radiosityTiles, shape.indirectTiles)
  assert.equal(shape.probesPerTile, 16)
})

test('a tile’s lights are counted in arrays of the most a tile keeps', () => {
  assert.equal(MAX_LIGHTS_PER_TILE, lightsPerTile(1000))
})

test('two shapes are the same only where every field is: each field moved alone tells them apart', () => {
  const shape = shapeOf(settings, 4096, false, WORD_LIGHT_FORMAT)
  assert.deepEqual(
    Object.keys(shape),
    Object.keys(blankShape()),
    'the shape written in place has every field',
  )
  assert.ok(sameShape(shape, { ...shape }))
  for (const field of Object.keys(shape) as (keyof typeof shape)[]) {
    const value = shape[field]
    const moved =
      typeof value === 'number' ? value + 1 : typeof value === 'boolean' ? !value : 'rgba16float'
    assert.ok(!sameShape(shape, { ...shape, [field]: moved } as typeof shape), field)
  }
})

test('a shape written into a held one is the shape made anew, whatever the held one held', () => {
  const held = shapeOf({ ...settings, surfaceAtlasRadiosity: false }, 512, true, 'rgba16float')
  assert.deepEqual(
    shapeOf(settings, 4096, false, WORD_LIGHT_FORMAT, { ...held }),
    shapeOf(settings, 4096, false, WORD_LIGHT_FORMAT),
  )
})

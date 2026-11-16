// A pass lands at most 32 tiles, whatever its byte and millisecond budgets; a barrier lifts it; a
// pass that changed the colour atlas says so once, a write that failed after its place was taken
// or another's given up included.
import test from 'node:test'
import assert from 'node:assert/strict'
import { pumpOf } from './pump.fixture.ts'
import { verifyImages } from './barrier/convergeRules.ts'
import { texturesPending } from '../../lighting/surfaceAtlas/capture/objectTextures.ts'
import type { Texture } from '../../../../sdk-core/src/texture/contract.ts'

test('a pass lands 32 tiles at most, the rest waiting for the next', () => {
  const { pump, landed } = pumpOf(40)
  assert.deepEqual(pump(1), { served: 32, pending: 8 })
  assert.equal(landed.size, 32)
  assert.deepEqual(pump(2), { served: 8, pending: 0 })
  assert.equal(landed.size, 40)
})

test("a pass is timed on the CPU's clock, though the frame's clock that admits its tiles stands (#1598)", () => {
  // The fixture's frame clock stands, as a session's on a fixed time step does: each tile takes 1 ms.
  const { pump, counters } = pumpOf(3, (tx, _atlas, landed) => {
    for (const end = performance.now() + 1; performance.now() < end;);
    landed.add(tx)
    return 'served'
  })
  pump(1)
  assert.ok((counters.lastMs ?? 0) >= 3, `${counters.lastMs} ms: no false zero`)
})

test('a barrier pass lifts the count', () => {
  const { pump, landed } = pumpOf(40)
  assert.deepEqual(pump(1, true), { served: 40, pending: 0 })
  assert.equal(landed.size, 40)
})

test('a pass that landed colour tiles says so once, however many, and one that landed none says nothing', () => {
  const { pump, said } = pumpOf(40)
  pump(1)
  assert.equal(said.colour, 1, '32 tiles, one signal')
  pump(2)
  assert.equal(said.colour, 2, 'the next pass landed 8 more')
  pump(3)
  assert.equal(said.colour, 2, 'nothing left to land: no signal')
})

test('a texture counts its tiles that landed: what a view that draws it alone follows, and the imprints that wear it', () => {
  const { pump, atlas } = pumpOf(40)
  const entry = atlas.textures[1] as { landed?: number }
  assert.equal(entry.landed, undefined)
  pump(1)
  assert.equal(entry.landed, 32)
  pump(2)
  assert.equal(entry.landed, 40)
  pump(3)
  assert.equal(entry.landed, 40, 'nothing left to land')
})

test('a texture of the data atlas counts its tiles that landed too, and no colour is said to change', () => {
  const { pump, atlas, said } = pumpOf(40, undefined, 2, 'data')
  const entry = atlas.textures[1] as { landed?: number }
  pump(1)
  assert.equal(entry.landed, 32)
  assert.equal(said.colour, 0)
})

test('a pass says the colour atlas changed when a write failed after its place was taken', () => {
  const { pump, said, failed } = pumpOf(1, (tx, _, landed) => {
    landed.add(tx)
    throw new Error('write failed')
  })
  pump(1)
  assert.deepEqual(failed, ['texture-tile-failed'])
  assert.equal(said.colour, 1)
})

test('a tile whose source fails is no longer waited for: nothing of its texture is pending, so a still view is not held on it for good', () => {
  const { pump, counters, failed } = pumpOf(1, () => {
    throw new Error('source failed')
  })
  assert.deepEqual(pump(1), { served: 0, pending: 0 })
  assert.deepEqual(failed, ['texture-tile-failed'])
  assert.equal(counters.coarseMissing('color', 1), false)
})

test('a pass says the colour atlas changed when a tile was evicted and no place followed', () => {
  const { pump, said } = pumpOf(1, (_, atlas) => {
    atlas.evictions++
    return 'refused'
  })
  pump(1)
  assert.equal(said.colour, 1)
})

test('a pass that changed nothing in the colour atlas says nothing', () => {
  const { pump, said } = pumpOf(1, () => 'waiting')
  pump(1)
  assert.equal(said.colour, 0)
})

test('the pending tiles are told by texture: the pass that leaves tiles of a texture pending marks it, the pass that lands them clears it', () => {
  const { pump, counters } = pumpOf(40)
  pump(1)
  assert.equal(
    counters.coarseMissing('color', 1),
    true,
    'eight tiles of texture 1 wait: the texture is pending',
  )
  assert.equal(counters.coarseMissing('color', 2), false, 'another texture asked nothing')
  assert.equal(
    counters.coarseMissing('data', 1),
    false,
    'the slot of another atlas is another texture',
  )
  pump(2)
  assert.equal(counters.coarseMissing('color', 1), false)
})

test('a tile whose bytes are awaited marks its texture pending too', () => {
  const { pump, counters } = pumpOf(3, () => 'waiting')
  assert.deepEqual(pump(1), { served: 0, pending: 3 })
  assert.equal(counters.coarseMissing('color', 1), true)
})

test('an object is captured once the coarse level of the textures its surface wears is whole, not before: held while one is pending, ready the pass they land, and still so after', () => {
  const { pump, counters } = pumpOf(40)
  const map = {} as Texture,
    normalMap = {} as Texture,
    other = {} as Texture
  const slots = {
    mapLayer: new Map<Texture, number>([
      [map, 1],
      [other, 2],
    ]),
    dataLayer: new Map<Texture, number>([[normalMap, 1]]),
  }
  const waits = (surface: object) => texturesPending(counters, slots, surface)
  pump(1)
  assert.equal(waits({ map }), true, 'its colour map has tiles pending: held')
  assert.equal(
    waits({ map: other }),
    false,
    'an object whose textures are whole is captured at once',
  )
  assert.equal(
    waits({ normalMap }),
    false,
    'slot 1 of the data atlas is not slot 1 of the colour atlas',
  )
  assert.equal(waits({}), false, 'a surface with no map is never held')
  assert.equal(
    waits({ map: {} as Texture }),
    false,
    'a texture the atlas holds no slot of is not pending',
  )
  pump(2)
  assert.equal(waits({ map }), false, 'the textures landed: captured, and so for every image after')
  pump(3)
  assert.equal(waits({ map }), false)
})

test('the tiles of a finer level than the coarsest are pending for the view but hold no object back, and the light waits for the coarse ones alone', () => {
  const { pump, counters } = pumpOf(40, undefined, 0)
  const map = {} as Texture
  const slots = {
    mapLayer: new Map<Texture, number>([[map, 1]]),
    dataLayer: new Map<Texture, number>(),
  }
  pump(1)
  assert.equal(counters.pending, 8, 'eight tiles wait')
  assert.equal(counters.pendingCoarse, 0, 'none at the coarsest level')
  assert.equal(
    texturesPending(counters, slots, { map }),
    false,
    'the imprints read the coarse level: the object is captured',
  )
  const coarse = pumpOf(40, undefined, 2)
  coarse.pump(1)
  assert.equal(coarse.counters.pendingCoarse, 8)
  assert.equal(texturesPending(coarse.counters, slots, { map }), true)
})

test('a surface’s textures are listed once while it is not written', () => {
  const { counters } = pumpOf(1)
  const map = {} as Texture
  const slots = {
    mapLayer: new Map<Texture, number>([[map, 1]]),
    dataLayer: new Map<Texture, number>(),
  }
  let reads = 0
  const surface = { version: 1, map, graph: { readTextures: () => (reads++, [] as Texture[]) } }
  texturesPending(counters, slots, surface)
  texturesPending(counters, slots, surface)
  texturesPending(counters, slots, surface)
  assert.equal(reads, 1, 'listed once for the three asks')
  surface.version = 2
  texturesPending(counters, slots, surface)
  assert.equal(reads, 2, 'listed again once the surface was written')
})

test('the pose is verified after the last tile: its speaking pixels name what is missing, and the view waits, for a whole round of the jitter after a tile served or left pending', () => {
  const { pump, counters } = pumpOf(40)
  for (const phases of [1, 11]) {
    const images = verifyImages(phases)
    assert.equal(
      images,
      Math.max(phases, 2) + 1,
      'the barrier’s round, and the feedback’s image of lag',
    )
    counters.quiet = 0
    for (let quiet = 0; quiet < images; quiet++) {
      assert.equal(
        counters.verifying(images),
        true,
        `${quiet} pass(es) asked nothing: the round is not whole`,
      )
      counters.quiet++
    }
    assert.equal(counters.verifying(images), false, 'a whole round heard to ask nothing more')
  }
  pump(1)
  assert.equal(counters.verifying(verifyImages(1)), true, '32 landed, 8 left pending')
  pump(2)
  assert.equal(counters.quiet, 0, 'the last eight landed')
})

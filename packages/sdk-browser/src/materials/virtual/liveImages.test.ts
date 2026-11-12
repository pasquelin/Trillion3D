// A compiled model's texture whose picture went live (`LoadedModel.setImage`) is laid out from its
// picture, in the lossless lane, its entry saying a chain waits for it; given back, from its chain
// again. A slot laid out the other way no longer fits its record (`pictureFits`): it takes a new one.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Texture } from '../../../../sdk-core/src/world/texture/texture.ts'
import type { TexturePreview } from '../../../../sdk-core/src/texture/previewContracts.ts'
import { previewLevels } from '../../../../../tests/fixtures/manifest/manifestBinaryLevels.ts'
import { tileCatalogue } from './catalogue.ts'
import { pictureFits } from './live.ts'
import { liveImages } from '../texture/liveImages.ts'
import { poolEncoding } from '../texture/blockFormats.ts'
import { createPageCache } from '../../geometry/streaming/pageCache.ts'

/** A whole chain of `width` × `height`, `baked` levels of it filed past its tail. */
const chainOf = (width: number, height: number, baked: number): TexturePreview => ({
  ...{ texture: 0, image: 0, width, height, sourceKind: 0, sourceBufferView: -1 },
  ...{ sha256: 'b'.repeat(64), atlas: 0, firstLevel: baked, bakedLevels: baked },
  ...previewLevels(width, height, 5),
})
const reader = Object.assign(async () => new Uint8Array(0), { store: createPageCache(), key: 'k' })
/** A texture whose picture is `side` × `side` raw texels: the stand-in a baked image leaves. */
const record = (side = 1) =>
  new Texture({ data: new Uint8Array(side * side * 4), width: side, height: side })
const encoding = poolEncoding('bc7')
/** The texture laid out in the colour atlas, as the session lays a colour map out
 *  (`../../frame/prepare/textureSteps.ts`): its bytes take the lossless lane there too. */
const catalogue = (maps: Texture[], chainFor: Parameters<typeof tileCatalogue>[1]) =>
  tileCatalogue(maps, chainFor, encoding, 'color')

for (const [name, chain] of [
  ['whole in the sidecar', chainOf(4, 4, 0)],
  ['filed past its tail', chainOf(256, 128, 2)],
] as const)
  test(`a texture whose chain is ${name} is laid out from its picture while live, from its chain again given back`, () => {
    const map = record()
    const entryOf = () => catalogue([map], () => ({ preview: chain, read: reader }))[1]
    const cooked = entryOf()
    assert.notEqual(cooked.source.kind, 'host')
    assert.deepEqual([cooked.layout.width, cooked.layout.height], [chain.width, chain.height])
    liveImages.add(map)
    map.image = { data: new Uint8Array(8 * 4 * 4), width: 8, height: 4 }
    const live = entryOf()
    assert.deepEqual(live.source, { kind: 'host', map, cooked: true })
    assert.deepEqual([live.lane, live.layout.width, live.layout.height], ['lossless', 8, 4])
    assert.equal(live.version, map.version, 'drawn at the picture its record has')
    liveImages.delete(map)
    const back = entryOf()
    assert.equal(back.version, map.version, 'drawn at the picture its record has')
    assert.deepEqual(
      { ...back, version: cooked.version },
      cooked,
      'given back: the very entry its chain gave',
    )
  })

test('a texture no chain stands for is its picture, live or not, and says no chain waits for it', () => {
  const map = record(2)
  const entryOf = () => catalogue([map], () => undefined)[1]
  const plain = entryOf()
  liveImages.add(map)
  assert.deepEqual(entryOf(), plain)
  assert.deepEqual(plain.source, { kind: 'host', map })
  liveImages.delete(map)
})

test('a slot laid out from a chain no longer fits its record once live, nor a live one once given back', () => {
  const map = record()
  const chained = () => ({ preview: chainOf(4, 4, 0), read: reader })
  const [, cooked] = catalogue([map], chained)
  assert.equal(pictureFits(cooked), true, 'a chain fits its record')
  liveImages.add(map)
  assert.equal(pictureFits(cooked), false, 'live: the chain no longer fits')
  map.image = { data: new Uint8Array(64), width: 4, height: 4 }
  const [, live] = catalogue([map], chained)
  assert.equal(pictureFits(live), true, 'the picture fits its own slot')
  map.image = { data: new Uint8Array(16), width: 2, height: 2 }
  assert.equal(pictureFits(live), false, 'a picture of another size no longer does')
  map.image = { data: new Uint8Array(64), width: 4, height: 4 }
  liveImages.delete(map)
  assert.equal(
    pictureFits(live),
    false,
    'given back: the picture no longer fits, whatever its size',
  )
  assert.equal(pictureFits(cooked), true, 'and the chain fits again')
  const [, plain] = catalogue([record(4)], () => undefined)
  assert.equal(pictureFits(plain), true, 'a picture no chain stands for fits by its size alone')
})

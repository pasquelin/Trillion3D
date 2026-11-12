// A cooked chain's record written: nothing of it is copied — its chain is its texels — unless its
// picture went live (`LoadedModel.setImage`), when its slot is told no longer to fit and takes a new
// one. A model's image, given again — over a chain or not: a preview not whole, a copy for another
// coordinate set —, is copied in place, its places counted refreshed, which the cards follow, and no
// tile served; the sessions drawing it are told. Given back over a chain, its slot is told no longer
// to fit; over none, copied in place and followed alike. A page's picture is neither.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createTileSources } from './sources.ts'
import { createTileCounters } from '../counters.ts'
import { tileCatalogue } from '../catalogue.ts'
import { tailId, tileId } from '../ids.ts'
import type { WebgpuTileAtlas } from '../atlas/atlasTypes.ts'
import { liveImages, writtenImages } from '../../texture/liveImages.ts'
import { poolEncoding } from '../../texture/blockFormats.ts'
import { Texture } from '../../../../../sdk-core/src/world/texture/texture.ts'
import type { TexturePreview } from '../../../../../sdk-core/src/texture/previewContracts.ts'
import { previewLevels } from '../../../../../../tests/fixtures/manifest/manifestBinaryLevels.ts'
import { installGpuGlobals } from '../../../../../../tests/kit/fakeDevice/globals.ts'
import { BACKEND } from '../../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'

/** A chain of 4 × 4 the sidecar holds whole. */
const chain: TexturePreview = {
  ...{ texture: 0, image: 0, width: 4, height: 4, sourceKind: 0, sourceBufferView: -1 },
  ...{ sha256: 'c'.repeat(64), atlas: 0, firstLevel: 0, bakedLevels: 0 },
  ...previewLevels(4, 4, 7),
}

/** The sources of a fake device over an atlas of `map`, laid out as its record asks now — its
 *  cache holding `held` for it, none when null —, whose pool holds the slot's tail and one
 *  tile; what they told of pictures no longer fitting, and of pictures moved. */
function sourcesOver(map: Texture, held: TexturePreview | null = chain) {
  installGpuGlobals()
  const { device, textures } = fakeDevice(BACKEND)
  const encoding = poolEncoding(undefined)
  const counters = createTileCounters()
  const told: [Texture, string][] = [],
    moved: [Texture, string][] = []
  const ids = [tailId(1), tileId({ slot: 1, level: 0, tx: 0, ty: 0 })]
  const pool = {
    texture: device.createTexture({
      size: [256, 256],
      format: 'rgba8unorm',
      usage: GPUTextureUsage.COPY_DST | GPUTextureUsage.TEXTURE_BINDING,
    }),
    occupied: () => [0, 1],
    keyOf: (index: number) => ids[index],
    placeOf: () => ({ x: 0, y: 0, layer: 0 }),
  }
  const atlas = {
    kind: 'color',
    textures: tileCatalogue(
      [map],
      () => (held ? { preview: held, read: undefined } : undefined),
      encoding,
      // The atlas's own kind, as the session lays each atlas out (`textureSteps.ts`).
      'color',
    ),
    poolOf: () => pool,
  } as unknown as WebgpuTileAtlas
  const sources = createTileSources({
    device,
    encoding,
    counters,
    onPictureSize: (texture, kind) => void told.push([texture as Texture, kind]),
    onPictureMoved: (texture, kind) => void moved.push([texture as Texture, kind]),
    onFailure: (_, error) => assert.fail(error as Error),
  })
  return { atlas, sources, counters, told, moved, textures }
}

/** `map` shown live as a model's image is (`setModelImage`). */
const showLive = (map: Texture) => (liveImages.add(map), writtenImages.add(map))

const picture = () => ({ data: new Uint8Array(64), width: 4, height: 4 })

test('a cooked chain written is copied from nothing, and told no longer to fit once its record is live', () => {
  const map = new Texture(picture())
  const { atlas, sources, told, moved, textures } = sourcesOver(map)
  const made = textures.length
  assert.equal(atlas.textures[1].source.kind, 'bytes')
  map.needsUpdate = true
  assert.equal(sources.refresh(atlas, 1), false)
  assert.deepEqual([told, textures.length], [[], made], 'not live: left as it is, nothing built')
  liveImages.add(map)
  assert.equal(sources.refresh(atlas, 1), false)
  assert.deepEqual(told, [[map, 'color']], 'live: told no longer to fit, to take a new slot')
  assert.equal(textures.length, made, 'and nothing copied from its chain')
  assert.deepEqual(moved, [], 'nor told moved')
  liveImages.delete(map)
  sources.destroy()
})

test('a live picture over a chain is copied in place, its places counted refreshed, and told once given back', () => {
  const map = new Texture(picture())
  showLive(map)
  const { atlas, sources, counters, told, moved } = sourcesOver(map)
  assert.deepEqual(atlas.textures[1].source, { kind: 'host', map, cooked: true })
  map.image = picture()
  assert.equal(sources.refresh(atlas, 1), true)
  assert.equal(counters.refreshed, 2, 'its tail and its tile, copied again')
  assert.deepEqual(
    [counters.served, counters.landed()],
    [0, 2],
    'none served: the cards follow them',
  )
  assert.deepEqual(moved, [[map, 'color']], 'its sessions told')
  assert.ok(sources.liveBytes > 0, 'it keeps its working texture, live')
  assert.deepEqual(told, [])
  liveImages.delete(map)
  assert.equal(sources.refresh(atlas, 1), false)
  assert.deepEqual(told, [[map, 'color']], 'given back: told no longer to fit')
  assert.deepEqual([counters.refreshed, moved.length], [2, 1], 'and nothing copied')
  sources.release(atlas, 1)
  assert.equal(sources.liveBytes, 0, 'its slot given back lets its working texture go')
  sources.destroy()
})

/** A chain the sidecar does not hold whole: no chain stands for its record. */
const partial: TexturePreview = { ...chain, firstLevel: 2, bakedLevels: 0 }

for (const [over, held] of [
  ['a preview not whole', partial],
  ['no chain, as a copy for another coordinate set', null],
] as const)
  test(`a model's image over ${over}, given again or back at its size, is copied in place and followed`, () => {
    const map = new Texture(picture()),
      standIn = map.image
    const { atlas, sources, counters, told, moved } = sourcesOver(map, held)
    assert.deepEqual(atlas.textures[1].source, { kind: 'host', map }, 'no chain waits for it')
    showLive(map)
    map.image = picture()
    assert.equal(sources.refresh(atlas, 1), true)
    assert.deepEqual([counters.refreshed, counters.served], [2, 0], 'refreshed, none served')
    liveImages.delete(map)
    map.image = standIn
    assert.equal(sources.refresh(atlas, 1), true, 'given back at its size: copied in place')
    assert.deepEqual([counters.refreshed, counters.served], [4, 0], 'and followed too')
    assert.deepEqual(moved, [
      [map, 'color'],
      [map, 'color'],
    ])
    assert.deepEqual(told, [])
    sources.destroy()
  })

test("a page's picture, copied in place, counts nothing and tells nothing", () => {
  const map = new Texture(picture())
  const { atlas, sources, counters, moved } = sourcesOver(map, null)
  assert.deepEqual(atlas.textures[1].source, { kind: 'host', map })
  assert.equal(sources.refresh(atlas, 1), true)
  assert.deepEqual([counters.served, counters.landed()], [0, 0], 'a canvas or a video counts none')
  assert.deepEqual(moved, [], 'nor moves a scene image after image')
  sources.destroy()
})

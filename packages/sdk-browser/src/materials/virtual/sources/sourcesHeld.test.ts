// A cooked chain's cache is held while a slot reads through it, and let go with the last that does —
// its slot given back, or handed over to another world's read when its world leaves the device's
// pages —: a world that left keeps nothing of its reader in the pages the others go on reading.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { createTileSources } from './sources.ts'
import { createTileCounters } from '../counters.ts'
import { tileLayout } from '../../texture/tiles.ts'
import { poolEncoding, type ChainLayouts } from '../../texture/blockFormats.ts'
import type { WebgpuTileAtlas } from '../atlas/atlasTypes.ts'
import type { TileTexture } from '../tileTexture.ts'
import { createPageCache } from '../../../geometry/streaming/pageCache.ts'

const BC7_CHAIN: ChainLayouts['layouts'] = { bc7: 'rgba', astc: 'lossless', etc2: 'lossless' }
const tail = { levels: [], blocks: { bc7: [], astc: [], etc2: [] }, layouts: BC7_CHAIN }

/** A world's reader of the levels kept in `store`. */
const readerOf = (store: ReturnType<typeof createPageCache>, key: string) =>
  Object.assign(async () => new Uint8Array(1), { store, key })

/** A cooked chain's source, read through `read`. */
const cooked = (read: ReturnType<typeof readerOf>) => ({
  kind: 'baked',
  sha256: 'a'.repeat(64),
  atlas: 0,
  tail,
  read,
})

function sourcesOf(textures: object[]) {
  const atlas = {
    kind: 'color',
    textures,
    roomFor: () => true,
    place: () => ({ x: 0, y: 0, layer: 0 }),
    poolOf: () => ({ texture: {} }),
  } as unknown as WebgpuTileAtlas
  const sources = createTileSources({
    onPictureSize: () => {},
    device: fakeDevice().device,
    encoding: poolEncoding('bc7'),
    counters: createTileCounters(),
    onFailure: (_, error) => assert.fail(error as Error),
  })
  return { atlas, sources, entries: textures as TileTexture[] }
}

test('a cache is held while a slot reads through it, let go with the last slot given back', () => {
  const store = createPageCache(),
    read = readerOf(store, 'world')
  const entry = () => ({ layout: tileLayout(256, 256), lane: 'rgba', source: cooked(read) })
  const { atlas, sources, entries } = sourcesOf([entry(), entry()])
  for (const texture of entries) sources.hold(texture)
  sources.release(atlas, 0)
  assert.ok(sources.levels, 'its other slot still reads through it')
  sources.release(atlas, 1)
  assert.equal(sources.levels, undefined, 'no slot reads through it: let go')
  sources.destroy()
})

test("a slot handed over to another world's read lets the leaving world's cache go", () => {
  const store = createPageCache()
  const leaving = readerOf(store, 'leaving'),
    staying = readerOf(store, 'staying')
  const { atlas, sources, entries } = sourcesOf([
    { layout: tileLayout(256, 256), lane: 'rgba', source: cooked(leaving) },
  ])
  const [entry] = entries
  sources.hold(entry)
  sources.letGo(entry)
  entry.source = cooked(staying) as TileTexture['source']
  sources.hold(entry)
  assert.ok(sources.levels, "read through the staying world's cache")
  sources.release(atlas, 0)
  assert.equal(sources.levels, undefined, 'nothing of the leaving world held')
  sources.destroy()
})

test("a store's reads and bytes are counted through another of its caches when the one counting them is let go", () => {
  const store = createPageCache()
  const { atlas, sources, entries } = sourcesOf([
    { layout: tileLayout(256, 256), lane: 'rgba', source: cooked(readerOf(store, 'first')) },
    { layout: tileLayout(256, 256), lane: 'rgba', source: cooked(readerOf(store, 'second')) },
  ])
  for (const texture of entries) sources.hold(texture)
  sources.release(atlas, 0)
  assert.equal(sources.levels?.bytes, store.levelBytes, "the store's bytes, through the second")
  sources.release(atlas, 1)
  assert.equal(sources.levels, undefined)
  sources.destroy()
})

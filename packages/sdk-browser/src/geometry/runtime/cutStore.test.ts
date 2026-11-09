import test, { mock } from 'node:test'
import assert from 'node:assert/strict'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { drawnTriangles } from '../../../../sdk-core/src/world/geometry/drawn.ts'
import type { PageCutPayload } from '../../../../sdk-core/src/page/taskContracts.ts'
import { keptOrMade, type CutStore } from './cutStore.ts'
import { memoryCutStore } from './cutStore.fixture.ts'
import { cutDrawnTriangles } from './runtimeCut.ts'
import { packDrawn, unpackDrawn } from './runtimePack.ts'
import '../../wasm/sdkWasm.fixture.ts'

/** A sphere's triangles packed for a cut, a new buffer at each call. */
const sphere = (segments: number) =>
  packDrawn(drawnTriangles(geometry.sphere(1, segments, segments / 2), 'triangles')!, false, false)

/** A cut of `source` that counts itself in `made`. */
function counted(made: { count: number }, source: ArrayBuffer) {
  return async () => {
    made.count++
    const { drawn, faces, blended, levels } = unpackDrawn(source)
    return cutDrawnTriangles(drawn, faces, blended, levels)
  }
}

/** The cut `op` makes of `source` through `store`, counted in `made`. */
const cutThrough = (store: CutStore, made: { count: number }, source: ArrayBuffer, op = 'cut') =>
  keptOrMade(op, source, counted(made, source), store)

test('a second cut of the same triangles is the one kept, not cut again', async () => {
  const store = memoryCutStore(),
    made = { count: 0 }
  const first = await cutThrough(store, made, sphere(48))
  const second = await cutThrough(store, made, sphere(48))
  assert.equal(made.count, 1, 'cut once')
  assert.equal(store.gets, 1)
  assert.deepEqual(second, first)
  await cutThrough(store, made, sphere(32))
  assert.equal(made.count, 2, 'other triangles are another cut')
  await cutThrough(store, made, sphere(48), 'assemble')
  assert.equal(made.count, 3, 'another task over the same bytes is another cut')
  assert.equal(store.size, 3)
})

test('a kept cut is handed back with no digest of its pages: the source is hashed once, for its key', async () => {
  const made = { count: 0 },
    source = sphere(24)
  const store = memoryCutStore()
  const cut = await cutThrough(store, made, source)
  assert.ok(cut.pages.length > 1)
  const digests = mock.method(crypto.subtle, 'digest')
  try {
    assert.deepEqual(await cutThrough(store, made, source), cut)
    assert.equal(made.count, 1, 'read back, not cut again')
    assert.equal(digests.mock.callCount(), 1, 'the key alone')
  } finally {
    digests.mock.restore()
  }
})

test('a kept value that does not read as a cut is cut again', async () => {
  const made = { count: 0 },
    source = sphere(24)
  const cut = await cutThrough(memoryCutStore(), made, source)
  const keeping = (spoil: (kept: PageCutPayload) => void): CutStore => ({
    async get() {
      const kept: PageCutPayload = structuredClone(cut)
      spoil(kept)
      return kept
    },
    put: async () => {},
  })
  const last = (kept: PageCutPayload) => kept.pages[kept.pages.length - 1]
  const spoiled: ((kept: PageCutPayload) => void)[] = [
    (kept) => void (last(kept).geometry = [] as unknown as Uint8Array<ArrayBuffer>),
    (kept) => void (last(kept).index = new Uint16Array(3) as unknown as Uint32Array<ArrayBuffer>),
    (kept) => void (kept.groups = undefined as unknown as PageCutPayload['groups']),
    (kept) => void (kept.culling = undefined as unknown as PageCutPayload['culling']),
  ]
  for (const spoil of spoiled) assert.deepEqual(await cutThrough(keeping(spoil), made, source), cut)
  assert.equal(made.count, 1 + spoiled.length)
})

test('a store that fails keeps nothing and never fails the cut', async () => {
  const refuse = () => Promise.reject(new Error('QuotaExceededError'))
  const made = { count: 0 }
  const cut = await cutThrough({ get: refuse, put: refuse }, made, sphere(16))
  assert.equal(made.count, 1)
  assert.ok(cut.pages.length > 0)
})

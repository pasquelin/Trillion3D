import test, { mock } from 'node:test'
import assert from 'node:assert/strict'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { drawnTriangles } from '../../../../sdk-core/src/world/geometry/drawn.ts'
import {
  PAGE_TASK_PROTOCOL,
  type PageCutPayload,
} from '../../../../sdk-core/src/page/taskContracts.ts'
import { CUT_STORE_VERSION, keptOrMade, type CutStore, type KeptCut } from './cutStore.ts'
import { memoryCutStore } from './cutStore.fixture.ts'
import { entryDigest } from './cutDigest.ts'
import { cutDrawnTriangles } from './runtimeCut.ts'
import { packDrawn, unpackDrawn } from './runtimePack.ts'
import { rayTracingTreeOf } from '../../../../sdk-core/src/lighting/rayTracingTree.ts'
import { NODE_SET_AT } from '../../../../sdk-core/src/lighting/rayTracingDeformationNodes.ts'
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

test('a kept cut is handed back with no SHA-256 of its pages: the source is hashed once, for its key', async () => {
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
      return { cut: kept, digest: entryDigest(kept) }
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

/** A store that hands back what `inner` keeps, `spoil`ed as damage would leave it. */
const damaging = (inner: CutStore, spoil: (kept: KeptCut) => unknown): CutStore => ({
  get: async (key) => spoil((await inner.get(key)) as KeptCut),
  put: (key, kept) => inner.put(key, kept),
})

test('a kept cut whose entry no longer gives its digest is cut again, and replaced', async () => {
  const made = { count: 0 },
    source = sphere(24)
  const store = memoryCutStore()
  const cut = await cutThrough(store, made, source)
  const page = (kept: KeptCut) => kept.cut.pages[kept.cut.pages.length - 1]
  const spoiled: ((kept: KeptCut) => unknown)[] = [
    (kept) => ((page(kept).geometry[7] ^= 1), kept),
    (kept) => (page(kept).index[0]++, kept),
    (kept) => ((page(kept).lodError += 0.25), kept),
    (kept) => ((page(kept).sphere[3] = NaN), kept),
    (kept) => ((page(kept).indexSha256 = page(kept).geometrySha256), kept),
    (kept) => (delete (page(kept) as Partial<(typeof cut.pages)[0]>).start, kept),
    (kept) => ((kept.cut.culling.nodes[kept.cut.culling.nodes.length - 1] += 1e-9), kept),
    // A field of another name in its place, its value the same.
    (kept) => {
      const pages = kept.cut.pages as unknown as Record<string, unknown>[]
      const renamed = Object.entries(pages[0]).map(([name, value]) => [
        name === 'flags' ? 'flag' : name,
        value,
      ])
      pages[0] = Object.fromEntries(renamed)
      return kept
    },
    (kept) => (kept.cut.pages.pop(), kept),
    // Kept before the digest was written: the cut alone.
    (kept) => kept.cut,
  ]
  // Was: any value of the right shape was served, damaged bytes uploaded as pages.
  for (const spoil of spoiled) {
    assert.deepEqual(await cutThrough(damaging(store, spoil), made, source), cut)
    assert.equal(made.count, 1 + spoiled.indexOf(spoil) + 1, `${spoil}: cut again`)
  }
  assert.equal(store.size, 1, 'each made again in place of what was kept')
  assert.deepEqual(await cutThrough(store, made, source), cut)
  assert.equal(made.count, 1 + spoiled.length, 'the entry written last reads back whole')
})

test('a cut is kept under the answer’s layout, the store’s version, the module, the task and its source', async () => {
  const asked: string[] = []
  const store = memoryCutStore()
  const listening: CutStore = { get: (key) => (asked.push(key), store.get(key)), put: store.put }
  await cutThrough(listening, { count: 0 }, sphere(16))
  // A change to the JavaScript that shapes a cut is a bump of `CUT_STORE_VERSION`: another key.
  assert.match(
    asked[0],
    new RegExp(`^${PAGE_TASK_PROTOCOL}/${CUT_STORE_VERSION}/[^/]+/cut/[0-9a-f]{64}$`),
  )
})

/** The shape a kept cut's deformed tree has under each version of the store: its deformation's fields, then the words of a node's
 *  set before its joints (`NODE_SET_AT`). */
const DEFORMED_TREE_SHAPE: Readonly<Record<number, string>> = {
  9: 'balls,influences,movesAt,nodeSets,nodesAt,sets,targets,verticesAt,words / joints,targets,loose,items',
}

// Review (#1867): a deformed tree's nodes went from `nodesAt` to `nodes` and `nodeSets`, a set's head gained `loose`, under the same
// version: a cut an older build kept was read back, `nodeSets` undefined, the trace failing at every image. Red until the version
// that shapes a cut is bumped with its shape (`CUT_STORE_VERSION`), and this table with it.
test('a change to the shape of a kept deformed tree is a new version of the store', () => {
  const positions = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0])
  const tree = rayTracingTreeOf(positions, [0, 1, 2], undefined, {
    influences: 1,
    joints: new Float32Array([0, 0, 0]),
    weights: new Float32Array([1, 1, 1]),
    targets: [],
  })
  const fields = Object.keys(tree?.deformation ?? {}).sort()
  assert.equal(
    `${fields.join()} / ${Object.keys(NODE_SET_AT).join()}`,
    DEFORMED_TREE_SHAPE[CUT_STORE_VERSION],
  )
})

test('a store that fails keeps nothing and never fails the cut', async () => {
  const refuse = () => Promise.reject(new Error('QuotaExceededError'))
  const made = { count: 0 }
  const cut = await cutThrough({ get: refuse, put: refuse }, made, sphere(16))
  assert.equal(made.count, 1)
  assert.ok(cut.pages.length > 0)
})

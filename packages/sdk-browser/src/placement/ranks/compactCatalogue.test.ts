// The catalogue at a compaction (`compactCatalogue`): the records let go for good leave their
// requests' lists, made again by the open's rule over those that stay; a request none of whose
// records stays is dropped as any drop drops one — its epoch and its gate —, unless a record that
// stays reads its address, or its drop waits; the cover's list names an address by a record that
// stays; the specs made of the lists are made again; and the float pool gives back the blocks no
// record that stays nor a transparent copy reads.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { PageRec } from '../../geometry/selection/types.ts'
import type { WebgpuPagesCore } from '../../frame/backend/runtime.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'
import { compactCatalogue } from './compactCatalogue.ts'
import { createCoverKeys } from '../../geometry/residency/coverKeys.ts'

/** A record of request `url`, its bytes at hand; `geometry`, the address of its geometry page;
 *  `attributes`, the geometry it reads. */
const rec = (url: string, left: boolean, geometry?: string, attributes = {}) =>
  ({
    url,
    attributes,
    triangles: 1,
    indexBytes: 12,
    array: new Uint32Array(3),
    ...(left && { left: true }),
    ...(geometry && { geometryPage: { url: geometry } }),
  }) as unknown as PageRec

/** A catalogue of the records `pages`, each listed under its request; `kept`, a record the image
 *  keeps, whose request's drop waits. */
function catalogue(pages: PageRec[], kept: PageRec) {
  const byUrl = new Map<string, PageRec[]>()
  for (const page of pages) byUrl.set(page.url, [...(byUrl.get(page.url) ?? []), page])
  const causes: number[] = []
  const rt = {
    run: {
      frame: 0,
      pageArrayEpoch: 0,
      deferredDrops: new Set<string>(),
      gate: { resourcesChanged: (cause: number) => void causes.push(cause) },
    },
    gpu: {},
    vis: { geometryBlocks: new Map() },
    diag: { traceDiagnostic: () => {} },
    layout: { clusters: { touchPage: () => {}, instances: { eachPrimitive: () => false } } },
    setup: {
      byUrl,
      allPages: [...pages],
      bootstrap: [] as PageRec[],
      sourceBytes: new Map(
        pages.map((page) => [page.geometryPage?.url ?? page.url, new Uint8Array(12)]),
      ),
      tracking: {
        keyOf: (page: PageRec) => (page === kept ? 1 : 0),
        wanted: new Set(),
        keep: new Set([1]),
      },
      bootstrapKey: createCoverKeys(4),
      requestsRevision: 0,
      blendCopies: [],
      deformationBlocks: [],
    },
  } as unknown as WebgpuPagesCore
  return { rt, causes }
}

test('the records let go leave the lists, a request none stays in dropped unless its bytes are read', () => {
  const stays = rec('p', false),
    twin = rec('p', true),
    alone = rec('q', true),
    sharer = rec('r', true, 'g'),
    reader = rec('s', false, 'g'),
    waits = rec('t', true)
  const { rt, causes } = catalogue([stays, twin, alone, sharer, reader, waits], waits)
  const { setup, run } = rt
  setup.bootstrap.push(twin, reader)
  const list = setup.allPages
  compactCatalogue(rt)
  assert.deepEqual([...setup.byUrl.keys()].sort(), ['p', 's', 't'])
  assert.deepEqual(setup.byUrl.get('p'), [stays], 'made again over the records that stay')
  assert.ok(!alone.array && !setup.sourceBytes.has('q'), 'a request none stays in: dropped')
  assert.equal(run.pageArrayEpoch, 1, 'as a drop is: its epoch')
  assert.deepEqual(causes, [CAUSE.pageDropped], 'and its gate')
  assert.ok(sharer.array && setup.sourceBytes.has('g'), 'the bytes a record that stays reads, kept')
  assert.deepEqual(setup.byUrl.get('t'), [waits], 'a drop that waits keeps its list')
  assert.ok(run.deferredDrops.has('t'))
  assert.equal(setup.allPages, list, 'the same list')
  assert.deepEqual(setup.allPages, [stays, reader], 'the records that stay, in order')
  assert.deepEqual(setup.bootstrap, [stays, reader], "the cover's list by a record that stays")
  assert.equal(setup.requestsRevision, 1, 'the specs made of the lists made again')
})

test('the float pool gives back the blocks no record that stays nor a transparent copy reads', () => {
  const kept = {},
    shared = {},
    gone = {},
    copied = {}
  const stays = rec('p', false, undefined, kept),
    left = rec('q', true, undefined, gone),
    sharer = rec('r', true, undefined, shared),
    reader = rec('s', false, undefined, shared)
  const { rt } = catalogue([stays, left, sharer, reader], stays)
  const released: object[] = []
  rt.vis.vertexPool = {
    release: (attributes: object) => void released.push(attributes),
  } as unknown as typeof rt.vis.vertexPool
  for (const attributes of [kept, shared, gone, copied])
    rt.vis.geometryBlocks.set(attributes as never, {} as never)
  rt.setup.blendCopies.push({ geometry: { attributes: copied } } as never)
  compactCatalogue(rt)
  assert.deepEqual(released, [gone], 'the geometry only a record let go read')
})

test('the float pool keeps the geometry a deformation block still reads, its root let go but still in the cut', () => {
  // Mutant: the pool gives back the geometry of a terrain piece whose root a fast camera let go
  // while it stays in this cut: the block the deformation still holds names a geometry the pool no
  // longer has, and the next layout of the pool's tail fails ("reading 'dynamic'").
  const stays = {},
    deformed = {}
  const kept = rec('p', false, undefined, stays),
    left = rec('q', true, undefined, deformed)
  const { rt } = catalogue([kept, left], kept)
  const released: object[] = []
  rt.vis.vertexPool = {
    release: (attributes: object) => void released.push(attributes),
  } as unknown as typeof rt.vis.vertexPool
  for (const attributes of [stays, deformed])
    rt.vis.geometryBlocks.set(attributes as never, {} as never)
  rt.setup.deformationBlocks.push({ from: 0, count: 3, pool: { attributes: deformed } } as never)
  compactCatalogue(rt)
  assert.deepEqual(released, [], 'the block still deformed keeps its geometry')
})

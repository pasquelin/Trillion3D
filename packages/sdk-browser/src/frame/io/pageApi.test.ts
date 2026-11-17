import test from 'node:test'
import assert from 'node:assert/strict'
import type { PageRec } from '../../geometry/selection/types.ts'
import type { WebgpuPagesCore } from '../backend/runtime.ts'
import { acceptPage, dropPage } from './pageApi.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'
import { createCoverKeys } from '../../geometry/residency/coverKeys.ts'

/** The slice of the runtime an arrival or a drop touches, with the gate keeping the cause of each
 *  resource revision; `instances` are the packed ranks of the page's placements. */
function runtime(instances = [7]) {
  const rec = { url: 'p', triangles: 1, indexBytes: 0 } as unknown as PageRec
  const touched: number[] = []
  const causes: number[] = []
  const rt = {
    run: {
      frame: 0,
      pageArrayEpoch: 0,
      deferredDrops: new Set<string>(),
      gate: { resourcesChanged: (cause: number) => causes.push(cause) },
    },
    gpu: {},
    diag: { traceDiagnostic: () => {} },
    layout: {
      clusters: {
        touchPage: (page: number) => touched.push(page),
        // Every packed instance of the page's address: one record serves them all.
        instances: {
          each(key: string, visit: (packed: number) => void) {
            if (key === 'p') instances.forEach((packed) => visit(packed))
            return key === 'p'
          },
        },
      },
    },
    setup: {
      byUrl: new Map([['p', [rec]]]),
      sourceBytes: new Map(),
      tracking: {
        keyOf: () => 0,
        wanted: new Set(),
        keep: new Set(),
      },
      bootstrapKey: createCoverKeys(64),
    },
  } as unknown as WebgpuPagesCore
  return { rt, rec, touched, causes, resources: () => causes.length }
}

test('an arrival the image does not read keeps the bytes but moves neither epoch nor revision', () => {
  const t = runtime()
  acceptPage(t.rt, 'p', new Uint32Array([0, 1, 2]), undefined, () => false)
  assert.ok(t.rec.array, 'the bytes are kept for when the camera asks for them')
  assert.deepEqual(t.touched, [7], 'the page is still named to the journal')
  assert.equal(t.rt.run.pageArrayEpoch, 0)
  assert.equal(t.resources(), 0)
})

test('an arrival the image reads, or one with no verdict, invalidates the held frame', () => {
  for (const affectsImage of [() => true, undefined]) {
    const t = runtime()
    acceptPage(t.rt, 'p', new Uint32Array([0, 1, 2]), undefined, affectsImage)
    assert.equal(t.rt.run.pageArrayEpoch, 1)
    assert.equal(t.resources(), 1)
  }
})

test("a page arriving or leaving names every placement's instance to the rank journal", () => {
  // One record serves every placement of its primitive: each placement's cut readiness follows
  // its own packed rank, not the first placement's.
  const t = runtime([7, 9])
  acceptPage(t.rt, 'p', new Uint32Array([0, 1, 2]))
  assert.deepEqual(t.touched, [7, 9], 'the arrival')
  t.touched.length = 0
  dropPage(t.rt, 'p')
  assert.deepEqual(t.touched, [7, 9], 'the drop')
  assert.deepEqual(
    t.causes,
    [CAUSE.pageLanded, CAUSE.pageDropped],
    'each revision names its origin (`world.diagnostic.why`)',
  )
})

// What a held frame publishes of its cull and shadows: a cut page waiting for its bytes forbids
// holding, and the shadow counters keep the paged shadow maps' public names (`holdMetrics.test.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { holdWebgpuFrame } from './hold.ts'
import { metricsOf } from '../io/metrics.ts'
import { drawFinalImage } from './hold.fixture.ts'
import { heldFrame } from './holdMetrics.fixture.ts'
import { PAGED_SHADOW_PASS_PREFIX } from '../../diagnostic/time/stage/passLabels.ts'
import { PAGED_SHADOW_PROJECTION_PASS } from '../../diagnostic/time/stage/passLabels.ts'

test('a cut page waiting for its bytes forbids holding the frame', () => {
  const { rt, device } = heldFrame()
  const pending = rt.services.cutPending as { count: number }
  assert.equal(holdWebgpuFrame(rt, device), true, 'a fully arrived cut holds')
  // The count is the one the cut difference holds: no list is reread here.
  pending.count = 1
  assert.equal(holdWebgpuFrame(rt, device), false, 'a pending page can still open a hole')
  assert.equal(rt.run.frameHeld, false)
  pending.count = 0
  drawFinalImage(rt, device)
  assert.equal(holdWebgpuFrame(rt, device), true)
})

test("the shadow counters of a frame are the paged shadow maps', under their public names", () => {
  const { rt, timing } = heldFrame()
  const lights = rt.lights as unknown as Record<string, unknown>
  assert.equal(metricsOf(rt).shadowPagedMapLights, null, 'no paged shadow maps yet')
  lights.pagedShadow = {
    res: { bytes: 4096 },
    countersOn: true,
    overflow: { recent: () => 0 },
    stats: {
      lights: 2,
      maps: 17,
      tableBlocks: 16,
      requestedPages: 211,
      allocatedPages: 64,
      cachedPages: 147,
      renderedPages: 6,
      emptyPages: 12,
      wpoConsideredPages: 3,
      freePages: 4032,
      pressureBiasStat: 0,
      projectionPasses: 2,
    },
  }
  const passes: { name: string; gpuMs: number | null }[] = [
    { name: `${PAGED_SHADOW_PASS_PREFIX}markPagesFromPixels`, gpuMs: 0.25 },
    { name: `${PAGED_SHADOW_PASS_PREFIX}render.raster`, gpuMs: 1 },
    { name: `${PAGED_SHADOW_PASS_PREFIX}render.cull`, gpuMs: 0.5 },
    { name: PAGED_SHADOW_PROJECTION_PASS, gpuMs: null },
  ]
  timing.lastGpuPassMs = { ...timing.lastGpuPassMs, passes }
  // The stage times are named per stage (`pagedShadowFrameMetrics`), a record the metrics type leaves open.
  const metrics = metricsOf(rt) as ReturnType<typeof metricsOf> & Record<string, number | null>
  assert.deepEqual(
    [
      metrics.shadowPagedMapLights,
      metrics.shadowPagedMapCount,
      metrics.shadowPagedMapPagesRequested,
      metrics.shadowPagedMapPagesAllocated,
      metrics.shadowPagedMapPagesCached,
      metrics.shadowPagedMapPagesRendered,
      metrics.shadowPagedMapPagesEmpty,
      metrics.shadowPagedMapPagesWpoConsidered,
      metrics.shadowPagedMapFreePages,
      metrics.shadowPagedMapLodBias,
      metrics.shadowPagedMapProjectionPasses,
    ],
    [2, 17, 211, 64, 147, 6, 12, 3, 4032, 0, 2],
  )
  assert.deepEqual(
    [
      metrics.shadowPagedMapMarkingMs,
      metrics.shadowPagedMapRenderMs,
      metrics.shadowPagedMapProjectionMs,
    ],
    [0.25, 1.5, null],
    'stage times summed per stage; an untimed pass says nothing',
  )
})

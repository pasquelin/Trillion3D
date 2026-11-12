// What a batch of rays binds where the session holds nothing to read (`raySourcesOf`). Defect this
// test catches: the zero words bound in place of the placements' records shorter than one record —
// the trace declares an array of them (`rqPlacements`), and the device refuses a binding shorter
// than one element.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { PLACEMENT_INFO_BYTES } from '../../geometry/dag/info/placementInfoLayout.ts'
import { createWebgpuVisibilityShaders } from '../../visibility/passes/shaders.ts'
import type { RayRecords } from './rayRecords.ts'
import { raySourcesOf } from './raySources.ts'

test("a batch before the placements' records are made binds the zero words in their place, a record long", async () => {
  const { device } = fakeDevice()
  const { zeroRows } = await createWebgpuVisibilityShaders(device, 8)
  const buffer = {} as GPUBuffer
  const rt = {
    run: { lost: false, gpuSelection: { cutTables: () => ({}), visible: buffer, visibleCap: 2 } },
    gpu: { cache: { buffer } },
    // No float geometry, no blended entry, no placement's record yet.
    vis: { pageTable: buffer, zeroRows },
    blendState: {},
  } as unknown as WebgpuPagesRuntime
  const sources = raySourcesOf(rt, {} as RayRecords)
  assert.ok(sources, 'the batch is traced, nothing waits')
  assert.equal(sources.placements, zeroRows)
  assert.equal(sources.positions, zeroRows)
  assert.ok(
    sources.placements.size >= PLACEMENT_INFO_BYTES,
    `${sources.placements.size} bytes bound for a record of ${PLACEMENT_INFO_BYTES}`,
  )
})

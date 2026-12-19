import test from 'node:test'
import assert from 'node:assert/strict'
import * as G from '../../scene/host/graph/graph.fixture.ts'
import { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { surfaceOf } from '../../geometry/pages/surface.ts'
import { gpuFrameCostSnapshot } from './costAudit.ts'
import { createEngineCamera } from '../../camera/engineCamera.ts'
import { readCameraWorld } from '../../camera/world.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { pageLocation } from '../../../../../tests/kit/pageLocation.ts'
import { NEVER } from './gpu/cadence.ts'

test('opt-in snapshot: bounded, without changing the selection or inventing the GPU mask', () => {
  const address = { search: '' }
  const restore = pageLocation(address)
  try {
    assert.equal(
      gpuFrameCostSnapshot({} as WebgpuPagesRuntime),
      undefined,
      'none outside debug mode',
    )
    address.search = '?profile'
    const item = {
      bounds: [10, 0, 0, 11, 1, 1],
      surface: surfaceOf(G.basicSurface({ side: G.DOUBLE_SIDE })),
    }
    const items = [item]
    // An item whose bounds lie out of the frustum: the snapshot reads the GPU verdict's count,
    // and walks no item — a box test here would throw.
    Object.defineProperty(item, 'bounds', { get: () => assert.fail('no CPU frustum walk') })
    const rt = {
      blendState: { visibleBlend: items, blendGpu: items, retiredItems: 0 },
      run: { blendDrawCalls: 2, blendFrustumRejected: 1 },
      timing: {},
      gpu: { targetSize: [32, 32] },
    } as unknown as WebgpuPagesRuntime
    const snapshot = gpuFrameCostSnapshot(rt)!
    assert.equal(snapshot.listedOutsideFrustum, 1)
    assert.equal(snapshot.gpuEmptyDraws, null)
    assert.equal(items.length, 1)
    assert.equal(items[0], item)
  } finally {
    restore()
  }
})

test('gpuFrameCostSnapshot: the published pose is the engine camera’s (run.gate.cam), under a rig', () => {
  const restore = pageLocation({ search: '?profile' })
  try {
    // Two-level rig nobody else walks: the local host camera stays trivial, only the rig carries
    // the translation. `run.lastCamera` is only a truth marker here — its shape must never be read
    // for the pose, only `run.gate.cam` (already resolved) counts.
    const rig = new Object3D()
    rig.position.set(3, -6, 9)
    const hostCamera = G.perspectiveCamera(50, 1, 0.1, 100)
    rig.add(hostCamera)
    rig.updateWorldMatrix(true, false)
    const cam = readCameraWorld(createEngineCamera(), hostCamera)
    const rt = {
      blendState: { visibleBlend: [], blendGpu: [], retiredItems: 0 },
      run: { lastCamera: {}, gate: { cam }, blendDrawCalls: 0 },
      timing: {},
      gpu: { targetSize: [32, 32] },
    } as unknown as WebgpuPagesRuntime
    const snapshot = gpuFrameCostSnapshot(rt)!
    assert.deepEqual(snapshot.camera!.position, [...cam.eye])
    assert.notDeepEqual(
      snapshot.camera!.position,
      G.xyz(hostCamera.position),
      'the host camera’s local pose (the origin under this rig) is not the published pose',
    )
    assert.equal(snapshot.camera!.fov, cam.fov)
    assert.equal(snapshot.camera!.near, cam.near)
    assert.equal(snapshot.camera!.far, cam.far)
  } finally {
    restore()
  }
})

test('gpuFrameCostSnapshot: a timer its last reader closed gives no GPU time, its last sample no image of now', () => {
  const restore = pageLocation({ search: '?profile' })
  try {
    const sampledAt = (every: number) =>
      gpuFrameCostSnapshot({
        blendState: { visibleBlend: [], blendGpu: [], retiredItems: 0 },
        run: {},
        timing: {
          gpuTiming: { stats: () => ({ sampleEveryFrames: every }) },
          lastGpuPassMs: { frame: 1, totalMs: 9, passes: [] },
          lastGpuFrameMs: 9,
        },
        gpu: { targetSize: [32, 32] },
      } as unknown as WebgpuPagesRuntime)!
    const open = sampledAt(6)
    assert.deepEqual([open.gpuTiming?.totalMs, open.gpuFrameMs], [9, 9])
    const closed = sampledAt(NEVER)
    assert.deepEqual([closed.gpuTiming, closed.gpuFrameMs], [null, null])
  } finally {
    restore()
  }
})

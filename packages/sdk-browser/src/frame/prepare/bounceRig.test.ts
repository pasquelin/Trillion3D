// The bounce probes rigged over the running cut follow the placements of the cut that runs, whatever
// replaced it since — a growth past its room, a compaction of the ranks (`adoptCut`) —, and keep
// nothing of the one they were rigged over (`bounce.ts`, `rig`): where they read that one, every
// closure of the rig kept it, each of its tables with it, destroyed, for the session's life, and the
// probes followed boxes no move reached any more. A stand-in cut on the kit's device. The probes are
// made by the bounce's code (`bounceCode`), which a session's preparation holds before its first
// image: the test loads its family first, as the preparation does.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { collectUntil } from '../../../../sdk-core/src/runtime/collect.fixture.ts'
import { NO_PLACEMENT_BOXES } from '../../geometry/dag/placement/placementBoxes.ts'
import { families } from '../../session/host/families.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { ensureBounce } from './bounce.ts'

/** A cut of one placement over the floor `[0, 0, 0]–[8, 0.1, 4]`, which `moved` placements moved. */
const cutOver = (moved: number) => ({
  placementBoxes: () => ({
    ...NO_PLACEMENT_BOXES,
    boxes: Float64Array.from([0, 0, 0, 8, 0.1, 4]),
    moved: { count: moved, pairs: new Int32Array(2 * moved) },
    placements: 1,
  }),
  placementExtent: () => [0, 0, 0, 8, 0.1, 4],
})

/** A session holding what the rig reads, its running cut `cutOver(0)`; a weak reference to it. */
function rigged() {
  const gpu = fakeDevice({
    limits: { maxStorageBufferBindingSize: 1 << 30, maxBufferSize: 1 << 30 },
  })
  const device = gpu.device as unknown as GPUDevice
  const first = cutOver(0)
  const rt = {
    bounce: { asked: true, wanted: true, reason: null, passMs: 0, sceneEpoch: -1 },
    lights: { buffer: device.createBuffer({ size: 64, usage: GPUBufferUsage.STORAGE }) },
    gpu: { device, deferred: {} },
    run: {
      gpuSelection: first,
      gate: { resourcesChanged() {}, revisions: { scene: 0 } },
      diagnostic: 'beauty',
    },
    capabilities: { unsupported: [] },
    context: {},
    diag: { engineDiagnostic() {}, diagnosticFailure() {} },
  } as unknown as WebgpuPagesRuntime
  ensureBounce(rt, device)
  return { rt, first: new WeakRef(first) }
}

test('the bounce probes follow the cut that runs, and keep nothing of the one they were rigged over', async () => {
  await families.bounce.load()
  const { rt, first } = rigged()
  await rt.bounce.pending
  assert.ok(rt.bounce.probes, `rigged: ${rt.bounce.reason}`)
  // A cut made in its stead, a placement of it moved since.
  rt.run.gpuSelection = cutOver(1) as never
  assert.equal(rt.bounce.probes.sync(), true, 'its move restarts the series')
  assert.ok(
    await collectUntil(() => !first.deref()),
    'the cut they were rigged over reached no more',
  )
  assert.ok(rt.bounce.probes, 'by the probes the session holds')
})

// A frame the initial load draws before the root cover is resident sends the cut's selection alone (`dispatchWaitingSelection`):
// it is an image like any other for the GPU timer, which measures it, as it measures every image drawn.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createGpuTiming } from '../../diagnostic/time/gpu/timing.ts'
import { timedDevice } from '../../diagnostic/time/gpu/imageTimer.fixture.ts'
import type { GpuTimingSample } from '../../diagnostic/time/gpu/types.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { commitOnSubmit, destroyRetired, onSettled, retire } from '../../gpu/core/frameRetire.ts'
import { dispatchWaitingSelection } from './gpuCutStream.ts'
import { waiting } from './waitingSelection.fixture.ts'
import { plant } from '../../../../../tests/kit/fakeDevice/fakeBuffers.ts'

test('the selection a frame waiting for its root cover sends is timed as an image: one sample for each frame', async () => {
  const f = timedDevice(),
    samples: GpuTimingSample[] = []
  const gpuTiming = createGpuTiming(f.device, {
    sampleEveryFrames: 1,
    onSample: (sample) => void samples.push(sample),
  })
  const view = { scale: { drawn: 1, steered: true } }
  const rt = {
    run: {
      frame: 0,
      imageRevision: 0,
      timedSamples: 0,
      gpuDrawCalls: 0,
      blendDrawCalls: 0,
      blendSubmittedTriangles: 0,
      lastCamera: null,
      selectionUniforms: {},
      gate: { cam: { eye: [0, 0, 0] } },
      gpuSelection: {
        // The cut: a pass into the encoder it is given, settled once its commands are submitted.
        dispatch(_uniforms: unknown, encoder: GPUCommandEncoder) {
          encoder.beginComputePass({ label: 'cut' }).end()
          return () => undefined
        },
      },
    },
    gpu: { device: f.device, targetSize: [8, 4] },
    timing: { gpuTiming },
    capture: { capturing: false },
    views: { active: view, main: view },
  } as unknown as WebgpuPagesRuntime
  for (let frame = 0; frame < 3; frame++) {
    rt.run.frame = frame
    assert.equal(dispatchWaitingSelection(rt), true)
    // Its readback lands, as the device's would: where its timestamps were copied.
    const copy = f.copies.at(-1)
    if (copy)
      plant(copy.to, copy.toOffset, [
        BigInt(10 + frame) * 1_000_000n,
        BigInt(11 + frame) * 1_000_000n,
      ])
    await gpuTiming.flush()
  }
  const stats = gpuTiming.stats()
  assert.equal(stats.sampledFrames, 3, 'each frame opened a sample')
  assert.equal(stats.completedSamples, 3, 'and read it back')
  assert.equal(stats.skippedFrames.interval + stats.skippedFrames.busy, 0)
  assert.deepEqual(
    samples.map((sample) => sample.frame),
    [0, 1, 2],
  )
  gpuTiming.dispose()
})

test('a cut with nothing to send drops its encoder: what was retired while it was open is freed at the next submit', () => {
  const held = { destroyed: false, destroy: () => void (held.destroyed = true) }
  const f = waiting(
    () => {
      retire(f.device, held)
      return undefined
    },
    () => ({}),
  )
  const { device } = f
  assert.equal(dispatchWaitingSelection(f.rt), true)
  destroyRetired(device)
  assert.equal(held.destroyed, true)
})

test('a send whose command buffer cannot be made settles its selection as not sent and drops the encoder', () => {
  const settled: boolean[] = []
  const held = { destroyed: false, destroy: () => void (held.destroyed = true) }
  const f = waiting(
    () => {
      retire(f.device, held)
      return (submitted: boolean) => void settled.push(submitted)
    },
    () => {
      throw new Error('finish failed')
    },
  )
  const { device } = f
  assert.equal(dispatchWaitingSelection(f.rt), false)
  assert.deepEqual(f.failures, ['gpu-selection-dispatch-failed'])
  assert.deepEqual(settled, [false])
  destroyRetired(device)
  assert.equal(held.destroyed, true)
})

test('a send the queue took frees what was retired meanwhile at once, and a commit that throws is reported while the send stands', () => {
  const settled: boolean[] = []
  const held = { destroyed: false, destroy: () => void (held.destroyed = true) }
  const f = waiting(
    (encoder) => {
      retire(f.device, held)
      commitOnSubmit(encoder, () => {
        throw new Error('commit failed')
      })
      return (submitted: boolean) => void settled.push(submitted)
    },
    () => ({}),
  )
  assert.equal(dispatchWaitingSelection(f.rt), true)
  assert.equal(held.destroyed, true)
  assert.deepEqual(f.failures, ['gpu-commit-failed'])
  assert.deepEqual(settled, [true])
})

test('a release that throws when a cut has nothing to send is reported beside the send, which is not a failed one', () => {
  const f = waiting(
    (encoder) => {
      onSettled(encoder, () => {
        throw new Error('release failed')
      })
      return undefined
    },
    () => ({}),
  )
  assert.equal(dispatchWaitingSelection(f.rt), true)
  assert.deepEqual(f.failures, ['gpu-selection-release-failed'])
})

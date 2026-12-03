// The passes of the work outside the images (`outside.ts`): each carries its two timestamps and none
// is added; a buffer reads from its first pass to its last; a buffer of copies alone reads no time.
import test from 'node:test'
import assert from 'node:assert/strict'
import { frameOf, heldPairs, timedSession, writeOutsideStamps } from './imageTimer.fixture.ts'
import { openTime } from '../window.ts'
import { installGpuGlobals } from '../../../../../../tests/kit/fakeDevice/globals.ts'

installGpuGlobals()

/** A buffer of `device` that only copies, its encoder under `label`. */
function copiesAlone(device: GPUDevice, label = 'Trillion3D previous poses') {
  const from = device.createBuffer({ size: 16, usage: GPUBufferUsage.COPY_SRC }),
    to = device.createBuffer({ size: 16, usage: GPUBufferUsage.COPY_DST })
  const encoder = device.createCommandEncoder({ label })
  encoder.copyBufferToBuffer(from, 0, to, 0, 16)
  return encoder.finish()
}

test("each pass of a timed encoder carries its two timestamps, none is added, the caller's descriptor left as it was", () => {
  const { f, rt, time, device } = timedSession()
  const reader = openTime(time)
  frameOf(rt, () => {
    const passes = f.passDescriptors.length,
      compute: GPUComputePassDescriptor = { label: 'one' }
    const encoder = device.createCommandEncoder({ label: 'Trillion3D tree refit' })
    encoder.beginComputePass(compute).end()
    encoder.beginRenderPass({ label: 'two', colorAttachments: [] }).end()
    assert.deepEqual(
      f.passDescriptors
        .slice(passes)
        .map((pass) => [
          pass?.label,
          pass?.timestampWrites?.beginningOfPassWriteIndex,
          pass?.timestampWrites?.endOfPassWriteIndex,
        ]),
      [
        ['one', 0, 1],
        ['two', 2, 3],
      ],
    )
    assert.equal(compute.timestampWrites, undefined)
    device.queue.submit([encoder.finish()])
  })
  reader.close()
})

test('two passes of one buffer: its label sums them, the round reads from the first to the last, one submission', async () => {
  const { rt, time, device } = timedSession()
  const reader = openTime(time)
  frameOf(rt, () => {
    const encoder = device.createCommandEncoder({ label: 'Trillion3D tree refit' })
    encoder.beginComputePass().end()
    encoder.beginComputePass().end()
    writeOutsideStamps(rt, 0, 1, 2, 3, 5)
    device.queue.submit([encoder.finish()])
  })
  frameOf(rt)
  await reader.flush()
  const { images, gpu, quantumNs } = reader.read()!
  reader.close()
  assert.equal(images[0].outsideMs, 4, 'what lies between them, a copy, is the buffer too')
  assert.equal(gpu.stages.outside.passes['Trillion3D tree refit'].mean, 3)
  assert.equal(gpu.outside!.boundMs, quantumNs! / 1e6, 'one span: ± the quantum, not one a pass')
})

test('a buffer of copies alone takes no pair, adds no pass; its round reads null, as a round not sampled, none dropped', async () => {
  const { f, rt, time, device } = timedSession()
  const reader = openTime(time)
  frameOf(rt, () => {
    const held = heldPairs(rt),
      passes = f.passDescriptors.length
    device.queue.submit([copiesAlone(device)])
    assert.equal(heldPairs(rt), held)
    assert.equal(f.passDescriptors.length, passes)
  })
  frameOf(rt)
  await reader.flush()
  const { images, gpu } = reader.read()!
  reader.close()
  assert.equal(images[0].outsideMs, null)
  assert.equal(gpu.droppedSamples, 0)
})

test('a round of copies and a pass reads the pass; the next, with nothing, reads 0', async () => {
  const { rt, time, device } = timedSession()
  const reader = openTime(time)
  frameOf(rt, () => {
    device.queue.submit([copiesAlone(device)])
    const encoder = device.createCommandEncoder({ label: 'Trillion3D tree refit' })
    encoder.beginComputePass().end()
    writeOutsideStamps(rt, 0, 1, 3)
    device.queue.submit([encoder.finish()])
  })
  frameOf(rt)
  frameOf(rt)
  await reader.flush()
  const { images } = reader.read()!
  reader.close()
  assert.deepEqual(
    images.slice(0, 2).map(({ outsideMs }) => outsideMs),
    [2, 0],
  )
})

test('a pass carrying timestamps of its own keeps them and takes no pair', () => {
  const { f, rt, time, device } = timedSession()
  const reader = openTime(time)
  frameOf(rt, () => {
    const querySet = device.createQuerySet({ type: 'timestamp', count: 2 }),
      timestampWrites = { querySet, beginningOfPassWriteIndex: 0, endOfPassWriteIndex: 1 },
      held = heldPairs(rt)
    device.createCommandEncoder({ label: 'own' }).beginComputePass({ timestampWrites }).end()
    assert.deepEqual(f.passDescriptors.at(-1)!.timestampWrites, timestampWrites)
    assert.equal(heldPairs(rt), held)
  })
  reader.close()
})

test('a pair submitted in a round not admitted stays held: its slots hold times no reader saw', () => {
  const session = timedSession()
  const { rt, time, device } = session
  const reader = openTime(time)
  frameOf(rt, () => {
    const encoder = device.createCommandEncoder({ label: 'Trillion3D tree refit' })
    encoder.beginComputePass().end()
    const held = heldPairs(rt)
    rt.timing.outside!.admitted = false
    device.queue.submit([encoder.finish()])
    assert.equal(heldPairs(rt), held)
  })
  reader.close()
})

test('a pass opened while its round is not admitted is untimed and takes no pair', () => {
  const { f, rt, time, device } = timedSession()
  const reader = openTime(time)
  frameOf(rt, () => {
    const encoder = device.createCommandEncoder({ label: 'Trillion3D tree refit' }),
      held = heldPairs(rt)
    rt.timing.outside!.admitted = false
    encoder.beginComputePass({ label: 'late' }).end()
    assert.equal(f.passDescriptors.at(-1)!.timestampWrites, undefined)
    assert.equal(heldPairs(rt), held)
    rt.timing.outside!.admitted = true
    device.queue.submit([encoder.finish()])
    assert.equal(rt.timing.outside!.whole, false, 'read whole or not at all: the round given up')
  })
  reader.close()
})

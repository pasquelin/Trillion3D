// The ring the mesh fields' requests come back through (`streaming.ts`) holds what its bound asks
// from the first frame that streams, whenever the device answers: a ring made one buffer a take,
// as many as reads were in flight at once, held 32764 bytes in a world whose reads landed between
// its frames and 131056 in one whose frames ran ahead of them — two worlds of one scene weighed
// apart by the device's pace (the mode-off proof of `reference-capture.gpu.ts`). Red before: 32764
// against 131056.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import type { WorldFieldSettings } from '../../../../sdk-core/src/contracts/worldFieldOptions.ts'
import { NO_GATE } from '../deferred/compileLedger.ts'
import { sceneLayoutEntries } from './sceneBindings.ts'
import { createStreaming, streamingStagesOf } from './streaming.ts'

const LABEL = 'Trillion3D mesh field answers'
const settings = {
  worldFieldClipmaps: 4,
  worldFieldViewDistance: 1,
  worldFieldClipmapExponent: 2,
  meshFieldForceMips: 0,
} as WorldFieldSettings
const settled = () => new Promise((resolve) => setImmediate(resolve))

/** The bytes of the answers' ring after `frames` frames of one placement, each frame's reads
 *  landed before the next where `landed`, else every frame drawn ahead of them. */
async function answerBytes(frames: number, landed: boolean, objects = 1) {
  const { device, buffers, destroyed } = fakeDevice()
  const scene = device.createBindGroupLayout({ entries: sceneLayoutEntries() })
  await streamingStagesOf(device, scene).stages.prepare()
  const streaming = createStreaming(device, scene)
  const group = {} as GPUBindGroup
  const inputs = { origin: [0, 0, 0], settings, assets: 1, objects, gate: NO_GATE } as const
  for (let frame = 0; frame < frames; frame++) {
    const encoder = device.createCommandEncoder()
    streaming.encode(encoder, group, inputs)
    device.queue.submit([encoder.finish()])
    streaming.submitted()
    if (landed) await settled()
  }
  await settled()
  const made = buffers.filter((b) => b.label === LABEL && !destroyed.includes(b))
  streaming.dispose()
  return made.reduce((sum, b) => sum + b.size, 0)
}

test("the answers' ring holds the same bytes whether the device answers between frames or behind them", async () => {
  const paced = await answerBytes(6, true)
  const ahead = await answerBytes(6, false)
  assert.equal(paced, ahead, 'one scene, one ledger, whatever the pace')
  assert.equal(paced, 4 * 32764, 'the bound of four request lists, no more')
})

test('a scene that places nothing streams nothing and holds no answer', async () => {
  assert.equal(await answerBytes(3, false, 0), 0)
})

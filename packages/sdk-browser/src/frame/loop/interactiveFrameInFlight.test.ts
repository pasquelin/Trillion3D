// A frame's feedback asks its GPU waits as the frame is submitted: it answers for that frame's
// work and reads, never for a frame the loop draws while it is in flight.
import test from 'node:test'
import assert from 'node:assert/strict'
import { pendingWebgpuFrame } from './interactiveFrame.ts'
import { settledRt } from './hold.fixture.ts'
import { preparedAhead } from './framePipelines.fixture.ts'
import { gatedDevice } from '../../lighting/deferred/gatedDevice.fixture.ts'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'

installGpuGlobals()

/** Waits the test settles by hand, one per call, in the order they were asked. */
function gates() {
  const open: (() => void)[] = []
  return {
    open,
    ask: () => new Promise<void>((done) => open.push(done)),
  }
}

/** A settled engine whose queue, cut readbacks and texture feedback each answer when the test says,
 *  on a device past prepare (`preparedAhead`), its compiles counted (`compiled`). */
async function engine() {
  const rt = settledRt(),
    gpu = gatedDevice(),
    work = gates(),
    reads = gates(),
    textures = gates()
  Object.assign(gpu.device.queue, { onSubmittedWorkDone: work.ask })
  Object.assign(rt.gpu, { device: gpu.device })
  Object.assign(rt.run, { gpuSelection: { flush: async () => (await reads.ask(), null) } })
  // The decode and the bins' stages made: the frame entry asks none again (`askVisibleStages`).
  Object.assign(rt.vis, {
    textures: { settled: textures.ask },
    gpuDecode: {},
    binStages: { layerSlots: undefined },
    clusterMeasure: { ask() {} },
  })
  await preparedAhead({ rt, land: gpu.land })
  return { rt, work, reads, textures, compiled: gpu.compiled }
}

test('each frame asks its GPU work, cut reads and texture feedback at its submit', async () => {
  const { rt, work, reads, textures } = await engine()
  const first = pendingWebgpuFrame(rt)
  assert.equal(work.open.length, 1, 'the queue is asked before the call returns')
  assert.equal(reads.open.length, 1, 'the cut reads too')
  assert.equal(textures.open.length, 1, 'and the texture feedback')
  // The next frame is drawn and submitted while the first is in flight.
  const second = pendingWebgpuFrame(rt)
  for (const wait of [work, reads, textures]) wait.open[0]()
  assert.equal(await first, true, "the first frame's feedback lands on its own work alone")
  for (const wait of [work, reads, textures]) wait.open[1]()
  assert.equal(await second, true)
})

test('a held frame asks the GPU nothing', async () => {
  const { rt, work, compiled } = await engine()
  const made = { ...compiled }
  rt.run.frameHeld = true
  assert.equal(await pendingWebgpuFrame(rt), false)
  assert.equal(work.open.length, 0)
  assert.deepEqual(compiled, made, 'nor a compile')
})

// The main image's sampling is the render-scale controller's: every instrument closed, its timer
// samples exactly the images develop's sampled, and a reader opened never takes a sample the
// controller needs — the controller consumes the same samples, the reader's own beside them.
import test from 'node:test'
import assert from 'node:assert/strict'
import { frameOf, sampledImage, timedSession } from './imageTimer.fixture.ts'
import { openTime } from '../window.ts'
import { installGpuGlobals } from '../../../../../../tests/kit/fakeDevice/globals.ts'

installGpuGlobals()

/**
 * Frame by frame: `S` an image the controller measures (steered), `U` one it does not (a texture
 * convergence's), `H` a frame held still (its number moves on), `A` one held on an answer (its
 * number stays); upper case, the readbacks in flight land after it, lower case, none does. Each
 * with the frames develop's own timer sampled, run on the same frames — its `admission.ts` before
 * this instrument, at its automatic render scale's cadence (1 steered, 6 not, each sample's
 * neighbour too): the oracle.
 */
const DEVELOP: Record<string, [script: string, sampled: number[]]> = {
  steered: ['SSSSssssSsssssSS', [1, 2, 3, 4, 5, 6, 10, 11, 16]],
  unsteered: ['UUUUUUUUUUUUUUUUUUUU', [1, 2, 7, 8, 13, 14, 19, 20]],
  'held stretches': ['UUUHHHHHHHHUUUUAAAUUUUUUhhhUUUU', [1, 2, 12, 13, 18, 19, 25, 26]],
  'a steering flip after a texture convergence': [
    'UUUUUUUUUSSSSSuuuuuuSSSS',
    [1, 2, 7, 8, 10, 11, 12, 13, 14, 15, 21, 22, 23, 24],
  ],
  'busy readbacks': ['uuuuuuuuuuuuUsssssSuuuuuuuuU', [1, 2, 14, 15, 20, 21]],
}

/** `script` played on a session at the automatic render scale, a reader of the frame's time open
 *  at `every` when given: the images whose samples the controller consumed, and how many the
 *  timer sampled in all. */
async function play(script: string, every?: number) {
  const session = timedSession({ auto: true })
  const { rt, time } = session
  const fed: number[] = []
  const { scale } = rt.views.main
  scale.observe = () => void fed.push(rt.timing.lastGpuPassMs!.frame)
  const run = rt.run as { frameVerdict: string }
  const reader = every === undefined ? undefined : openTime(time, { every })
  const timer = rt.timing.gpuTiming!
  for (const code of script) {
    const kind = code.toUpperCase()
    const drawn = kind === 'S' || kind === 'U'
    run.frameVerdict = drawn ? 'drawn' : kind === 'H' ? 'still' : 'heldOnAnswer'
    frameOf(rt, () => {
      if (!drawn) return
      // Its steering, as `drawFrameAt` writes it: after the frame's entry, before its image.
      scale.steered = kind === 'S'
      sampledImage(session, 20 * rt.run.frame, 20 * rt.run.frame + 3)
    })
    if (code === kind) await timer.flush()
  }
  await timer.flush()
  reader?.close()
  return { fed, sampled: timer.stats().sampledFrames }
}

for (const [name, [script, sampled]] of Object.entries(DEVELOP))
  test(`closed, the controller is fed the images develop's timer sampled: ${name}`, async () => {
    assert.deepEqual((await play(script)).fed, sampled)
  })

test('the controller hears the device’s own time before each image queued behind the one before', async () => {
  const session = timedSession({ auto: true })
  const { rt } = session
  const heard: number[] = []
  Object.assign(rt.views.main.scale, { steered: true, untimed: (ms: number) => heard.push(ms) })
  // Taken one after the other far sooner than each ran, 19.5 ms on the device, 0.5 ms apart there.
  for (let k = 1; k <= 3; k++) {
    frameOf(rt, () => sampledImage(session, 20 * k, 20 * k + 19.5, true))
    await rt.timing.gpuTiming!.flush()
  }
  assert.deepEqual(heard, [0.5, 0.5])
})

for (const [name, [script, sampled]] of Object.entries(DEVELOP))
  test(`a reader at every image takes no sample the controller needs: ${name}`, async () => {
    const closed = await play(script),
      read = await play(script, 1)
    assert.deepEqual(read.fed, sampled, 'the controller consumes its own samples alone')
    assert.ok(read.sampled >= closed.sampled, "the reader's samples beside the controller's")
    if (script.includes('U')) assert.ok(read.sampled > closed.sampled, 'a reader asks more')
  })

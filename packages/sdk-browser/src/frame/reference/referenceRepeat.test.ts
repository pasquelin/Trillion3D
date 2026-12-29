// A reference drawn twice takes the same path (#1573): every frame it draws sends readbacks home —
// the exposure meter's, the texture feedback's, the surface atlas's requests, the probes' — whose
// answers the next frames read. The machine's load decides when each lands, so a frame that drew
// without waiting for them read some answers on one drawing and not on another. The capture waits,
// after each frame and each settle, for every readback sent to land (`ReferenceStand.landed`): the
// frames then read the same answers whatever the order and the time they came home in.
import test from 'node:test'
import assert from 'node:assert/strict'
import { referenceCapture, type ReferenceMetrics } from './referenceCapture.ts'
import { referenceOptions } from './referenceMode.ts'
import type { SampleOffset } from './referenceStand.ts'

const MODE = referenceOptions({
  manifestUrl: 'm.json',
  reference: { factor: 2, holdFrames: 20 },
}).reference!

/** One turn of the event loop, where a readback's answer may land. */
const turn = () => new Promise<void>((resolve) => setImmediate(resolve))

/**
 * A session whose every frame sends one readback home, landing `delay(n)` turns of the event loop
 * after it is sent (`n` its number): a machine loaded or idle. A frame reads the answers landed
 * when it is drawn, and its state is how many it read; the view holds once it drew 4 frames. The
 * settle lets one turn go by, as the engine's flush waits for its own work, not the readbacks. The
 * stand's `landed` waits for every readback sent. Returns what each frame read, in order.
 */
async function drawing(delay: (n: number) => number) {
  const read: number[] = []
  const flying = new Set<Promise<void>>()
  let sent = 0,
    home = 0,
    frames = 0,
    sampling = false
  const send = () => {
    const n = sent++
    const landing = (async () => {
      for (let k = 0; k < delay(n); k++) await turn()
      home++
    })()
    flying.add(landing)
    void landing.then(() => flying.delete(landing))
  }
  const metrics = (): ReferenceMetrics =>
    sampling
      ? { frameVerdict: 'drawn', frameHeld: false, drawnBecause: 'forced' }
      : frames >= 4
        ? { frameVerdict: 'still', frameHeld: true, drawnBecause: null }
        : { frameVerdict: 'drawn', frameHeld: false, drawnBecause: 'texturesPending' }
  const inputs = {
    render() {
      frames++
      read.push(home)
      send()
    },
    metrics: () => ({ renderWidth: 1, renderHeight: 1, ...metrics() }),
    read: async () => new Uint8Array(4),
    settle: turn,
    stand: () => ({
      settleExposure() {},
      landed: async () => {
        while (flying.size) await Promise.all(flying)
      },
      beginSamples: async () => void (sampling = true),
      sample(_offset: SampleOffset) {},
      sampleDrawn() {},
      release: () => void (sampling = false),
    }),
    now: () => 0,
  }
  await referenceCapture(MODE, inputs)()
  return read
}

test('a reference drawn on an idle machine and on a loaded one reads the same answers at each frame', async () => {
  const idle = await drawing(() => 0)
  const loaded = await drawing((n) => 1 + (n % 3))
  assert.deepEqual(loaded, idle)
})

test('the answers that land out of the order they were sent in are read alike', async () => {
  const inOrder = await drawing(() => 1)
  const reversed = await drawing((n) => 6 - (n % 6))
  assert.deepEqual(reversed, inOrder)
})

/** A session whose view holds at its second frame and whose readbacks land only while `lands()`
 *  says so: never once it says no. The clock is the wall's. Returns the capture, and the stops each
 *  wait for the readbacks was handed (`ReferenceStand.landed`). */
function stuck(lands: (sampling: boolean) => boolean, holdSeconds = 0.05, samplesSeconds = 0.05) {
  let frames = 0,
    sampling = false
  const stops: { readonly aborted: boolean }[] = []
  const mode = referenceOptions({
    manifestUrl: 'm.json',
    reference: { factor: 2, holdFrames: 20, holdSeconds, samplesSeconds },
  }).reference!
  const inputs = {
    render: () => void frames++,
    metrics: (): ReferenceMetrics =>
      sampling
        ? { frameVerdict: 'drawn', frameHeld: false, drawnBecause: 'forced' }
        : frames >= 2
          ? { frameVerdict: 'still', frameHeld: true, drawnBecause: null }
          : { frameVerdict: 'drawn', frameHeld: false, drawnBecause: 'texturesPending' },
    read: async () => new Uint8Array(4),
    settle: turn,
    stand: () => ({
      settleExposure() {},
      landed: (stop: { readonly aborted: boolean }) => {
        stops.push(stop)
        return lands(sampling) ? Promise.resolve() : new Promise<void>(() => {})
      },
      beginSamples: async () => void (sampling = true),
      sample(_offset: SampleOffset) {},
      sampleDrawn() {},
      release: () => void (sampling = false),
    }),
    now: () => performance.now(),
  }
  return { capture: referenceCapture(mode, inputs)(), stops }
}

type Refusal = { code?: string; details?: Record<string, unknown> }

test('readbacks that never land refuse the capture by name at the bound of the hold or of the samples, their waits stopped', async () => {
  const hold = stuck(() => false)
  await assert.rejects(hold.capture, (error: Refusal) => {
    const { frames, seconds, reason, verdict } = error.details ?? {}
    assert.equal(error.code, 'REFERENCE_NOT_HELD')
    assert.deepEqual(
      { frames, reason, verdict },
      {
        frames: 1,
        reason: 'readbacksPending',
        verdict: 'drawn',
      },
    )
    // A timer counts whole milliseconds: it may ring within one of its time by the finer clock.
    assert.ok(typeof seconds === 'number' && seconds > 0.049, `the time gone, ${seconds} s`)
    return true
  })
  const samples = stuck((sampling) => !sampling)
  await assert.rejects(
    samples.capture,
    (error: Refusal) =>
      error.code === 'REFERENCE_SAMPLE_NOT_DRAWN' &&
      error.details?.sample === 0 &&
      error.details.bound === 0.05,
  )
  for (const { stops } of [hold, samples]) {
    assert.ok(stops.length > 0)
    assert.ok(
      stops.every((stop) => stop?.aborted === true),
      'no wait goes on past its capture',
    )
  }
})

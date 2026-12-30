import test from 'node:test'
import assert from 'node:assert/strict'
import { referenceCapture, refusedWhileDrawing, type ReferenceMetrics } from './referenceCapture.ts'
import { referenceOptions, type ReferenceOptions } from './referenceMode.ts'
import { sampleOffsets } from './referenceSamples.ts'
import type { SampleOffset } from './referenceStand.ts'
import { HELD_FRAME_VERDICTS } from '../../../../sdk-core/src/contracts/metrics.ts'

const modeOf = (asked: Exclude<ReferenceOptions, boolean> = {}) =>
  referenceOptions({ manifestUrl: 'm.json', reference: { factor: 2, holdFrames: 5, ...asked } })
    .reference!

/**
 * A session drawing a 4 × 1 image of an edge at x = 2.3, lit to its right, as the engine stands
 * its main view (`ReferenceStand`): what it was asked, in order. A sample's frame sums its light as
 * the lent mean does (`ViewOverrides.mean`), and the image read shows their mean. Its view holds once `converge`
 * frames were drawn; `more` changes what a frame reports, from the frame's number and whether the
 * samples began. Each wall-clock read is `msPerRead` later than the one before.
 */
function session(
  converge = 1,
  more: (frame: number, sampling: boolean) => Partial<ReferenceMetrics> = () => ({}),
  msPerRead = 0,
) {
  const log: string[] = []
  let frame = 0,
    clock = 0,
    sampling = false,
    offset: SampleOffset | null = null
  const offsets: SampleOffset[] = [],
    summed = [0, 0, 0, 0],
    count = [0]
  const metrics = (): ReferenceMetrics => {
    const quiet = frame >= converge
    const base: ReferenceMetrics = sampling
      ? { frameVerdict: 'drawn', frameHeld: false, drawnBecause: 'forced' }
      : quiet
        ? { frameVerdict: 'still', frameHeld: true, drawnBecause: null }
        : { frameVerdict: 'drawn', frameHeld: false, drawnBecause: 'texturesPending' }
    return { renderWidth: 4, renderHeight: 1, ...base, ...more(frame, sampling) }
  }
  const inputs = {
    render() {
      frame++
      log.push(sampling ? 'sample frame' : 'hold frame')
      // Every image drawn is summed, one withheld from the screen too: a held frame draws none.
      if (!sampling || HELD_FRAME_VERDICTS.has(metrics().frameVerdict!)) return
      const shift = offset ? offset.x : 0
      for (let x = 0; x < 4; x++) summed[x]! += x + 0.5 + shift >= 2.3 ? 1 : 0
      count[0]!++
    },
    metrics,
    async read() {
      const rgba = new Uint8Array(16)
      for (let x = 0; x < 4; x++)
        rgba.fill(Math.round((255 * summed[x]!) / count[0]!), x * 4, x * 4 + 3)
      for (let x = 0; x < 4; x++) rgba[x * 4 + 3] = 255
      log.push('read')
      return rgba
    },
    settle: async () => void log.push('settle'),
    stand: () => (
      log.push('stand'),
      {
        settleExposure: () => void log.push('exposure jumps'),
        landed: async () => {},
        beginSamples: async () => void ((sampling = true), log.push('samples')),
        sample(next: SampleOffset) {
          offset = next
          offsets.push(next)
        },
        sampleDrawn() {},
        release: () => void ((sampling = false), (offset = null), log.push('release')),
      }
    ),
    now: () => (clock += msPerRead),
  }
  return { inputs, log, offsets, frames: () => frame }
}

test('a capture holds the view, the exposure jumping at each frame, then draws one new image a sample, their light summed, and reads the last one’s image', async () => {
  const reference = modeOf()
  const { inputs, log, offsets, frames } = session(3)
  const image = await referenceCapture(reference, inputs)()
  assert.deepEqual(
    log.slice(0, 13),
    [
      ...['stand', 'exposure jumps', 'hold frame', 'settle', 'exposure jumps', 'hold frame'],
      ...['settle', 'exposure jumps', 'hold frame', 'settle', 'exposure jumps', 'hold frame'],
      'samples',
    ],
    'held at the third frame and still at the next, the exposure settled before each, then the samples',
  )
  assert.equal(frames(), 4 + 4, 'four to hold, a new frame for each of the four samples')
  assert.deepEqual(offsets, sampleOffsets(2), 'each sample at its offset, in the net’s order')
  assert.deepEqual(
    log.slice(-2),
    ['read', 'release'],
    'one read, the last sample shown, then the view given back',
  )
  assert.deepEqual(reference.mode.last, { holdFrames: 4, holdSeconds: 0, width: 4, height: 1 })
  // The pixel at x 2 covers the edge at 2.3: two of its four samples lit.
  const lit = (x: number) => image[x * 4]
  assert.deepEqual([lit(0), lit(1), lit(3)], [0, 0, 255])
  assert.ok(lit(2) > 0 && lit(2) < 255)
})

test('two captures of one still view are the same image, their offsets in the same order', async () => {
  const { inputs, offsets } = session()
  const capture = referenceCapture(modeOf({ factor: 4 }), inputs)
  assert.deepEqual(await capture(), await capture())
  assert.deepEqual(offsets.slice(0, 16), offsets.slice(16))
})

test('a frame drawn only for a clock that stands holds the view; a frame drawn for work that ends does not', async () => {
  // A reader that draws a still view forces every frame (`forced`): the hold's image all the same.
  const forced = session(99, (frame) => (frame >= 2 ? { drawnBecause: 'forced' } : {}))
  await referenceCapture(modeOf(), forced.inputs)()
  assert.equal(forced.frames(), 3 + 4)
  // Mutant, either way the view holds: a view beside still awaited for its light not waited for, red.
  for (const drawnBecause of ['forced', null] as const) {
    const beside = session(1, (frame) => ({ drawnBecause, besideAwaited: frame < 3 }))
    await referenceCapture(modeOf(), beside.inputs)()
    assert.equal(beside.frames(), 4 + 4, `${drawnBecause}: held once none is awaited beside`)
  }
  const loading = session(99)
  await assert.rejects(referenceCapture(modeOf(), loading.inputs)(), {
    code: 'REFERENCE_NOT_HELD',
    details: { frames: 5, seconds: 0, reason: 'texturesPending', verdict: 'drawn' },
  })
  assert.equal(loading.frames(), 5, 'bounded in frames')
})

test('a view held till the answers of its own frame ask it drawn again is not held yet', async () => {
  // Mutant: the first frame held ends the hold, red: the samples begin on a light still tracing (#1573).
  const reopened = session(99, (frame) => ({
    drawnBecause: frame === 2 || frame >= 4 ? 'forced' : 'bounceProbes',
  }))
  await referenceCapture(modeOf(), reopened.inputs)()
  assert.equal(reopened.frames(), 5 + 4, 'held at the fourth frame and still at the fifth')
})

test('the hold is bounded in seconds too, and the refusal names the reason the view was still drawn for', async () => {
  const slow = session(99, () => ({}), 400)
  await assert.rejects(
    referenceCapture(modeOf({ holdFrames: 99, holdSeconds: 1 }), slow.inputs)(),
    {
      code: 'REFERENCE_NOT_HELD',
      details: { frames: 3, seconds: 1.6, reason: 'texturesPending', verdict: 'drawn' },
    },
  )
  assert.equal(slow.log.at(-1), 'release')
})

test('shadows drawn coarser than asked are waited for while the view converges, refused once it holds or the hold is over', async () => {
  for (const bias of [null, undefined, 0])
    await assert.doesNotReject(
      referenceCapture(modeOf(), session(1, () => ({ shadowResolutionBias: bias })).inputs)(),
    )
  // Coarse while converging only: waited for.
  const falls = session(3, (frame) => ({ shadowResolutionBias: frame < 3 ? 1 : 0 }))
  await referenceCapture(modeOf(), falls.inputs)()
  for (const bias of [1, 0.25, 2 ** -126])
    await assert.rejects(
      referenceCapture(modeOf(), session(1, () => ({ shadowResolutionBias: bias })).inputs)(),
      { code: 'REFERENCE_SHADOWS_REDUCED', details: { shadowResolutionBias: bias } },
    )
  const never = session(99, () => ({ shadowResolutionBias: 2 }))
  await assert.rejects(referenceCapture(modeOf(), never.inputs)(), {
    code: 'REFERENCE_SHADOWS_REDUCED',
  })
  // Coarse while the samples draw.
  const samples = session(1, (_, sampling) => ({ shadowResolutionBias: sampling ? 1 : 0 }))
  await assert.rejects(referenceCapture(modeOf(), samples.inputs)(), {
    code: 'REFERENCE_SHADOWS_REDUCED',
  })
})

test('a sample frame that drew no image is waited for and never counted; one that never draws refuses the capture by name', async () => {
  // Every other sample frame held on an answer the device owes.
  const held = session(1, (frame, sampling) =>
    sampling && frame % 2 ? { frameVerdict: 'heldOnAnswer', frameHeld: false } : {},
  )
  await referenceCapture(modeOf(), held.inputs)()
  const reads = held.log.filter((entry) => entry === 'read').length
  assert.equal(reads, 1, 'one read, after the last sample')
  assert.ok(held.frames() > 1 + 4, 'the held frames drawn again')
  const never = session(1, (_, sampling) =>
    sampling ? { frameVerdict: 'targetsAwaited', frameHeld: false } : {},
  )
  await assert.rejects(referenceCapture(modeOf(), never.inputs)(), {
    code: 'REFERENCE_SAMPLE_NOT_DRAWN',
    details: { sample: 0, frames: 5, verdict: 'targetsAwaited' },
  })
  assert.equal(never.log.at(-1), 'release')
})

test('a sample withheld from the screen, its light summed all the same, refuses the capture by name, never drawn again', async () => {
  const withheld = session(1, (frame, sampling) =>
    sampling && frame === 4 ? { frameVerdict: 'withheld' } : {},
  )
  await assert.rejects(referenceCapture(modeOf(), withheld.inputs)(), {
    code: 'REFERENCE_NOT_HELD',
    details: { sample: 1, reason: null, verdict: 'withheld' },
  })
  assert.equal(withheld.frames(), 4, 'no frame drawn again at the withheld sample’s offset')
  assert.equal(withheld.log.at(-1), 'release')
})

test('a canvas that changes size while the samples draw refuses the capture, the main view given back', async () => {
  const resized = session(1, (_, sampling) => (sampling ? { renderWidth: 8 } : {}))
  await assert.rejects(referenceCapture(modeOf(), resized.inputs)(), {
    code: 'REFERENCE_CANVAS_RESIZED',
  })
  assert.equal(resized.log.at(-1), 'release')
  const short = session()
  const read = short.inputs.read
  short.inputs.read = async () => (await read()).subarray(4)
  await assert.rejects(referenceCapture(modeOf(), short.inputs)(), {
    code: 'REFERENCE_CANVAS_RESIZED',
  })
})

test('a second capture asked while one draws is refused by name, and so is a capture drawn aside', async () => {
  const { inputs } = session()
  const capture = referenceCapture(modeOf(), inputs)
  const first = capture()
  assert.equal(capture.busy(), true)
  await assert.rejects(capture(), { code: 'REFERENCE_CAPTURE_BUSY' })
  await assert.rejects(
    refusedWhileDrawing(capture, async () => 'aside'),
    { code: 'REFERENCE_CAPTURE_BUSY' },
  )
  await first
  assert.equal(capture.busy(), false)
  assert.equal(await refusedWhileDrawing(capture, async () => 'aside'), 'aside')
})

test('a stand the engine refuses leaves no capture running: the next one draws', async () => {
  const { inputs } = session()
  const stand = inputs.stand
  inputs.stand = () => {
    inputs.stand = stand
    throw new Error('lost')
  }
  const capture = referenceCapture(modeOf(), inputs)
  await assert.rejects(capture(), /lost/)
  assert.equal(capture.busy(), false)
  assert.equal((await capture()).length, 16)
})

test('a size asked other than the one the view holds is refused once the view holds, before any sample', async () => {
  const wrong = session()
  await assert.rejects(referenceCapture(modeOf(), wrong.inputs)({ width: 8, height: 1 }), {
    code: 'CAPTURE_SIZE',
    details: { drawn: [4, 1], asked: [8, 1] },
  })
  assert.ok(!wrong.log.includes('sample frame'), 'no sample drawn')
  assert.equal(wrong.log.at(-1), 'release')
  const right = session()
  assert.equal((await referenceCapture(modeOf(), right.inputs)({ width: 4, height: 1 })).length, 16)
})

test('samples that run past their bound refuse the capture by name before the next sample, no image given', async () => {
  const slow = session(1, () => ({}), 1)
  await assert.rejects(referenceCapture(modeOf({ samplesSeconds: 0.003 }), slow.inputs)(), {
    code: 'REFERENCE_SAMPLE_NOT_DRAWN',
    details: { sample: 1, seconds: 0.003, bound: 0.003 },
  })
  assert.ok(!slow.log.includes('read'), 'no image read')
  assert.equal(slow.log.at(-1), 'release')
})

test('a planar mirror in the last sample’s own image refuses the capture, no image read', async () => {
  const { inputs, log } = session()
  const stand = inputs.stand
  let drawn = 0
  inputs.stand = () => {
    const stood = stand()
    stood.sampleDrawn = () => {
      if (++drawn === 4) throw new Error('REFERENCE_PLANAR_MIRROR')
    }
    return stood
  }
  await assert.rejects(referenceCapture(modeOf(), inputs)(), /REFERENCE_PLANAR_MIRROR/)
  assert.equal(drawn, 4, 'each sample’s frame checked, the last one’s too')
  assert.ok(!log.includes('read'), 'no image read')
})

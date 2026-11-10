import test from 'node:test'
import assert from 'node:assert/strict'
import type { ViewTile } from '../../camera/engineCamera.ts'
import {
  referenceCapture,
  type ReferenceInputs,
  type ReferenceMetrics,
} from './referenceCapture.ts'
import { referenceOptions, type ReferenceMode } from './referenceMode.ts'

const modeOf = (factor = 2, holdFrames = 5): ReferenceMode =>
  referenceOptions({ manifestUrl: 'm.json', reference: { factor, holdFrames } }).reference!

/** A session drawing a 4 × 1 image of an edge at x = 2.3: lit to its right. A frame is held once
 *  `converge` frames were drawn; `more` changes what a frame reports. */
function session(converge = 1, more: (frame: number) => Partial<ReferenceMetrics> = () => ({})) {
  const log: string[] = []
  let frame = 0,
    tile: ViewTile | null = null
  const inputs: ReferenceInputs = {
    render: () => void frame++,
    metrics: () => ({
      renderWidth: 4,
      renderHeight: 1,
      frameHeld: frame >= converge && tile === null,
      frameVerdict: frame >= converge && tile === null ? 'still' : 'drawn',
      ...more(frame),
    }),
    async read() {
      const shift = tile ? tile.offsetX * 2 : 0
      const rgba = new Uint8Array(16)
      for (let x = 0; x < 4; x++) rgba.fill(x + 0.5 + shift >= 2.3 ? 255 : 0, x * 4, x * 4 + 3)
      for (let x = 0; x < 4; x++) rgba[x * 4 + 3] = 255
      return rgba
    },
    settle: async () => void log.push('settle'),
    setTile(next) {
      tile = next
      log.push(next ? 'tile' : 'whole')
    },
    fix: () => void log.push('fix'),
  }
  return { inputs, log, frames: () => frame }
}

test('a capture holds the view, then draws one frame a sample and accumulates them in linear light', async () => {
  const mode = modeOf(2)
  const { inputs, log, frames } = session(3)
  const image = await referenceCapture(mode, inputs)()
  assert.equal(log[0], 'fix', 'the scale and the temporal pass are the mode’s first')
  assert.equal(log.filter((entry) => entry === 'settle').length, 2, 'it waits between held tries')
  assert.equal(frames(), 3 + 4, 'three to hold, four samples')
  assert.deepEqual(mode.last, { holdFrames: 3, samples: 4 })
  assert.equal(log.at(-1), 'whole', 'the view is whole again')
  // The pixel at x 2 covers the edge at 2.3: the samples at 2.25 and 2.75 of its cells, half lit.
  const lit = (x: number) => image[x * 4]
  assert.deepEqual([lit(0), lit(1), lit(3)], [0, 0, 255])
  assert.ok(lit(2) > 0 && lit(2) < 255)
})

test('two captures of one still scene are the same image', async () => {
  const mode = modeOf(4)
  const { inputs } = session()
  const capture = referenceCapture(mode, inputs)
  assert.deepEqual(await capture(), await capture())
})

test('a view that does not hold within the limit refuses the capture by name', async () => {
  const { inputs, frames } = session(99)
  await assert.rejects(referenceCapture(modeOf(2, 5), inputs)(), {
    code: 'REFERENCE_NOT_HELD',
    details: { frames: 5, verdict: 'drawn' },
  })
  assert.equal(frames(), 5)
})

test('shadows drawn coarser than asked refuse the capture, read at each frame', async () => {
  for (const bias of [null, undefined, 0])
    await assert.doesNotReject(
      referenceCapture(modeOf(), session(1, () => ({ shadowResolutionBias: bias })).inputs)(),
    )
  for (const bias of [1, 3, 0.25, 2 ** -126])
    await assert.rejects(
      referenceCapture(modeOf(), session(1, () => ({ shadowResolutionBias: bias })).inputs)(),
      { code: 'REFERENCE_SHADOWS_REDUCED', details: { shadowResolutionBias: bias } },
    )
  // Coarse only after the hold, while the samples draw.
  await assert.rejects(
    referenceCapture(
      modeOf(),
      session(1, (frame) => ({ shadowResolutionBias: frame > 2 ? 1 : 0 })).inputs,
    )(),
    { code: 'REFERENCE_SHADOWS_REDUCED' },
  )
})

test('a canvas that changes size while the samples draw refuses the capture, the view put back whole', async () => {
  const resized = session(1, (frame) => (frame > 2 ? { renderWidth: 8 } : {}))
  await assert.rejects(referenceCapture(modeOf(), resized.inputs)(), {
    code: 'REFERENCE_CANVAS_RESIZED',
  })
  assert.equal(resized.log.at(-1), 'whole')
  const short = session()
  const read = short.inputs.read
  short.inputs.read = async () => (await read()).subarray(4)
  await assert.rejects(referenceCapture(modeOf(), short.inputs)(), {
    code: 'REFERENCE_CANVAS_RESIZED',
  })
})

// A pixel whose history restarts or is rejected whole holds the image's upscale — its render texel's
// sample spread over the display pixels with its neighbours' — and no sample of its own (#1598): it
// counts no validity, so the next image takes the upscale anew wherever no sample of it lands.
// Counted as a sample's worth, as the reference counts it, the fill was refined by the next image:
// at half the display's side the image weighs there only at the display pixel its sample lands on,
// and every other one kept the fill — the colour of a car on the kerb it had just uncovered, the
// kerb's lines blurred into its face —, a checker until the jitter had visited each pixel. A history
// the analysis keeps is refined as before. The update runs in JavaScript from the shipped text
// (`stillView.fixture.ts`): the image of the reset, then one the analysis keeps.
// Mutants, each red here: the validity counted on a reset (the `select` taken out): the next image
// keeps the fill; counted on a restart alone (`restarts||!pastRead` → `!pastRead`): a disoccluded
// pixel keeps it; on a rejection alone (→ `restarts`): a pixel rejected whole keeps it; counted on no
// image (the condition → `true`): a kept history counts no sample.
import test from 'node:test'
import assert from 'node:assert/strict'
import { REPROJECT_BITS } from './reprojectWgsl.ts'
import { reprojectionWord, runImages, type StillRun, type Texel } from './stillView.fixture.ts'

/** The car beside the kerb it uncovers, and the kerb in its shadow. */
const CAR: Texel = [0.9, 0.75, 0.1, 1],
  KERB: Texel = [0.05, 0.05, 0.06, 1]
/** The analysis keeping the history whole, its clamp lifted. */
const AGREES: Texel = [1, 1, 0, 0]
/** The history twice the render grid a side, 16 × 8 over 8 × 4; a row of its pixels. */
const VIEW = {
  history: [16, 8],
  render: [8, 4],
  pixels: Array.from({ length: 8 }, (_, i) => [4 + i, 3] as const),
} as const

/** The resets: a history the analysis rejects whole, and one disoccluded where the analysis, read
 *  between grid texels, keeps half of it. */
const RESETS: Record<string, Partial<StillRun>> = {
  'rejected whole': { words: [0, 0, 1, 0] },
  disoccluded: { words: [0.5, 0, 1, 0], word: reprojectionWord(1, REPROJECT_BITS.disoccluded) },
}

/** The image of `reset` over a car whose whole history it held, then the image after it, the kerb
 *  in its place, the analysis keeping the history: what each stored. */
function afterReset(reset: Partial<StillRun>) {
  const whole = { ...VIEW, colour: CAR, validity: 1, images: 1 }
  const first = runImages({ ...whole, scene: () => CAR, words: AGREES, ...reset })
  const next = runImages({ ...whole, scene: () => KERB, words: AGREES, from: first.last, first: 1 })
  return { first, next }
}

test('a pixel whose history restarts or is rejected whole counts no sample, and the next image holds the upscale wherever no sample lands', () => {
  for (const [name, reset] of Object.entries(RESETS)) {
    const { first, next } = afterReset(reset)
    assert.ok(first.validities[0].every((v) => v === 0), `${name}: ${first.validities[0]} counted`)
    next.colours[0].forEach((c, p) => {
      for (let k = 0; k < 3; k++)
        assert.ok(Math.abs(c[k] - KERB[k]) < 0.002, `${name}, pixel ${p}: ${c} for the kerb`)
    })
  }
})

test('a history the analysis keeps is refined as before: the pixels no sample reaches keep it, and it counts', () => {
  const kept = runImages({
    ...VIEW,
    scene: () => KERB,
    words: AGREES,
    colour: CAR,
    validity: 1,
    images: 1,
  })
  assert.ok(kept.colours[0].some((c) => c[0] > KERB[0] + 0.1), 'the car kept where no sample lands')
  assert.ok(kept.validities[0].every((v) => v > 0), `validities ${kept.validities[0]}`)
})

// Stones under water that ripples, a display twice the image's side, a camera that stands (#1774): each ripple bends the eye's ray
// anew and slides the bed across the image. A history that follows the water's surface keeps the bed's edges where they were under
// some of the display's pixels, and shows them where they are under others: dots. Along the vectors the water's pass writes
// (`waterBedMotionWgsl.ts`) it follows the bed. The temporal pass's texts are run as shipped (`slidingBed.fixture.ts`).
// Mutants, each red here: the bed's slide left out of the vector, taken the other way, or of a bed half as deep.
import test from 'node:test'
import assert from 'node:assert/strict'
import { maxOf } from '../../../../../math/src/sequence/lists.ts'
import { dotsOf, slidingBed, strayOf } from '../../../post/taa/slidingBed.fixture.ts'
import { type BedView, bedMotion, IOR, pixelShowing } from './waterBedMotion.fixture.ts'

const DEPTH = 0.5
/** The images a ripple lasts, those run, and those the history has to fill in before it is read. */
const PERIOD = 40
const IMAGES = 80
const SETTLED = 40
/** The most a ripple leans the surface by: about a quarter of a render texel's slide an image at the most. */
const LEAN = 0.1
const TEXEL = [16, 16]
const CENTRE = [16.5, 16.5]

/** The view of the image `n`: straight down, narrow enough that the bed slides alike over it. */
const viewAt = (n: number): BedView => ({
  eye: [0, 2, 0],
  pitch: Math.PI / 2,
  zoom: 20,
  normal: [LEAN * Math.sin((2 * Math.PI * n) / PERIOD), 1, 0],
})

/** Where the image `n` draws the bed's point that lies straight under its centre's. */
const slidAt = (n: number) => pixelShowing(viewAt(n), [0, -DEPTH, 0], CENTRE, DEPTH, IOR)[0]!
const slides = Array.from({ length: IMAGES }, (_, n) => slidAt(n) - slidAt(0))
const run = (vectorAt: (n: number) => number) =>
  slidingBed(slides.map((slid, n) => ({ slid, vector: n ? vectorAt(n) : 0 }))).slice(SETTLED)

test('the history of a bed under rippled water follows the bed: no dots where it slides', () => {
  const fastest = maxOf(slides.slice(1).map((s, n) => Math.abs(s - slides[n]!)))
  assert.ok(fastest > 0.2 && fastest < 0.3, `a quarter of a texel an image: ${fastest}`)
  const surface = run(() => 0)
  const bed = run(
    (n) => bedMotion(viewAt(n), viewAt(n - 1), TEXEL, { depth: DEPTH })?.pixels[0] ?? 0,
  )
  const [before, after] = [dotsOf(surface), dotsOf(bed)]
  assert.ok(before > 100, `along the surface's vectors the image is dotted: ${before}`)
  assert.ok(after <= before / 10, `along the bed's it is not: ${after} of ${before}`)
  assert.ok(strayOf(bed) < strayOf(surface) / 2, `nor blurred: ${strayOf(bed)} levels`)
})

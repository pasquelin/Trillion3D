// The exposure's update (`ADAPT_WGSL`, `modules/autoExposure/meterWgsl.ts`) on the browser's GPU:
// the mean of the histogram's logarithms between the darkest and the brightest shares is the one
// the program run in JavaScript reads (`update`, `meter.fixture.ts`). Chrome 153 on Apple's Metal
// once read each bucket's place 48 buckets too high in that loop, where the place was multiplied
// by the bucket's weight trimmed of the shares left out: every view metered at the top of the
// range, an exposure of 2^-19, a black image where a fixed exposure showed the street (#1677).
// Dawn in Node computes it right: only Chrome shows it.
//
//   node bench/dawn/proofs.ts --chrome tests/gpu/post/exposure-mean.chrome.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { inChrome } from '../../kit/device/onChrome.ts'
import type { run } from './exposureMeanPage.ts'
import { ADAPT_WGSL } from '../../../packages/sdk-browser/src/modules/autoExposure/meterWgsl.ts'
import { METER_WORDS } from '../../../packages/sdk-browser/src/post/exposure/meterLayout.ts'
import { EXPOSURE_CURVE_SAMPLES } from '../../../packages/sdk-core/src/contracts/exposureCurve.ts'
import {
  NO_CURVE,
  settingsOf,
  startingExposure,
  uniformOf,
  update,
  within,
} from '../../../packages/sdk-browser/src/modules/autoExposure/meter.fixture.ts'

const PAGE = resolve(import.meta.dirname, 'exposureMeanPage.ts')

/** Histograms as a view's measure left them, `[bucket, carry, low word]`: a street at noon in two
 *  buckets (the measure of `long-district` that went black), and one spread from dark to bright. */
const HISTOGRAMS: Record<string, readonly (readonly [number, number, number])[]> = {
  'two buckets': [
    [13, 6, 57791424],
    [14, 9, 3465423936],
  ],
  spread: [
    [7, 0, 224490],
    [8, 0, 53829779],
    [9, 0, 358049883],
    [10, 2, 947766438],
    [11, 5, 1533618780],
    [12, 4, 3764047479],
    [13, 2, 1856585069],
    [14, 0, 2837747670],
    [15, 0, 710141183],
    [16, 0, 51031785],
    [17, 0, 50068],
    [40, 1, 0],
    [55, 0, 99999999],
  ],
}

const wordsOf = (buckets: (typeof HISTOGRAMS)[string]) => {
  const words = new Array<number>(METER_WORDS).fill(0)
  for (const [bucket, carry, low] of buckets) {
    words[2 * bucket] = low
    words[2 * bucket + 1] = carry
  }
  return words
}

// The compensation's table, then the two contrast curves': none set.
const curve = Array.from(
  { length: 3 * EXPOSURE_CURVE_SAMPLES },
  (_, k) => NO_CURVE[k % EXPOSURE_CURVE_SAMPLES]!,
)

for (const [name, buckets] of Object.entries(HISTOGRAMS)) {
  test(
    `the update reads the mean of a histogram where its weights lie: ${name}`,
    { timeout: 120_000 },
    async () => {
      const uniform = uniformOf(settingsOf(), { size: [960, 540], jumps: true })
      const histogram = wordsOf(buckets)
      // The update in JavaScript: the truth, the same text read as WGSL says.
      const [[next, asked, mean]] = update(uniform, histogram, startingExposure())
      assert.ok(mean! < 1, `the truth meters a dark street, not ${mean}`)
      const { values, errors, gpu } = await inChrome<Awaited<ReturnType<typeof run>>>(PAGE, 'run', {
        code: ADAPT_WGSL,
        uniform: [...uniform.words],
        histogram,
        curve,
      })
      assert.deepEqual(errors, [], `GPU errors on ${gpu}`)
      within(values[2]!, mean!, 1e-4, `mean on ${gpu}`)
      within(values[1]!, asked!, 1e-4, `asked on ${gpu}`)
      within(values[0]!, next!, 1e-4, `exposure on ${gpu}`)
    },
  )
}

// A far occluder's shadow that nears a near occluder's edge (`penumbraWgsl.ts`): the wide penumbra of the one enters the search of
// the other, and must neither widen it at once nor smear its hard shadow over the light between the two.
import test from 'node:test'
import assert from 'node:assert/strict'
import { maxOf } from '../../../../../../math/src/sequence/lists.ts'
import { litShare, mean, penumbraOf } from './penumbra.fixture.ts'

const SIZE = 128
const MIDDLE = SIZE / 2
const PIXEL = 20 / SIZE
const COLUMNS = [62, 64, 66, 68]
/** The half widths of the two penumbras, in pixels, the near occluder's then the far one's. */
const PAIRS = [
  [3, 30],
  [1, 20],
  [8, 24],
] as const

/** The shares of the columns about the near edge as the light between the two shadows widens by a pixel at a time, and the exact ones. */
const nearing = ([near, far]: readonly [number, number]) =>
  Array.from({ length: 25 }, (_, i) => {
    const edge = MIDDLE + 20 + i
    const { at } = penumbraOf({
      share: (x) => (x < MIDDLE || x >= edge ? 0 : 1),
      distance: (x) => (x < MIDDLE ? near * PIXEL : x >= edge ? far * PIXEL : -0.1) / 0.1,
      size: SIZE,
    })
    return COLUMNS.map((x) => {
      const exact = litShare(x + 0.5 - MIDDLE, near) - (1 - litShare(edge - x - 0.5, far))
      return { share: 255 * at(x, 66), exact: 255 * Math.max(0, exact) }
    })
  })

for (const pair of PAIRS)
  test(`penumbras of ${pair.join(' and ')} pixels: the far shadow a pixel nearer steps no share of the near edge by 25 255ths`, () => {
    const shares = nearing(pair)
    const steps = shares
      .slice(1)
      .flatMap((row, i) => row.map(({ share }, j) => Math.abs(share - shares[i]![j]!.share)))
    assert.ok(maxOf(steps) < 25, `${maxOf(steps)}`)
    // Nor is the near shadow smeared over the light between the two.
    const errors = shares.flatMap((row) => row.map(({ share, exact }) => Math.abs(share - exact)))
    assert.ok(mean(errors) < 25, `${mean(errors)} from the exact shares`)
  })

// The near occluder's penumbra comes to a pixel the far one's holds: the search takes it in by its rim, not at once.
test('a near occluder’s penumbra that comes to a pixel as it widens steps no share by 15 255ths', () => {
  const steps: number[] = []
  let last = NaN
  for (let near = 4.7; near <= 6.2; near += 0.15) {
    const { at } = penumbraOf({
      share: (x) => (x < MIDDLE || x >= MIDDLE + 10 ? 0 : 1),
      distance: (x) => (x < MIDDLE ? near * PIXEL : x >= MIDDLE + 10 ? 30 * PIXEL : -0.1) / 0.1,
      size: SIZE,
    })
    const share = 255 * at(MIDDLE + 3, 66)
    if (!Number.isNaN(last)) steps.push(Math.abs(share - last))
    last = share
  }
  assert.ok(maxOf(steps) < 15, `${maxOf(steps)}`)
})

test('a shadow laid with no occluder’s distance is spread as dark as it is', () => {
  // The columns from 17 are dark with no distance, as a capsule's shadow leaves them; the wall's own shadow ends at 16.
  for (const none of [-1, 0]) {
    const shares = penumbraOf({
      share: (x) => (x < 16 || x >= 17 ? 0 : 1),
      distance: (x) => (x < 16 ? 25 : none),
    }).row(17, 24)
    assert.ok(maxOf(shares) < 0.5, `${none}: ${shares}`)
  }
})

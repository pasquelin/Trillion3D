// The pixels each texture filled in the last feedback of every seat on a device's texture pages,
// summed by the residency for its bias (`residency.ts`, `mergedCoverage`): the slots in the order
// the seats first named them, seat after seat, each one's pixels summed in that order — what the
// maps it was summed into gave —, and one seat's own coverage as it is.
import test from 'node:test'
import assert from 'node:assert/strict'
import { installGpuGlobals } from '../../../../../../tests/kit/fakeDevice/globals.ts'
import { mulberry32 } from '../../../../../math/src/sequence/random.ts'
import { createFrameBudget } from '../../../geometry/integration/frameBudget.ts'
import { poolEncoding } from '../../texture/blockFormats.ts'
import { createSlotCoverage, type SlotCoverage } from '../slotCoverage.ts'
import { textureDevice } from '../textureDevice.fixture.ts'
import { createTileResidency, type Seat } from './residency.ts'

installGpuGlobals()

const lossless = { lossless: 1, rgba: 0, 'two-channel': 0, hdr: 0 }

/** A device's texture pages holding no texture, and `count` seats on them, each with a coverage
 *  of its own the test fills. */
function seated(count: number) {
  const hooks = {
    onFailure: (phase: string, error: unknown) => assert.fail(`${phase}: ${String(error)}`),
    onPictureSize() {},
    onColorChanged() {},
    filtering: () => ({ ceiling: 1, taps: false }),
  }
  const residency = createTileResidency({
    ...hooks,
    device: textureDevice().gpu,
    color: [],
    data: [],
    layers: { color: lossless, data: lossless },
    encoding: poolEncoding(undefined),
    budgetBytes: Number.MAX_SAFE_INTEGER,
    budgetMs: Infinity,
    clock: createFrameBudget(Infinity),
  })
  const coverages = Array.from({ length: count }, () => createSlotCoverage())
  for (const coverage of coverages) {
    const seat: Seat = {
      hooks,
      grow() {},
      reset() {},
      coverageOf: () => coverage,
      switched: false,
    }
    residency.join(seat)
  }
  return { residency, coverages }
}

/** The former sum, the reference: each seat's slots added to a map, in their order. */
function summedBefore(coverages: readonly SlotCoverage[]) {
  const sum = new Map<number, number>()
  for (const { named, pixels } of coverages)
    for (let i = 0; i < named.count; i++) {
      const slot = named.list[i]
      sum.set(slot, (sum.get(slot) ?? 0) + pixels[slot])
    }
  return [...sum]
}

/** Each seat's feedback read: `hits` slots among `range`, a slot named again adding its pixels. */
function fed(
  coverages: ReturnType<typeof createSlotCoverage>[],
  random: () => number,
  range: number,
) {
  for (const coverage of coverages) {
    coverage.begin()
    const hits = Math.floor(random() * 3 * range)
    for (let i = 0; i < hits; i++)
      coverage.add(Math.floor(random() * range), Math.floor(random() * 4096) / 7)
  }
}

test('seats on one device sum their slots in the order they named them, as the maps did', () => {
  const random = mulberry32(7)
  const { residency, coverages } = seated(3)
  // Fed again and again: a sum kept from image to image starts anew at each.
  for (const range of [1, 2, 5, 40, 300, 7, 0, 64]) {
    fed(coverages, random, range)
    const { named, pixels } = residency.coverageOf(residency.color)
    const now = [...named.list.subarray(0, named.count)].map((s) => [s, pixels[s]])
    assert.deepEqual(now, summedBefore(coverages), `${range} slots`)
  }
})

test('one seat is weighed by its own coverage', () => {
  const { residency, coverages } = seated(1)
  fed(coverages, mulberry32(3), 20)
  assert.equal(residency.coverageOf(residency.data), coverages[0])
})

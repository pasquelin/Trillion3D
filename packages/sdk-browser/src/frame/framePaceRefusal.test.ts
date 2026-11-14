// The pace's law read back (`framePaceLaw.ts` `refusalOf`): why the pace shows no image a refresh
// sooner, by the law's own checks in its order — never a second law beside it: where it says the
// law holds one refresh fewer, the law's own least spacing at that delay holds it (`stay`), and
// nowhere else. The boss read CPU 2.4 + GPU 14.9 = 17.3 ms > 16.67 ms on `ragdoll-wall-slide` at
// 120 Hz and took it for the cause of one image in three refreshes: the law counts a frame's CPU and
// GPU in series against the refreshes its image is shown after — three for an image every two
// refreshes, the next frame begun while this one's GPU runs —, where 17.3 ms fits.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createLaw, FRAME_MARGIN_MS, refusalOf, stay } from './framePaceLaw.ts'
import type { Reading } from './framePaceWindow.ts'
import { HZ120 } from './scale/scaleFit.fixture.ts'

/** A reading of the pace's, ms: the GPU's mean and high, the CPU's mean and high, the mean work the
 *  larger of the two means. */
const reading = (gpuMean: number, gpu: number, cpuMean: number, cpu: number): Reading => ({
  work: Math.max(gpuMean, cpuMean),
  gpuMean,
  gpu,
  cpuMean,
  cpu,
  gpuAt: 0,
  gpuHighAt: 0,
  untimed: Number.NaN,
})

test('the ragdoll page paced at three refreshes: its GPU read high refuses two, never CPU + GPU', () => {
  // GPU 14.9 ms on average and 19.6 ms high (the second costliest of the pace's two seconds), CPU
  // 2.4 ms and 3 ms high. One frame's CPU then GPU, 22.6 ms and the margin, fit the three refreshes
  // an image every two is shown after (25 ms); the next frame, begun two refreshes on, waits for
  // this one's GPU: 19.6 ms and the margin against two refreshes and the 2.4 ms the first left.
  const refusal = refusalOf(reading(14.9, 19.6, 2.4, 3), HZ120, true, 3, 0)!
  assert.deepEqual(
    [refusal.rule, refusal.refreshes, refusal.delay, refusal.frames],
    ['chained', 2, 3, 1],
  )
  assert.equal(refusal.needMs!.toFixed(2), '20.60')
  assert.equal(refusal.haveMs!.toFixed(2), (2 * HZ120 + (3 * HZ120 - 3 - 19.6)).toFixed(2))
})

test('the same page read at its means: the law holds an image every two refreshes, and the pace keeps its own', () => {
  const means = reading(14.9, 15.4, 2.4, 3)
  assert.equal(refusalOf(means, HZ120, true, 3, 0)!.rule, 'kept', 'within its band')
  assert.equal(refusalOf(means, HZ120, true, 3, 0.12)!.rule, 'late', 'frames of its window late')
  assert.equal(refusalOf(means, HZ120, true, 1, 0), null, 'every refresh: nothing refused')
})

test('CPU + GPU in series refuse where no frame runs beside: images going with their frames, or a GPU high past its delay', () => {
  // A view placed over the canvas: each image is shown as its work ends, at two refreshes for an
  // image every two — the boss's sum, 3 + 14.9 ms and the margin past 16.67 ms.
  const placed = refusalOf(reading(14.9, 14.9, 2.4, 3), HZ120, false, 3, 0)!
  assert.deepEqual([placed.rule, placed.refreshes, placed.delay], ['serial', 2, 2])
  assert.equal(placed.needMs!.toFixed(2), '18.90')
  assert.equal(placed.haveMs!.toFixed(2), (2 * HZ120).toFixed(2))
  // At its slot, a GPU read high at 22 ms behind 3 ms of CPU and the margin passes three refreshes.
  assert.equal(refusalOf(reading(15, 22, 2.4, 3), HZ120, true, 3, 0)!.rule, 'serial')
})

test("long-district's reading: the frames' mean work alone passes two refreshes; a main thread past them, its own", () => {
  const district = refusalOf(reading(19.75, 20.5, 3.45, 3.8), HZ120, true, 3, 0)!
  assert.deepEqual([district.rule, district.needMs!.toFixed(2)], ['mean', '20.75'])
  const script = refusalOf({ ...reading(10, 12, 17, 18), work: 10 }, HZ120, true, 3, 0)!
  assert.deepEqual([script.rule, script.needMs], ['script', 17])
})

test("the refusal says the law holds one refresh fewer exactly where the law's own least spacing at that delay does", () => {
  const out = { spacing: 1, late: false },
    law = { ...createLaw(), period: HZ120 },
    rules = new Set<string>()
  let read = 0
  for (const gpuMean of [4, 7.5, 10, 12.5, 14.9, 16, 19, 23])
    for (const spread of [0, 1.3, 3.7, 6])
      for (const cpu of [1, 2.4, 5, 9])
        for (const slotted of [true, false])
          for (const spacing of [2, 2.4, 3, 4]) {
            const r = reading(gpuMean, gpuMean + spread, cpu, cpu * 1.3),
              refusal = refusalOf(r, HZ120, slotted, spacing, 0)!,
              t = refusal.refreshes,
              least = stay(slotted ? t + 1 : t, r, law, FRAME_MARGIN_MS, slotted, false, out)
            const said = `${gpuMean} ${spread} ${cpu} ${slotted} ${spacing}: ${refusal.rule}`
            assert.equal(refusal.rule === 'kept', least.spacing <= t, said)
            rules.add(refusal.rule)
            read++
          }
  assert.equal(read, 8 * 4 * 4 * 2 * 4)
  assert.deepEqual([...rules].sort(), ['chained', 'kept', 'mean', 'serial'])
})

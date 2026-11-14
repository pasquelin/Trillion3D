// What spaces the images, in the panel's one box and in its JSON (`render.ts`, `panel.ts`): "Limited
// by" names what was counted — the frame pace with the rule of its law that refused one refresh
// fewer, its numbers in the hint —, "Refreshes skipped" counts the refreshes that drew no image per
// image and what left most of them out, its hint the loop's counts and the pace; the frame beyond
// the busier processor is said a difference; the download holds the loop's counts as the engine
// read them, schema 2.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { TimeWindow } from '../../../../../sdk-core/src/diagnostic/frameTime.ts'
import { HZ120 } from '../../../frame/scale/scaleFit.fixture.ts'
import { opening } from '../stats.fixture.ts'
import { mounted } from './mounted.fixture.ts'

const stat = (mean: number, boundMs = 0.1) => ({
  n: 10,
  mean,
  p50: mean,
  p95: mean,
  max: mean,
  boundMs,
})

/** The boss's ragdoll window at 120 Hz: 22.5 ms an image, a median of three refreshes, GPU 14.9 ms,
 *  CPU 2.4 ms; the pace left 17 ticks out of 27, its GPU read 19.6 ms high refusing two refreshes. */
const ragdoll = (): TimeWindow => ({
  frames: { from: 0, to: 9 },
  quantumNs: 100_000,
  cpuClockMs: 0.005,
  refreshMs: HZ120,
  budgetMs: HZ120,
  frame: {
    intervalMs: { ...stat(22.5, 0.005), p50: 3 * HZ120 },
    rate: 1000 / 22.5,
    cpuMs: stat(2.4, 0.005),
    held: 0,
    refreshes: 3,
    bound: 'pace',
    waitMs: 7.6,
    toNextRefreshMs: null,
    rateAtNextRefresh: null,
    shares: [
      { refreshes: 2, share: 0.3 },
      { refreshes: 3, share: 0.7 },
    ],
    stutters: 0,
  },
  images: [],
  cpu: {},
  gpu: {
    frame: stat(14.9),
    outside: null,
    idleAtMost: stat(9.2),
    stages: {},
    views: {},
    sampledFrames: 10,
    droppedSamples: 0,
  },
  cadence: {
    ticks: 27,
    missed: 0,
    drawn: 10,
    leftOut: { drain: 0, saturated: 0, pace: 17, cap: 0, measuring: 0 },
    heldSubmits: 0,
    heldSubmitMs: null,
    answerMs: stat(15.8, 0.005),
    answerLateMs: stat(0.6, 0.105),
    untimedMs: null,
    pace: {
      spacing: 3,
      spacingLow: 2,
      spacingHigh: 3,
      delay: 3,
      lateShare: 0,
      slotted: true,
      alone: true,
      reading: {
        gpuMean: 14.9,
        gpu: 19.6,
        cpuMean: 2.4,
        cpu: 3,
        work: 14.9,
        untimed: null,
        between: null,
      },
      refusal: { rule: 'chained', refreshes: 2, delay: 3, frames: 1, needMs: 20.6, haveMs: 19.07 },
    },
  },
})

/** The panel over the ragdoll window, read once. */
async function ragdollPanel(t: Parameters<typeof mounted>[0]) {
  const panel = mounted(t, false)
  panel.windows.time = ragdoll()
  await opening()
  panel.tick(1000)
  const line = (label: string) =>
    panel.byClass('t3s-line').find((one) => one.children[0].textContent === label)!
  return { panel, line }
}

test('"Limited by" names the frame pace and the rule that refused one refresh fewer, its numbers in the hint', async (t) => {
  const { panel, line } = await ragdollPanel(t)
  const limited = line('Limited by')
  assert.equal(limited.children[1].textContent, 'frame pace · GPU high in a row')
  assert.match(
    limited.getAttribute('title')!,
    /The GPU of 1 frames in a row, read high, with their margin takes 20\.60 ms: more than their 2 refreshes each and the room the first frame left \(19\.07 ms\)/,
  )
  assert.equal(line('Frame − busier').children[1].textContent, '7.60 ms', 'a difference, said so')
  panel.stop()
})

test('"Refreshes skipped" counts the refreshes that drew no image per image, and says the loop\'s counts and the pace', async (t) => {
  const { panel, line } = await ragdollPanel(t)
  const skipped = line('Refreshes skipped')
  assert.equal(skipped.children[1].textContent, '1.7 / image · frame pace')
  const hint = skipped.getAttribute('title')!
  assert.match(hint, /ticks 27 · drawn 10 · no tick 0/)
  assert.match(hint, /left out: pace 17 · drain 0 · full device 0 · cap 0 · measuring 0/)
  assert.match(hint, /device answer 15\.80 ms after submit · 0\.60 ms after its GPU work at most/)
  assert.match(
    hint,
    /pace 3\.00 refreshes \(2\.00–3\.00\) · shown after 3 · late 0 % · GPU 19\.60 high, 14\.90 mean · CPU 3\.00 high, 2\.40 mean ms/,
  )
  panel.stop()
})

test("the download holds the loop's counts and the pace as the engine read them, schema 3", async (t) => {
  const { panel } = await ragdollPanel(t)
  const saved = JSON.parse(JSON.stringify(panel.instruments!.report))
  assert.equal(saved.schema, 'trillion3d-stats/3')
  const { cadence, frame } = saved.time.at(-1)
  assert.deepEqual(cadence, ragdoll().cadence, 'every count, the pace and its refusal')
  assert.equal(frame.bound, 'pace')
  panel.stop()
})

// The budget was one refresh whatever the loop aimed at: 8.33 ms at 120 Hz beside images the render
// scale fitted to four refreshes, each drawn in its tone against a budget it never had.
test("the budget is the frame time the loop aimed at, the screen line the display's refresh", async (t) => {
  const panel = mounted(t, false)
  panel.windows.time = { ...ragdoll(), budgetMs: 4 * HZ120 }
  await opening()
  panel.tick(1000)
  // The sparkline's legend, whose budget carries its time (the History tab's names it alone).
  const legend = panel.byClass('t3s-legend').find((one) => /budget \d/.test(one.textContent))!
  assert.match(legend.textContent, /budget 33\.33$/, 'the legend says its milliseconds bare')
  const screen = panel
    .byClass('t3s-line')
    .find((one) => one.children[0].textContent.startsWith('Screen'))!
  assert.equal(screen.children[0].textContent, 'Screen 120 Hz')
  panel.stop()
})

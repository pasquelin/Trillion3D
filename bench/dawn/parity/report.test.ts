import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { CellMetrics } from './metrics.ts'
import { block, cellOf, grey } from './parity.fixture.ts'
import {
  describeResolved,
  judgeTiming,
  judgeView,
  reportMarkdown,
  smear,
  tally,
  viewLine,
  type CellReport,
} from './report.ts'
import { judgeLower, TOLERANCES } from './verdict.ts'

const change = (over8: number, mean = 1) => ({ pixels: 100, over8, over16: over8 / 2, mean })

/** Measures with a still window (its noise `noise`, its worst tile `r1c2`), a trail and a recovery. */
function metrics(noise: number, trail: number, settle: number | null): CellMetrics {
  return {
    frames: 20,
    still: {
      pairs: 11,
      tiles: { all: change(noise), r0c0: change(noise / 2), r1c2: change(noise * 3) },
    },
    moving: { pairs: 5, all: change(0.5, 12) },
    recover: { from: 120, curve: [[121, 0.1]], floor: 0.001, settleFrames: settle },
    trail: { pairs: 3, all: change(0.2, trail), worst: { frame: 100, mean: trail } },
  }
}

test('a view is judged measure by measure, ours against the compared run; the moving window is shown, not judged', () => {
  const judged = judgeView(metrics(0.01, 3, 4), metrics(0.05, 3.2, 12))
  assert.equal(judged.stillNoise.verdict, 'better')
  assert.equal(judged.stillNoise16.verdict, 'better')
  assert.equal(judged.trail.verdict, 'equal')
  assert.equal(judged.settle.verdict, 'better')
  assert.deepEqual(judged.moving, { ours: 12, reference: 12 })
  assert.deepEqual([judged.worstTile.ours![0], judged.worstTile.reference![0]], ['r1c2', 'r1c2'])
  assert.ok(Math.abs(judged.worstTile.reference![1] - 0.15) < 1e-12)
  const none: CellMetrics = { frames: 0, still: null, moving: null, recover: null, trail: null }
  assert.equal(judgeView(none, metrics(0.05, 3, 4)).stillNoise.verdict, null)
  assert.equal(viewLine(judgeView(none, none)), 'pictures only')
  assert.equal(viewLine(null), 'not run on both')
  assert.match(
    viewLine(judged),
    /^still noise >8: better \(0\.20×: 0\.010 against 0\.050\); trail: equal/,
  )
})

test('the smear is read over the focus box where the cell has one there, else over the whole image', () => {
  const final = grey(10, 10, 50)
  const noTaa = block(grey(10, 10, 50), [0, 0, 5, 10], [70, 70, 70])
  const boxes = [null, [0, 0, 0.5, 1] as const]
  const cell = cellOf({ focusBoxes: boxes })
  assert.equal(smear(cell, [{ frame: 1, final, noTaa }]), 20, 'the box: every pixel moved 20')
  assert.equal(smear(cell, [{ frame: 0, final, noTaa }]), 10, 'no box: half the image moved 20')
  assert.equal(smear(cell, []), null)
})

test('the tally counts every judged measure; the Markdown has one row a cell and its lines', () => {
  const timing = (mean: number) => ({
    gpuMs: { mean, median: mean, p95: mean + 5 },
    families: { taa: 1 },
    images: 100,
  })
  const cell: CellReport = {
    name: 'home_carPass',
    tier: 1,
    group: 't1a',
    motion: 'carPass',
    description: 'a car passes',
    timing: judgeTiming(timing(20), { sg4: timing(55), sg3: timing(40) }),
    smear: judgeLower(2, 2, TOLERANCES.levels),
    views: {
      final: {
        judged: judgeView(metrics(0.01, 3, 4), metrics(0.05, 9, 4)),
        pictures: ['pictures/a.png'],
        ran: { ours: true, reference: true },
        oursResolved: {
          preset: 'auto',
          renderScale: 0.5,
          canvas: '2840x2020',
          drawn: { '1420x1010': 9 },
        },
      },
      notaa: { judged: null, pictures: [], ran: { ours: true, reference: false } },
    },
  }
  // timing better, smear equal, still noise better, trail better, settle equal
  assert.deepEqual(tally([cell]), { better: 3, equal: 2, worse: 0 })
  const text = reportMarkdown([cell])
  assert.match(
    text,
    /\| 1 \| home_carPass \| 20\.00 \/ 40\.00 \| better 0\.50× \| 25\.00 \/ 45\.00 \| better 0\.20× \| better 0\.33× \| equal \| equal \|/,
  )
  assert.match(text, /- notaa \(ran: ours true, reference false\): not run on both/)
  assert.match(text, /!\[home_carPass final\]\(pictures\/a\.png\)/)
  assert.match(text, /taa 1\.00 \/ 1\.00/)
  assert.match(
    text,
    /against the compared run's fastest level, sg3 \(its levels, ms mean: sg4 55\.00, sg3 40\.00\)/,
  )
  assert.match(text, /- ours ran at: not recorded/, 'the timing run recorded none')
  assert.match(
    text,
    /- final: still noise[^\n]*\n {2}- ours ran at: preset "auto", render scale 0\.5, canvas 2840x2020, drawn 1420x1010 100 %\n {2}- !\[home_carPass final\]/,
  )
  assert.match(
    text,
    /- notaa \(ran: ours true, reference false\): not run on both\n {2}- ours ran at: not recorded/,
  )
})

test('what our run drew at is said with each internal size’s share of the images', () => {
  const resolved = {
    preset: 'auto',
    renderScale: 'auto',
    canvas: '2840x2020',
    drawn: { '1420x1010': 3, '1136x808': 1 },
  }
  assert.equal(
    describeResolved(resolved),
    'preset "auto", render scale "auto", canvas 2840x2020, drawn 1420x1010 75 %, 1136x808 25 %',
  )
  assert.equal(describeResolved(null), 'not recorded')
  assert.equal(describeResolved(undefined), 'not recorded')
})

test('the frame time is judged against the compared run’s faster level, its p95 that level’s; none timed, no verdict', () => {
  const timing = (mean: number, p95: number) => ({
    gpuMs: { mean, median: mean, p95 },
    families: {},
    images: 100,
  })
  const judged = judgeTiming(timing(30, 50), { sg3: timing(28, 60), sg4: timing(35, 40) })
  assert.equal(judged.referenceQuality, 'sg3')
  assert.deepEqual([judged.mean.reference, judged.p95.reference], [28, 60])
  assert.deepEqual(judged.referenceLevels, { sg3: 28, sg4: 35 })
  assert.equal(judged.p95.verdict, 'better')
  const none = judgeTiming(timing(30, 50), { sg4: { gpuMs: null, families: {}, images: null } })
  assert.deepEqual([none.reference, none.referenceQuality, none.mean.verdict], [null, null, null])
})

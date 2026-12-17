// The cadence chart's checker (`cadenceCheck.ts`) on site play reports shaped as `report.ts` writes
// them (schema 2): a steady beat bound by the GPU with no wait holds; a wavering beat, a GPU that
// bounds the frame and waits, a rate under 30 with room to lower the resolution each fail by name;
// a CPU that waits, a rate under 30 at the floor of the resolution the page asked — the engine's own
// guarded alike — hold. A report
// that proves nothing of the chart — another page's, a play that stopped, a path with no pass, a
// pair of loads no path plays, a rate under 30 at a resolution the engine may not lower — is
// refused by name. The loads it is played at are loads the chart's dials
// take, and the README's command plays each pair of them.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { DrawnQuality } from '../../../packages/sdk-browser/src/modules/stats/index.ts'
import { renderScaleBounds } from '../../../packages/sdk-browser/src/frame/scale/renderScaleOption.ts'
import { REPOSITORY_ROOT } from '../../../scripts/git/repository-files.ts'
import { cadence } from '../../kit/charts/cadence.ts'
import { DISPLAY } from '../sitePlay/options.ts'
import {
  CADENCE_LOADS,
  cadencePaths,
  checkCadence,
  IDLE_MS,
  LEAST_RATE,
  passFailures,
  scaleBounds,
} from './cadenceCheck.ts'

/** The automatic resolution's floor on the display the site play opens, the boss's: its canvas
 *  fills the viewport at its ratio. */
const PIXELS = DISPLAY.width * DISPLAY.dpr * DISPLAY.height * DISPLAY.dpr
const FLOOR = renderScaleBounds('auto', PIXELS).min
/** A 120 Hz refresh, ms. */
const REFRESH = 1000 / 120

/** The resolutions a page asks, as the panel's report says them: the engine's own, guarded down to
 *  the floor of `'auto'` below the display's own size — what a page of the site asks, and the
 *  chart's page —; it made automatic, the render scale `'auto'`; the native mode made dynamic, from
 *  half the display to all of it; the fast mode, a fixed half of the display, which the engine may
 *  never lower. */
const OWN = { mode: 'native', scale: null, dynamic: false, standard: true } as const
const AUTO = { mode: 'native', scale: null, dynamic: true, standard: true } as const
const NATIVE = { mode: 'native', scale: null, dynamic: true, standard: false } as const
const FAST = { mode: 'fast', scale: null, dynamic: false, standard: false } as const
/** A display 720 tall, whose default fraction is its own size: the engine's own is fixed there. */
const SMALL = { width: 1280, height: 720, dpr: 1 }

/** A quality drawn at `scale`, the page having asked `resolution`. */
const drawn = (scale: number, resolution: DrawnQuality['resolution'] = AUTO): DrawnQuality => ({
  preset: 'auto',
  groups: null,
  hardware: null,
  resolution,
  render: { width: 1000, height: 700, scale },
})

/** A pass at `p50`/`p95` ms of interval, `rate` images a second, bound by `bound` with `waitMs`
 *  of wait, drawn at `quality` (`null`: the report says none). */
const pass = (
  { p50 = 16.7, p95 = 17, rate = 60, bound = 'gpu', waitMs = 1 } = {},
  quality: DrawnQuality | null = drawn(0.8),
) => ({
  pass: 1,
  numbers: { images: 600, intervalMs: { p50, p95 }, refreshMs: REFRESH, rate, bound, waitMs },
  quality: { end: { quality } },
})

/** A whole play of the chart as its report holds it: a `set` path a pair of its loads, as the
 *  README's command plays them, each path's passes `passesOf` its name and its place (one steady
 *  pass). */
const wholePlay = (passesOf = (_name: string, _at: number) => [pass()]) => ({
  schema: 'trillion3d-site-play/2',
  stopped: null as string | null,
  options: { display: DISPLAY, page: 'cadence', chart: true },
  paths: cadencePaths()
    .split(',')
    .map((path, at) => {
      const name = path.slice('set:'.length)
      const settings = name.split('+').map((pair) => pair.split('=') as [string, string])
      return { name, kind: 'set' as const, settings, passes: passesOf(name, at) }
    }),
})

type Report = Parameters<typeof checkCadence>[0]

test('a steady beat, bound by the GPU with no wait, holds', () => {
  assert.deepEqual(passFailures(pass(), DISPLAY), [])
})

test('a beat whose 95th percentile stands more than a refresh over its median wavers', () => {
  const [failure] = passFailures(pass({ p95: 16.7 + REFRESH + 0.1 }), DISPLAY)
  assert.match(failure!, /the beat wavers/)
  assert.deepEqual(passFailures(pass({ p95: 16.7 + REFRESH - 0.1 }), DISPLAY), [], 'within one')
})

// Mutant: the wait read whatever bounds the frame, red on the CPU's wait.
test('a GPU that bounds the frame waits a few milliseconds at most; a CPU that bounds it may wait', () => {
  const [failure] = passFailures(pass({ waitMs: IDLE_MS + 1 }), DISPLAY)
  assert.match(failure!, /the GPU bounds the frame and waits/)
  assert.deepEqual(passFailures(pass({ waitMs: IDLE_MS + 1, bound: 'cpu' }), DISPLAY), [])
})

// Mutant: the floor of `'auto'` whatever the page asked, red on the native mode made dynamic.
// Mutant: the engine's own read as fixed, red on its slow pass above the floor.
test('under 30 images a second, a resolution the engine may lower — automatic, or its own guarded — must be at the floor of the one asked', () => {
  const slow = { rate: LEAST_RATE - 5, p50: 40, p95: 41 }
  const [failure] = passFailures(pass(slow, drawn(FLOOR + 0.1)), DISPLAY)
  assert.match(failure!, /above its floor/)
  assert.deepEqual(passFailures(pass(slow, drawn(FLOOR)), DISPLAY), [], 'at the floor')
  // The native mode made dynamic goes down to half the display, above the floor of `'auto'`.
  assert.ok(FLOOR < 0.5)
  assert.deepEqual(passFailures(pass(slow, drawn(0.5, NATIVE)), DISPLAY), [], 'at its own floor')
  const [native] = passFailures(pass(slow, drawn(0.6, NATIVE)), DISPLAY)
  assert.match(native!, /at a render scale of 0\.600, above its floor 0\.500/)
  // The engine's own, what a page of the site asks, is guarded: lowered to the floor of `'auto'`.
  assert.deepEqual(
    scaleBounds(drawn(FLOOR, OWN), DISPLAY),
    { ...renderScaleBounds('auto', PIXELS), guarded: true },
    'the engine’s own is guarded',
  )
  const [own] = passFailures(pass(slow, drawn(FLOOR + 0.1, OWN)), DISPLAY)
  assert.match(own!, /above its floor/)
  assert.deepEqual(passFailures(pass(slow, drawn(FLOOR, OWN)), DISPLAY), [], 'own, at the floor')
})

// Mutant: a slow pass at a fixed resolution let hold, red on the refusal.
test('under 30 images a second at a resolution the engine may not lower, the report is refused', () => {
  const fixed = drawn(0.5, FAST)
  assert.deepEqual(scaleBounds(fixed, DISPLAY), { auto: false, min: 0.5, max: 0.5 }, 'fast, fixed')
  const slow = pass({ rate: 10, p50: 100, p95: 101 }, fixed)
  const play = wholePlay((name) => [name === 'gpuLoad=256+cpuLoad=0' ? slow : pass({}, fixed)])
  assert.throws(
    () => checkCadence(play),
    /CADENCE_CHECK_REFUSED: .*gpuLoad=256\+cpuLoad=0, pass 1: 10\.0 images a second at a fixed resolution \(fast\)/,
  )
  assert.deepEqual(passFailures(slow, DISPLAY), [], 'no failure of its own: the rule reads nothing')
  // The engine's own on a display it draws at its own size: fixed there, refused alike.
  const native = drawn(1, OWN)
  assert.deepEqual(scaleBounds(native, SMALL), { auto: false, min: 1, max: 1 }, 'own, 720 tall')
  const small = wholePlay(() => [pass({ rate: 10, p50: 100, p95: 101 }, native)])
  assert.throws(
    () => checkCadence({ ...small, options: { ...small.options, display: SMALL } }),
    /10\.0 images a second at a fixed resolution \(the engine's own\)/,
  )
  const unsaid = wholePlay(() => [pass({ rate: 10, p50: 100, p95: 101 }, null)])
  assert.throws(() => checkCadence(unsaid), /10\.0 images a second at no resolution said/)
  // 30 images a second and more at a fixed resolution: the rule holds, nothing to lower.
  assert.deepEqual(checkCadence(wholePlay(() => [pass({}, fixed)])), [])
})

test('a whole play is read path by path, its failing passes named, another schema refused', () => {
  const play = wholePlay((name) =>
    name === 'gpuLoad=64+cpuLoad=8' ? [pass(), { ...pass({ waitMs: 9 }), pass: 2 }] : [pass()],
  )
  const failed = checkCadence(play)
  assert.deepEqual(
    failed.map(({ path, pass: at }) => [path, at]),
    [['gpuLoad=64+cpuLoad=8', 2]],
  )
  assert.throws(() => checkCadence({ ...play, schema: 'trillion3d-site-play/1' }), /schema 2/)
})

// Mutant: the refusals left unread, red on each.
test('a report that proves nothing of the chart is refused by name, never said to hold', () => {
  const refused = (play: Report, why: RegExp) =>
    assert.throws(
      () => checkCadence(play),
      (error: Error) => /^CADENCE_CHECK_REFUSED: /.test(error.message) && why.test(error.message),
    )
  const play = wholePlay()
  const lost = 'WEBGPU_LOST: the device was lost'
  refused({ ...play, stopped: lost }, /the play stopped: WEBGPU_LOST: the device was lost/)
  // A play stopped on its third path: the later paths written with no pass.
  const cut = { ...wholePlay((_, at) => (at > 2 ? [] : [pass()])), stopped: lost }
  refused(cut, /the path gpuLoad=256\+cpuLoad=36 holds no pass/)
  refused({ ...cut, stopped: null }, /the path gpuLoad=64\+cpuLoad=0 holds no pass/)
  const other = { ...play, options: { ...play.options, page: 'long-district', chart: false } }
  refused(other, /a play of the page long-district, not of the chart cadence/)
  const last = { ...play, paths: play.paths.slice(0, -1) }
  refused(last, /no path plays gpuLoad=256\+cpuLoad=36/)
  const idle = { name: 'gpuLoad=256+cpuLoad=36', kind: 'idle' as const, passes: [pass()] }
  refused({ ...play, paths: [...last.paths, idle] }, /no path plays gpuLoad=256\+cpuLoad=36/)
})

test('a pair of loads is played whatever order its settings take, its values read as numbers', () => {
  const play = wholePlay()
  const [first, ...rest] = play.paths
  const settings: [string, string][] = [
    ['cpuLoad', '0.0'],
    ['gpuLoad', '0'],
  ]
  assert.deepEqual(checkCadence({ ...play, paths: [{ ...first!, settings }, ...rest] }), [])
})

test('the loads it is played at are loads the chart’s dials take', () => {
  for (const dial of ['gpuLoad', 'cpuLoad'] as const) {
    const [least = NaN, most = NaN] = cadence.controls![dial] as readonly number[]
    for (const load of CADENCE_LOADS[dial])
      assert.ok(load >= least && load <= most, `${dial} ${load}`)
  }
})

// Mutant: a load added to `CADENCE_LOADS`, red on the README's command.
test('the README’s command plays every pair of the loads, read from the one list', () => {
  const readme = readFileSync(
    join(REPOSITORY_ROOT, 'bench/runner/readme/site-pages-in-chrome.md'),
    'utf8',
  )
  const command = /sitePlay\.ts --chart cadence --passes 1 --paths \\\n\s+(\S+)\n/.exec(readme)
  assert.equal(command?.[1], cadencePaths())
  const pairs = CADENCE_LOADS.gpuLoad.length * CADENCE_LOADS.cpuLoad.length
  assert.equal(new Set(cadencePaths().split(',')).size, pairs)
})

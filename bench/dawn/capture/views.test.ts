// A play drawn in one view from its first frame: one view a run, refused where its plays take no
// capture, and a view the engine has not refused by name; nothing is drawn at a capture (#1598).
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  drawView,
  fixedStepAsked,
  readView,
  readViewClock,
  readViewLog,
  viewPathRefusal,
  viewRefusal,
} from './views.ts'
import { benchOptions } from '../runs/options.ts'

/** A bench scene the options find. */
const PAGE = 'an-open-world-of-every-cost'

test('a run names one view; several views are several runs', () => {
  assert.equal(readView(undefined), null)
  assert.equal(readView('indirect-diffuse'), 'indirect-diffuse')
  assert.throws(
    () => readView('beauty,indirect-diffuse'),
    /^Error: BENCH_VIEW: --view names one view/,
  )
  assert.throws(() => readView(''), /BENCH_VIEW/)
})

test('a view the engine draws is set; one it has not is refused by name, the mode kept', () => {
  // The world's handle keeps the mode it had where the engine refuses a name (`handles.ts`).
  const world = (known: string[]) => {
    let mode = 'beauty'
    return {
      diagnostic: {
        get mode() {
          return mode
        },
        set mode(next: string) {
          if (known.includes(next)) mode = next
        },
      },
    }
  }
  const drawn = world(['indirect-diffuse'])
  drawView(drawn, 'indirect-diffuse')
  assert.equal(drawn.diagnostic.mode, 'indirect-diffuse')
  assert.throws(() => drawView(world([]), 'nothing'), {
    message: 'BENCH_VIEW: the engine draws no view nothing (the mode stays beauty)',
  })
})

test('a view is refused where the plays take no capture to read it from', () => {
  assert.equal(viewRefusal({}), null)
  assert.equal(viewRefusal({ view: 'x', ab: ['a', 'b'], 'ab-images': true }), null)
  for (const values of [
    { view: 'x', ab: ['a', 'b'] },
    { view: 'x', 'no-capture': true },
    { view: 'x', 'cpu-profile': true },
    { view: 'x', dissect: 'DAG' },
  ])
    assert.match(viewRefusal(values) ?? '', /^BENCH_VIEW: --view is read from captures/)
  assert.throws(() => benchOptions(['p.html', '--ab', 'a', 'b', '--view', 'x']), /BENCH_VIEW/)
})

// Mutants, each red here: the page's clock still refused a parity path (`viewPathRefusal` reading
// no clock); a clock taken without a view (`readViewClock` without its `!view` refusal); a view on
// the page's clock still put on the fixed step (`fixedStepAsked` reading no clock).
test('a view drawn on the page clock (`--view-clock real`) lives no fixed step and takes a parity path', () => {
  assert.equal(readViewClock(undefined, 'x', false), 'fixed')
  assert.equal(readViewClock('fixed', 'x', false), 'fixed')
  assert.equal(readViewClock('real', 'x', false), 'real')
  assert.throws(() => readViewClock('real', undefined, false), /^Error: usage: --view-clock/)
  assert.throws(() => readViewClock('wall', 'x', false), {
    message: 'BENCH_VIEW: --view-clock wall: fixed or real',
  })
  assert.throws(
    () => readViewClock('real', 'x', true),
    /^Error: BENCH_VIEW: --view-clock real: a ghost/,
  )
  const path = [{ track: {} }]
  assert.match(
    viewPathRefusal('x', 'fixed', path) ?? '',
    /^BENCH_VIEW: --view plays on a fixed step/,
  )
  assert.equal(viewPathRefusal('x', 'real', path), null, "the page's clock takes the path's rate")
  assert.equal(viewPathRefusal('x', 'fixed', [{}]), null, 'no path, no refusal')
  assert.equal(viewPathRefusal(null, 'fixed', path), null, 'no view, no refusal')
  const play = { ghost: null, view: null, viewClock: 'fixed', stride: 1 }
  assert.equal(fixedStepAsked({ ...play, view: 'x' }), true)
  assert.equal(fixedStepAsked({ ...play, view: 'x', viewClock: 'real' }), false)
  assert.equal(fixedStepAsked({ ...play, ghost: 'aa' }), true)
  assert.equal(fixedStepAsked(play), false)
})

// Mutant, red here: a plain play's step left to the display's clock (`fixedStepAsked` reading no
// stride).
test('a play at several display intervals a frame lives them on the fixed step, a view or not', () => {
  const play = { ghost: null, view: null, viewClock: 'fixed', stride: 3 }
  assert.equal(fixedStepAsked(play), true, 'a plain play')
  assert.equal(fixedStepAsked({ ...play, view: 'x' }), true, 'in a view')
  assert.equal(fixedStepAsked({ ...play, view: 'x', viewClock: 'real' }), false, "the page's clock")
})

test('the command line reads a view clock and a view log, each with a view alone', () => {
  const fixed = benchOptions([PAGE, '--dirty', '--view', 'taa-motion'])
  assert.deepEqual([fixed.viewClock, fixed.viewLog], ['fixed', 0])
  const real = benchOptions([
    ...[PAGE, '--dirty', '--view', 'taa-motion'],
    ...['--view-clock', 'real', '--view-log', '40'],
  ])
  assert.deepEqual([real.viewClock, real.viewLog], ['real', 40])
  for (const [asked, refused] of [
    ['--view-clock', /usage: --view-clock/],
    ['--view-log', /usage: --view-log/],
  ] as const)
    assert.throws(() => benchOptions([PAGE, '--dirty', asked, '40']), refused)
  assert.equal(readViewLog(undefined, undefined), 0)
  for (const text of ['0', '2.5', 'many'])
    assert.throws(() => readViewLog(text, 'x'), /^Error: BENCH_VIEW: --view-log/)
})

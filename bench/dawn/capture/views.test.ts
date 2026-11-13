// A play drawn in one view from its first frame: one view a run, refused where its plays take no
// capture, and a view the engine has not refused by name; nothing is drawn at a capture (#1598).
import test from 'node:test'
import assert from 'node:assert/strict'
import { drawView, readView, viewRefusal } from './views.ts'
import { benchOptions } from '../runs/options.ts'

test('a run names one view; several views are several runs', () => {
  assert.equal(readView(undefined), null)
  assert.equal(readView('indirect-diffuse'), 'indirect-diffuse')
  assert.throws(() => readView('beauty,indirect-diffuse'), /^Error: BENCH_VIEW: --view names one view/)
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

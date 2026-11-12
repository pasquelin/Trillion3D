// The surface cache captures again the pages of a surface whose graph reads a clock that moved since
// the view's last image (`surfacesChanged`): a paused world's graph on its time stands, its pages
// kept; one on the real time (`ignorePause`) moves on; cards made again change them whatever the
// clocks; a reference that stands both clocks keeps them too.
import test from 'node:test'
import assert from 'node:assert/strict'
import { WORLD_TIME, timeReadOf } from '../../materials/graph/clocks.ts'
import { STANDING_ASKS } from '../../diagnostic/why/names.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { surfacesChanged } from './surfacesChanged.ts'

test('a paused world’s pages are not captured again for a graph on its time, the real time’s are', () => {
  const now = Float64Array.of(2)
  const rt = {
    context: { worldClock: now },
    run: { drawnTime: 2 },
    vis: { graphsAnimated: WORLD_TIME },
  }
  const changed = (cards = false) => surfacesChanged(rt as unknown as WebgpuPagesRuntime, cards)
  assert.equal(changed(), false, 'paused: the time stood since the view’s last image')
  assert.equal(changed(true), true, 'cards made again')
  now[0] = 2.016
  assert.equal(changed(), true, 'the time moved')
  rt.vis.graphsAnimated = 0
  assert.equal(changed(), false, 'no graph reads a clock')
  now[0] = 2
  rt.vis.graphsAnimated = timeReadOf({ time: false, realTime: true })
  assert.equal(changed(), true, 'the real time runs while the world is paused')
  Object.assign(rt.run, { gate: { hold: { asks: STANDING_ASKS } } })
  assert.equal(changed(), false, 'a reference stands both clocks')
})

// The surface atlas captures again the pages of a surface whose graph reads a clock that moved since
// the view's last image (`surfacesChanged`): a paused world's graph on its time stands, its pages
// kept; one on the real time (`ignorePause`) moves on; imprints made again change them whatever the
// clocks; a reference that stands both clocks keeps them too. What the imprints follow as it lands
// (`landedSoFar`) counts a model's image copied in place as a tile served.
import test from 'node:test'
import assert from 'node:assert/strict'
import { WORLD_TIME, timeReadOf } from '../../materials/graph/clocks.ts'
import { STANDING_ASKS } from '../../diagnostic/why/names.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { createTileCounters } from '../../materials/virtual/counters.ts'
import { landedSoFar, surfacesChanged } from './surfacesChanged.ts'

test('a paused world’s pages are not captured again for a graph on its time, the real time’s are', () => {
  const now = Float64Array.of(2)
  const rt = {
    context: { worldClock: now },
    run: { drawnTime: 2 },
    vis: { graphsAnimated: WORLD_TIME },
  }
  const changed = (imprints = false) =>
    surfacesChanged(rt as unknown as WebgpuPagesRuntime, imprints)
  assert.equal(changed(), false, 'paused: the time stood since the view’s last image')
  assert.equal(changed(true), true, 'imprints made again')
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

test('the imprints follow a model’s image copied in place as they follow a tile served, beside the pages arrived', () => {
  const tally = createTileCounters()
  const rt = {
    vis: { textures: { residency: { tally } } },
    services: { residency: { arrivals: 3 } },
  } as unknown as WebgpuPagesRuntime
  assert.equal(landedSoFar(rt), 3, 'the streaming pages arrived')
  tally.refreshed += 2
  assert.equal(landedSoFar(rt), 5, 'a model’s image copied where its tiles lie, no tile served')
  tally.served += 1
  assert.equal(landedSoFar(rt), 6, 'a tile served')
  const none = { vis: {}, services: { residency: { arrivals: 1 } } }
  assert.equal(landedSoFar(none as unknown as WebgpuPagesRuntime), 1, 'no texture pages')
})

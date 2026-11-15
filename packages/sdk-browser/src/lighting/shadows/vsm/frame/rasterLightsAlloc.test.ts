// The allocation measure first, alone in its process: it sets the optimiser's flags before any code here is compiled.
import { grown, SAMPLES } from '../../../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import type { VsmLightAllocation } from '../frameSetup.ts'
import { rasterLights } from './vsmEncode.ts'

// The lights a shadow frame's raster draws, those of its plan not fully cached, are written into the
// set's held list in place, by index, and the list cut to their count (`rasterLights`) — where each
// frame that drew emptied the list by `length = 0`, which gives its store back, refilled it by
// `push`, a store made again, and walked the plan's lights by an iterator. Measured as the optimiser
// compiles it, escape analysis off, on a process of its own (`heapGrowth.fixture.ts`, imported
// first): an object made a frame weighs sixteen bytes at least.

type Plan = Parameters<typeof rasterLights>[0]

/** A light of the plan, fully cached or not. */
const light = (id: string, cached: boolean) =>
  ({ id, entry: { isFullyCached: () => cached } }) as unknown as VsmLightAllocation

const sun = light('sun', false),
  lamp = light('lamp', true),
  spot = light('spot', false)
const plan = { lights: [sun, lamp, spot] } as unknown as Plan

test('the lights a frame’s raster draws are written into the held list: in order, the fully cached left out, the list as long as they are', () => {
  // As a frame end leaves it: its entries written over, its length kept (`endFrameScratch`).
  const out = [undefined, undefined, undefined] as unknown as VsmLightAllocation[]
  assert.equal(rasterLights(plan, out), out, 'the held list')
  assert.deepEqual(out, [sun, spot])
  assert.deepEqual(rasterLights({ lights: [lamp] } as unknown as Plan, out), [], 'all cached')
  assert.deepEqual(rasterLights(plan, out), [sun, spot], 'drawn again')
})

test('a frame’s raster that draws the same lights again allocates nothing', () => {
  const out: VsmLightAllocation[] = []
  rasterLights(plan, out)
  let other = 0
  const bytes = grown(() => {
    if (rasterLights(plan, out).length !== 2) other++
  }, [rasterLights])
  assert.equal(other, 0, 'the same lights at every frame')
  assert.ok(bytes < SAMPLES, `${bytes} bytes over ${SAMPLES} frames`)
})

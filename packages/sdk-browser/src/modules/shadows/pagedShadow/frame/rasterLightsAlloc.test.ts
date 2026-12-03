// The allocation measure first, alone in its process: it sets the optimiser's flags before any code here is compiled.
import { grown, SAMPLES } from '../../../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import type { PagedShadowLightAllocation } from '../frameSetup.ts'
import { rasterLights } from './pagedShadowEncode.ts'

// The lights a shadow frame's raster draws, those of its plan not fully cached, are written into the
// set's held list in place, by index, and counted (`rasterLights`), every reader reading the list to
// the count — where each frame that drew emptied the list by `length = 0`, which gives its store
// back, refilled it by `push`, a store made again, and walked the plan's lights by an iterator; then
// cut it to their count, which gave the store back on a frame whose lights were all cached, the
// next frame that drew making it again. Measured as the optimiser compiles it, escape analysis off,
// on a process of its own (`heapGrowth.fixture.ts`, imported first): an object made a frame weighs
// sixteen bytes at least.

type Plan = Parameters<typeof rasterLights>[0]

/** A light of the plan, fully cached or not. */
const light = (id: string, cached: boolean) =>
  ({ id, entry: { isFullyCached: () => cached } }) as unknown as PagedShadowLightAllocation

const sun = light('sun', false),
  lamp = light('lamp', true),
  spot = light('spot', false)
const plan = { lights: [sun, lamp, spot] } as unknown as Plan,
  cached = { lights: [lamp] } as unknown as Plan

/** The held list as a frame end leaves it: its entries let go, its length kept (`endFrameScratch`). */
function ended(out: (PagedShadowLightAllocation | undefined)[]) {
  for (let k = 0; k < out.length; k++) out[k] = undefined
}

test('the lights a frame’s raster draws are written into the held list from its first entry and counted: in order, the fully cached left out, the list never shortened', () => {
  const out = [undefined, undefined, undefined] as unknown as PagedShadowLightAllocation[]
  assert.equal(rasterLights(plan, out), 2)
  assert.deepEqual(out, [sun, spot, undefined])
  ended(out)
  assert.equal(rasterLights(cached, out), 0, 'all cached')
  assert.equal(out.length, 3, 'the held list kept whole')
  assert.equal(rasterLights(plan, out), 2, 'drawn again')
  assert.deepEqual(out.slice(0, 2), [sun, spot])
})

test('a frame’s raster that draws the same lights again allocates nothing', () => {
  const out: PagedShadowLightAllocation[] = []
  rasterLights(plan, out)
  let other = 0
  const bytes = grown(() => {
    if (rasterLights(plan, out) !== 2) other++
  }, [rasterLights])
  assert.equal(other, 0, 'the same lights at every frame')
  assert.ok(bytes < SAMPLES, `${bytes} bytes over ${SAMPLES} frames`)
})

test('a raster that draws two lights, then none, every one cached, then two again allocates nothing', () => {
  const out: PagedShadowLightAllocation[] = []
  rasterLights(plan, out)
  ended(out)
  let other = 0
  const bytes = grown(
    (i) => {
      const drawn = rasterLights(i % 2 === 0 ? plan : cached, out)
      if (drawn !== (i % 2 === 0 ? 2 : 0)) other++
      ended(out)
    },
    [rasterLights, ended],
  )
  assert.equal(other, 0, 'two lights, then none')
  assert.ok(bytes < SAMPLES, `${bytes} bytes over ${SAMPLES} frames`)
})

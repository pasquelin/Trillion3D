// T4: the ambient occlusion's row of the pass slots wants every image its code would draw in
// (`AMBIENT_OCCLUSION_SLOT.wanted`, `modules/ambientOcclusion/wanted.ts`): over every combination of what decides
// it, wherever today's encode records a pass or leaves the lighting a word (`occlusionOracle`), the
// row wants the image — so a frame held for want of the code never shows an image it would draw
// otherwise. The row reads the settings and the frame's facts alone, as it does while the code is absent.
import test from 'node:test'
import assert from 'node:assert/strict'
import { AMBIENT_OCCLUSION_SLOT } from '../../modules/ambientOcclusion/engine.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { createWebgpuBounceState } from '../backend/state/bounce.ts'
import { combinationInto, combinationNamed, occlusionOracle } from './censusOcclusion.fixture.ts'
import { servedFamily } from './passSlot.fixture.ts'
import { fetchSlotsEarly } from './run.ts'

/** A runtime as the row reads it, holding the combination `has` (`combinationInto`): a lit store. */
function runtimeOf(has: Parameters<typeof combinationInto>[1]) {
  const rt = {
    context: {},
    // The session's own bounce state: the host's word the combination writes (`asked`) is read through the image's.
    bounce: createWebgpuBounceState(false, {}),
    run: { diagnostic: 'beauty' },
    lights: { store: { unlit: false } },
    // The water's row reads the plan of the image: no water here.
    blendState: { waterItems: [] },
    views: { active: { overrides: { lighting: true } } },
  } as unknown as WebgpuPagesRuntime
  combinationInto(rt, has)
  return rt
}

test("the occlusion's row wants every image today's encode draws in or leaves the lighting a word of", async () => {
  const oracle = Object.entries(await occlusionOracle())
  const drawing = oracle.filter(([, what]) => what !== 'none')
  assert.equal(oracle.length, 256)
  assert.ok(drawing.length > 0, 'the oracle sees the occlusion draw')
  const missed = drawing.filter(
    ([name]) => !AMBIENT_OCCLUSION_SLOT.wanted(runtimeOf(combinationNamed(name))),
  )
  assert.deepEqual(
    missed.map(([name]) => name),
    [],
  )
})

test('the row wants an image a scene trace would draw the ray-traced occlusion in, its own switch off', () => {
  // The oracle's runtime holds no scene trace: there the ray-traced occlusion never draws, and the
  // row is read for it from its settings alone.
  const traced = (...yes: string[]) => runtimeOf((dimension) => yes.includes(dimension))
  assert.equal(AMBIENT_OCCLUSION_SLOT.wanted(traced('rayTraced', 'lit')), true)
  // With the bounce, the ray-traced occlusion draws none, and the search none with its switch off.
  assert.equal(AMBIENT_OCCLUSION_SLOT.wanted(traced('rayTraced', 'lit', 'bounce')), false)
  // A raw view draws none.
  assert.equal(AMBIENT_OCCLUSION_SLOT.wanted(traced('rayTraced')), false)
})

test('the row wants nothing in an unlit store, whatever its settings', () => {
  const rt = runtimeOf((dimension) => dimension !== 'bounce')
  Object.assign(rt.lights.store, { unlit: true })
  assert.equal(AMBIENT_OCCLUSION_SLOT.wanted(rt), false)
})

test('the row wants nothing in a view whose own switch draws no light', () => {
  // The sky light's capture of the emission alone: the frame calls none of the occlusion's code there.
  const rt = runtimeOf((dimension) => dimension !== 'bounce')
  assert.equal(AMBIENT_OCCLUSION_SLOT.wanted(rt), true)
  Object.assign(rt.views.active.overrides, { lighting: false })
  assert.equal(AMBIENT_OCCLUSION_SLOT.wanted(rt), false)
})

test('the preparation fetches the code as it starts where the image would draw it, and nowhere else', () => {
  // Asked only at the preparation's end (`askPassSlots`), it came a round trip after the first
  // image's passes (#1677).
  const served = servedFamily('ambientOcclusion', async () => ({ passSlot: {} }))
  const saying = (...yes: string[]) => runtimeOf((dimension) => yes.includes(dimension))
  try {
    fetchSlotsEarly(saying('intensity', 'lit'))
    assert.equal(served.asked(), 0, 'the occlusion off fetches nothing')
    fetchSlotsEarly(saying('on', 'intensity'))
    assert.equal(served.asked(), 0, 'a raw view fetches nothing')
    fetchSlotsEarly(saying('on', 'intensity', 'lit'))
    assert.equal(served.asked(), 1)
  } finally {
    served.restore()
  }
})

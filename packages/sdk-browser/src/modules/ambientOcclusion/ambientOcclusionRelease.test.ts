// What the ambient occlusion gives back: its stop gives back the strands' sky occlusion its code
// laid on every view of the session, a view parked or let go its own (`releaseOcclusionView`,
// `releaseHairSkyAo`).
import test from 'node:test'
import assert from 'node:assert/strict'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'

/** A view's share of the GPU group whose strands hold a sky occlusion, its give-back pushing
 *  `name` onto `given`. */
const shareOf = (given: string[], name: string) => ({
  viewKey: {},
  hair: { skyAo: { bytes: 64, dispose: () => void given.push(name) } },
})

test("the stop gives back the strands' sky occlusion of every view, which the occlusion's code alone lays; a park its own view's", async () => {
  const { passSlot } = await import('./aoCode.ts')
  const given: string[] = []
  const main = { gpu: shareOf(given, 'drawn') }
  const beside = { gpu: shareOf(given, 'beside') }
  // The main view drawn: its share is the runtime's group.
  const rt = {
    gpu: main.gpu,
    views: { active: main, main, persistent: [beside] },
  } as unknown as WebgpuPagesRuntime
  assert.equal(passSlot.release!(rt), true, 'it held some')
  assert.deepEqual(given, ['drawn', 'beside'], 'each given back once')
  assert.deepEqual([main.gpu.hair.skyAo, beside.gpu.hair.skyAo], [undefined, undefined])
  assert.equal(passSlot.release!(rt), false, 'nothing left to give back')
  const parked = shareOf(given, 'parked')
  passSlot.releaseView!(parked)
  assert.deepEqual(given, ['drawn', 'beside', 'parked'], 'a view parked gives back its own')
})

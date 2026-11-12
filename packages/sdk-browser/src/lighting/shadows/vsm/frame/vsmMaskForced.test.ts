// The masks of a frame whose one pass is forced on the per-light path (`keepsPerLight`, `ensureMask`): the packed mask is made
// beside the per-light mask held, which is kept, so the frames that come back to masks of their own make none again — one texture
// made for the window, not two.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import type { EngineVsm } from './engineVsm.ts'
import { ensureMask } from './vsmMask.ts'

/** A sun and two shadowed local lights drawn from masks of their own, at 32 × 32. */
const OWN = { suns: 1, onePass: false, localLights: 8, perLightLayers: 2 }

test('the one pass forced on the per-light path keeps the per-light mask beside the packed one; back to masks of their own, none is made again', () => {
  const { device } = fakeDevice()
  const vsm = { mask: undefined } as unknown as EngineVsm
  const perLight = ensureMask(device, vsm, 32, 32, OWN).perLight?.texture
  assert.ok(perLight, 'masks of their own')
  const forced = ensureMask(device, vsm, 32, 32, { ...OWN, onePass: true, keepsPerLight: true })
  assert.ok(forced.locals, 'the packed mask the one pass writes')
  assert.equal(forced.perLight?.texture, perLight, 'the per-light mask kept')
  const back = ensureMask(device, vsm, 32, 32, OWN)
  assert.deepEqual([back.locals, back.perLight?.texture], [undefined, perLight], 'none made again')
})

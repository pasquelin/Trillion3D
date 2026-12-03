// The masks of a frame whose one pass is forced on the per-light path (`keepsPerLight`, `ensureMask`): the packed mask is made
// beside the per-light mask held, which is kept, so the frames that come back to masks of their own make none again. The plan's
// reserve that runs between two frames (`ensureMasks`, exact, on the per-light path) leaves the packed mask held in place: the
// window makes it once, and the first frame of masks of their own retires it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import type { EnginePagedShadow } from './enginePagedShadow.ts'
import {
  ensureMask,
  ensureMasks,
} from '../../../../lighting/shadows/pagedShadow/frame/pagedShadowMask.ts'

/** A sun and two shadowed local lights drawn from masks of their own, at 32 × 32. */
const OWN = { suns: 1, onePass: false, localLights: 8, perLightLayers: 2 }

test('the one pass forced on the per-light path keeps the per-light mask beside the packed one; back to masks of their own, none is made again', () => {
  const { device } = fakeDevice()
  const pagedShadow = { mask: undefined } as unknown as EnginePagedShadow
  const perLight = ensureMask(device, pagedShadow, 32, 32, OWN).perLight?.texture
  assert.ok(perLight, 'masks of their own')
  const forced = ensureMask(device, pagedShadow, 32, 32, {
    ...OWN,
    onePass: true,
    keepsPerLight: true,
  })
  assert.ok(forced.locals, 'the packed mask the one pass writes')
  assert.equal(forced.perLight?.texture, perLight, 'the per-light mask kept')
  const back = ensureMask(device, pagedShadow, 32, 32, OWN)
  assert.deepEqual([back.locals, back.perLight?.texture], [undefined, perLight], 'none made again')
})

test('the plan’s reserve between two frames of the forced window keeps the packed mask: the window makes it once, the first frame of masks of their own retires it', () => {
  const { device } = fakeDevice()
  const pagedShadow = { mask: undefined } as unknown as EnginePagedShadow
  ensureMask(device, pagedShadow, 32, 32, OWN)
  const FORCED = { ...OWN, onePass: true, keepsPerLight: true }
  const packed = ensureMask(device, pagedShadow, 32, 32, FORCED).locals
  // The next frame: its plan's reserve on the per-light path, then its forced projection.
  ensureMasks(device, pagedShadow, 32, 32, OWN)
  assert.equal(pagedShadow.mask?.locals, packed, 'the reserve leaves it held')
  assert.equal(
    ensureMask(device, pagedShadow, 32, 32, FORCED).locals,
    packed,
    'made once for the window',
  )
  ensureMasks(device, pagedShadow, 32, 32, OWN)
  assert.equal(
    ensureMask(device, pagedShadow, 32, 32, OWN).locals,
    undefined,
    'retired with the window',
  )
})

// Suns of no ray keep their occluder's distance past their shares (`occluders`, `../projection/projectionEntryWgsl.ts`), which
// the penumbra their disk spreads reads (`../denoise/penumbraWgsl.ts`): twice their layers, and the reserve asks the same.
test('the suns’ array of suns of no ray holds an occluder’s layer past each sun’s; of suns that trace rays, their shares alone', () => {
  const { device } = fakeDevice()
  const pagedShadow = { mask: undefined } as unknown as EnginePagedShadow
  const two = { ...OWN, suns: 2 }
  const spread = ensureMask(device, pagedShadow, 32, 32, { ...two, occluders: true }).suns
  assert.equal(spread.depthOrArrayLayers, 4)
  ensureMasks(device, pagedShadow, 32, 32, { ...two, occluders: true })
  assert.equal(pagedShadow.mask?.suns, spread, 'the reserve keeps it')
  assert.equal(
    ensureMask(device, pagedShadow, 32, 32, two, true).suns.depthOrArrayLayers,
    2,
    'rays',
  )
})

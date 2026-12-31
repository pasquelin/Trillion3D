// What an image says of its rays to the forward sun: whether the hits of the mirror rays may cast one (`mirrorSunCasts`), and whether something moved in it that no list
// of movers holds (`listImageMovers`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { createSceneLightStore } from '../../../../sdk-core/src/scene/light/store.ts'
import { sunLight } from '../../../../sdk-core/src/scene/light/store.fixture.ts'
import { listImageMovers, mirrorSunCasts } from './frame.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'

// Mutants, each red: a sun without a shadow asked; one a light pattern shades; one while the lights are off.
test('the hits cast a ray to a sun that shines, casts shadows and wears no light pattern', () => {
  const casts = (castsShadow: boolean, lampsOn = true, pattern = 0) => {
    const store = createSceneLightStore()
    const slot = store.add(sunLight({ id: 'sun', castsShadow }))
    if (pattern) store.assignLightPattern(slot, pattern)
    return mirrorSunCasts({ store, lampsOn })
  }
  assert.equal(casts(true), true)
  assert.equal(casts(false), false, 'no shadow')
  assert.equal(casts(true, false), false, 'the lights off')
  assert.equal(casts(true, true, 1), false, 'a light pattern')
  assert.equal(mirrorSunCasts({ store: createSceneLightStore(), lampsOn: true }), false, 'no sun')
})

// Mutants, each red: a move no list holds left unsaid — the shadow of what moves stays where it was for two images —; a body that deforms in place left unsaid; one said of an image that traces nothing, or where nothing moves.
test('an image where something moves and no list holds it says so: no history is kept, or the list’s kernels compile', () => {
  const said = (posesMoving: boolean, traced: boolean, temporal: boolean, posesAt?: number) => {
    const gpuSelection = { posesMoving, cutTables: () => undefined }
    const frame: { moversListed?: boolean; moversUnlisted?: boolean } = {}
    const { device } = fakeDevice()
    listImageMovers(
      {
        run: { gpuSelection, frame: 7 },
        surfaceAtlas: {
          lighting: { rays: { frame: 7, sceneTrace: { movingPoses: () => posesAt } } },
        },
      } as unknown as WebgpuPagesRuntime,
      { device, frame, traced: { inputs: {} } },
      traced,
      temporal,
    )
    return [frame.moversListed, frame.moversUnlisted]
  }
  assert.deepEqual(said(true, true, false), [false, true], 'no history')
  assert.deepEqual(said(true, true, true), [false, true], 'a list not ready')
  assert.deepEqual(said(false, true, true), [false, false], 'nothing moves')
  assert.deepEqual(said(true, false, true), [false, false], 'no trace')
  assert.deepEqual(said(false, true, false, 40), [false, true], 'a body deforms in place')
  assert.deepEqual(said(false, true, true, 40), [false, true], 'it does, a list not ready')
  assert.deepEqual(said(false, false, true, 40), [false, false], 'it does, no trace')
})

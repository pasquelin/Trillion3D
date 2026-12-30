// The rays the hits of the mirror rays cast to the forward sun run only where one may be cast (`mirrorSunCasts`, `sceneKernels`), and the boxes round the
// placement tree's blocks only where the cut has a tree (`SceneTrace.cullPlacements`): a scene without a shadowed sun, or without a tree, runs neither; and an image says what moved in it that no list holds.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { createSceneLightStore } from '../../../../sdk-core/src/scene/light/store.ts'
import { sunLight } from '../../../../sdk-core/src/scene/light/store.fixture.ts'
import { listImageMovers, mirrorSunCasts } from './frame.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { sceneKernels } from '../../modules/reflections/trace/traceEncode.ts'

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

// Mutant: the kernel of the rays to the sun run whatever the image.
test('the kernel of the rays to the sun runs between the trace and the answer, where one may be cast alone', () => {
  const stage = { hit: () => 'hit', sun: () => 'sun', pipeline: () => 'answer' }
  const run = (sunCast: boolean) => sceneKernels({ stage: stage as never, sunCast })
  assert.deepEqual(run(true), ['hit', 'sun', 'answer'])
  assert.deepEqual(run(false), ['hit', 'answer'])
})

// Mutants, each red: a move no list holds left unsaid — the shadow of what moves stays where it was for two images —; one said of an image that traces nothing, or where nothing moves.
test('an image where something moves and no list holds it says so: no history is kept, or the list’s kernels compile', () => {
  const said = (posesMoving: boolean, traced: boolean, temporal: boolean) => {
    const gpuSelection = { posesMoving, cutTables: () => undefined }
    const frame: { moversListed?: boolean; moversUnlisted?: boolean } = {}
    const { device } = fakeDevice()
    listImageMovers(
      { run: { gpuSelection } } as unknown as WebgpuPagesRuntime,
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
})

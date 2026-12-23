// The box a transparent item's record gives the GPU verdict holds the item where its waves carry it, about the centre the draw order
// is measured to, and is sent again only as the water is set again.
import test from 'node:test'
import assert from 'node:assert/strict'
import { WaterSurface } from '../../../sdk-core/src/fluids/waterSurface.ts'
import { boxItem, blendSceneOf } from './plan/plan.fixture.ts'
import { lcgRandom } from '../../../math/src/sequence/random.ts'
import { axisScene } from './verdict/verdictScene.fixture.ts'
import { gpuVerdict } from './verdict/verdictRun.fixture.ts'
import { writeKeyRecords } from './keyRecords.ts'
import type { BlendGpuItem } from './state.ts'

const swell = (amplitude: number) => ({
  level: 0,
  waves: [{ direction: [1, 0] as [number, number], wavelength: 10, amplitude, steepness: 0.5 }],
})

test('the box sent holds the crests, the troughs and the push aside; one no wave carries is sent as it is', () => {
  const waves = new WaterSurface(swell(0.5)),
    waved = { ...boxItem({}, true), drawSource: { node: { waves } } } as unknown as BlendGpuItem,
    blendState = blendSceneOf([boxItem({}, true), waved])
  writeKeyRecords(blendState)
  const box = (item: number) => {
    const at = (item * blendState.keyPacked.length) / 2
    return Array.from(blendState.keyPacked.subarray(at, at + 6))
  }
  const { aside } = waves.waveModel
  assert.ok(aside > 0)
  assert.deepEqual(box(0), [-1, -1, -1, 1, 1, 1])
  assert.deepEqual(box(1), [-1 - aside, -1.5, -1 - aside, 1 + aside, 1.5, 1 + aside])
  assert.deepEqual(Array.from(waved.bounds!), [-1, -1, -1, 1, 1, 1], 'its box at rest stands')
})

test('a water more than its waves may move past its box is in view wherever the box lies; any other transmissive item as its box says', () => {
  const away = new Float64Array([50, 50, 50, 51, 51, 51]),
    judged = (more: object, water = true) => {
      const state = axisScene(lcgRandom(3), [away])
      Object.assign(state.blendGpu[0]!, { water, drawSource: { node: { waves: null, ...more } } })
      const { inView } = gpuVerdict(state, [])
      assert.deepEqual(
        Array.from(state.keyPacked.subarray(0, 3)),
        [50, 50, 50],
        'the box orders it',
      )
      return inView
    }
  assert.equal(judged({}), 0)
  for (const more of [{ skeleton: {} }, { morphTargetInfluences: [1] }, { softSource: {} }]) {
    assert.equal(judged(more), 1, `a water with ${Object.keys(more)}`)
    assert.equal(judged(more, false), 0, `a visor behind the camera with ${Object.keys(more)}`)
  }
})

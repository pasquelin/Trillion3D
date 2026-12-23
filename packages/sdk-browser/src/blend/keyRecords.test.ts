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

test('a transmissive item more than its waves may move past its box is in view wherever the box lies, its order the box still gives', () => {
  const away = new Float64Array([50, 50, 50, 51, 51, 51]),
    judged = (fields: object) => {
      const state = axisScene(lcgRandom(3), [away])
      Object.assign(state.blendGpu[0]!, fields)
      const { inView } = gpuVerdict(state, [])
      return [inView, Array.from(state.keyPacked.subarray(0, 6))]
    },
    waves = new WaterSurface(swell(0.5)),
    node = (more: object) => ({ drawSource: { node: { waves: null, ...more } } })
  const box = Array.from(away)
  assert.deepEqual(judged(node({})), [0, box])
  assert.deepEqual(judged(node({ skeleton: {} })), [1, box], 'bones')
  assert.deepEqual(judged(node({ morphTargetInfluences: [1] })), [1, box], 'a morph')
  assert.deepEqual(judged(node({ softSource: {} })), [1, box], 'a soft body')
  assert.equal(judged(node({ skeleton: {}, waves }))[0], 1, 'waves over bones')
  assert.equal(judged(node({ waves }))[0], 0, 'waves alone, their reach in the box')
})

// The items the transparent pass draws (`drawnItems.ts`): every item of the session but those a
// class move retired; the pass turned off leaves its readers what a session that never held a blend
// leaves them.
import test from 'node:test'
import assert from 'node:assert/strict'
import { drawnBlendItems, transparentPassOff } from './drawnItems.ts'
import { frontStamp } from '../lighting/reflections/frontLayer.ts'
import type { WebgpuPagesRuntime } from '../frame/backend/runtime.ts'
import type { BlendGpuItem } from './state.ts'

test('the pass draws every item but those a class move retired', () => {
  const blendGpu = [{}, { retired: true }, {}] as unknown as BlendGpuItem[]
  assert.equal(drawnBlendItems({ blendGpu, retiredItems: 1 }), 2)
  assert.equal(drawnBlendItems({ blendGpu: [], retiredItems: 0 }), 0, 'a session with no blend')
})

test('the pass turned off leaves no run, and a front layer no image drew, as a session that never held a blend', () => {
  const front = { drawn: frontStamp(7), reflected: frontStamp(7), surfaced: frontStamp(6) }
  const rt = {
    gpu: { reflection: { front } },
    blendState: { runCount: 3 },
  } as unknown as WebgpuPagesRuntime
  transparentPassOff(rt)
  assert.equal(
    rt.blendState.runCount,
    0,
    'no run: the water and the translucent light volume read none',
  )
  assert.deepEqual(
    front,
    { drawn: 0, reflected: 0, surfaced: 0 },
    'no image, this one or the one before, is the one that drew it',
  )
  const bare = { gpu: {}, blendState: { runCount: 2 } } as unknown as WebgpuPagesRuntime
  transparentPassOff(bare)
  assert.equal(bare.blendState.runCount, 0, 'a session with no reflection made: no layer to forget')
})

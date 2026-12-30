// The allocation measure first, alone in its process: it sets the optimiser's flags before any code here is compiled.
import { grown, SAMPLES } from '../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { capsuleCasts, capsuleSourcesPlanned } from './planned.ts'

// What every frame's entry asks of the body shadows (`capsuleIndirectPlanned`, `capsuleCastsDirect`)
// — whether an object casts them, whether the frame can draw them — is tested in place, nothing made:
// where each ask made a closure to scan the objects and built the frame's sources only to test them.

/** A session whose cut holds one object casting an indirect body shadow, its depth and flags
 *  made, its shadows on. */
function castingSession() {
  const { device } = fakeDevice()
  const placedSwitches = {
    castCapsuleDirectShadow: false,
    castCapsuleIndirectShadow: true,
    shadowCapsules: [],
    capsuleIndirectShadowMinVisibility: 0.1,
  }
  const node = { placedSwitches, matrixWorld: { elements: new Float64Array(16) } }
  const depth = {},
    views = [{}, {}, {}, {}, {}, {}]
  return {
    context: {},
    layout: {
      selectionRoots: [{ pages: [{ drawSource: { node } }] }],
      ranksEpoch: 0,
      rootIndex: { revision: 0 },
    },
    vis: { gpuHiz: { depth: () => depth } },
    gpu: { device, surfaces: { views: () => views } },
    run: { depthDrawn: false },
    lights: {},
  } as unknown as WebgpuPagesRuntime
}

test('whether an object casts and whether the frame can draw the body shadows is asked allocating nothing', () => {
  const rt = castingSession()
  assert.deepEqual(
    [capsuleCasts(rt, 'indirect'), capsuleCasts(rt, 'direct'), capsuleSourcesPlanned(rt)],
    [true, false, true],
  )
  let other = 0
  const bytes = grown(() => {
    if (!capsuleCasts(rt, 'indirect') || capsuleCasts(rt, 'direct') || !capsuleSourcesPlanned(rt))
      other++
  }, [capsuleCasts, capsuleSourcesPlanned])
  assert.equal(other, 0, 'the same answer at every ask')
  assert.ok(bytes < SAMPLES, `${bytes} bytes over ${SAMPLES} calls`)
})

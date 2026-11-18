// The allocation measure first, alone in its process: it sets the optimiser's flags before any code here is compiled.
import { nothing } from '../../../../../sdk-core/src/runtime/nothing.ts'
import { grown, SAMPLES } from '../../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { installGpuGlobals } from '../../../../../../tests/kit/fakeDevice/globals.ts'
import { WORD_LIGHT_FORMAT } from '../../../gpu/core/lightAtlasFormat.ts'
import { lightingSettings } from './params.fixture.ts'
import { blankShape, sameShape, shapeOf } from './params.ts'
import {
  ensureFieldShadowMasks,
  ensureLighting,
  ensureLightSlots,
  ensureStochastic,
  ensureTracedShadows,
  type FieldShadowMasks,
  type LightingResources,
  type LightSlots,
  type StochasticBuffers,
  type TracedShadowBuffers,
} from './resources.ts'

// The sets of the lighting an image asks at every image — the lighting's own resources, the traced shadows' buffers, the masks
// of the shadows through the distance fields, the light slots' counters, the stochastic light's memory —, found held, are
// answered by the record held for each, the parts of the key compared in place, and their ask is not made: where each image
// made each ask's key, its options, the closure that makes the set and the context of the call it reads, and a new answer.
// The lighting's own resources are found by the shape the image writes in place (`shapeOf`, the state's), compared field by
// field with the copy the set keeps (`sameShape`): where each image made the shape and its text (`JSON.stringify`).

installGpuGlobals()

const device = {
  createBuffer: (descriptor: GPUBufferDescriptor) => ({ ...descriptor, destroy: nothing }),
  createTexture: (descriptor: GPUTextureDescriptor) => ({
    ...descriptor,
    destroy: nothing,
    createView: () => ({}),
  }),
} as unknown as GPUDevice

/** `ask` makes its set, then finds it held at every call: the same answer, nothing allocated. */
function foundHeld<T>(
  name: string,
  ask: (held: T | undefined) => { resources?: T },
  ...hot: ((...args: never[]) => unknown)[]
) {
  const made = ask(undefined).resources
  assert.ok(made, `${name}: made`)
  const found = ask(made)
  assert.equal(found.resources, made, `${name}: the held set`)
  let other = 0
  const bytes = grown(() => {
    if (ask(made) !== found) other++
  }, hot)
  assert.equal(other, 0, `${name}: the same answer at every call`)
  assert.ok(bytes < SAMPLES, `${name}: ${bytes} bytes over ${SAMPLES} calls`)
}

test('the lighting’s own resources keep the shape they are made for: the image’s, written in place after, moves it not', () => {
  const shape = shapeOf(lightingSettings, 1024, false, WORD_LIGHT_FORMAT, blankShape())
  const made = ensureLighting(undefined, device, shape).resources!
  assert.notEqual(made.shape, shape, 'a copy of its own')
  assert.deepEqual(made.shape, shape)
  shapeOf(lightingSettings, 2048, false, WORD_LIGHT_FORMAT, shape)
  assert.equal(made.shape.side, 1024)
  const again = ensureLighting(made, device, shape).resources
  assert.ok(again && again !== made && again.shape.side === 2048, 'made again for the other side')
})

test('each set of the lighting an image asks, found held, is answered allocating nothing', () => {
  const shape = blankShape()
  foundHeld<LightingResources>(
    'the lighting',
    (held) =>
      ensureLighting(
        held,
        device,
        shapeOf(lightingSettings, 1024, false, WORD_LIGHT_FORMAT, shape),
      ),
    ensureLighting,
    shapeOf,
    sameShape,
  )
  foundHeld<TracedShadowBuffers>(
    'the traced shadows',
    (held) => ensureTracedShadows(held, device, 64, 'grey'),
    ensureTracedShadows,
  )
  foundHeld<FieldShadowMasks>(
    'the field shadows’ masks',
    (held) => ensureFieldShadowMasks(held, device, 64, 'colour'),
    ensureFieldShadowMasks,
  )
  foundHeld<LightSlots>(
    'the light slots',
    (held) => ensureLightSlots(held, device, 8),
    ensureLightSlots,
  )
  foundHeld<StochasticBuffers>(
    'the stochastic light',
    (held) => ensureStochastic(held, device, 32, 2, 64, true),
    ensureStochastic,
  )
})

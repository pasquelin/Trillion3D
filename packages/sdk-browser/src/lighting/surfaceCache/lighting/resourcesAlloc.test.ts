// The allocation measure first, alone in its process: it sets the optimiser's flags before any code here is compiled.
import { grown, SAMPLES } from '../../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { installGpuGlobals } from '../../../../../../tests/kit/fakeDevice/globals.ts'
import {
  ensureFieldShadowMasks,
  ensureLightSlots,
  ensureStochastic,
  ensureTracedShadows,
  type FieldShadowMasks,
  type LightSlots,
  type StochasticBuffers,
  type TracedShadowBuffers,
} from './resources.ts'

// The sets of the lighting an image asks at every image — the traced shadows' buffers, the masks of the shadows through the
// distance fields, the light slots' counters, the stochastic light's memory —, found held, are answered by the record held
// for each, the parts of the key compared in place, and their ask is not made: where each image made each ask's key, its
// options, the closure that makes the set and the context of the call it reads, and a new answer. The lighting's own
// resources are keyed by the text of the shape (`shapeKey`), made at each image: not measured here.

installGpuGlobals()

const destroy = () => {}
const device = {
  createBuffer: (descriptor: GPUBufferDescriptor) => ({ ...descriptor, destroy }),
  createTexture: (descriptor: GPUTextureDescriptor) => ({
    ...descriptor,
    destroy,
    createView: () => ({}),
  }),
} as unknown as GPUDevice

/** `ask` makes its set, then finds it held at every call: the same answer, nothing allocated. */
function foundHeld<T>(
  name: string,
  ask: (held: T | undefined) => { resources?: T },
  hot: (...args: never[]) => unknown,
) {
  const made = ask(undefined).resources
  assert.ok(made, `${name}: made`)
  const found = ask(made)
  assert.equal(found.resources, made, `${name}: the held set`)
  let other = 0
  const bytes = grown(() => {
    if (ask(made) !== found) other++
  }, [hot])
  assert.equal(other, 0, `${name}: the same answer at every call`)
  assert.ok(bytes < SAMPLES, `${name}: ${bytes} bytes over ${SAMPLES} calls`)
}

test('each set of the lighting an image asks, found held, is answered allocating nothing', () => {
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

// The allocation measure first, alone in its process: it sets the optimiser's flags before any code here is compiled.
import { grown, SAMPLES } from '../../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import type { PagedShadowProjectionLight } from '../pagedShadow/projection/projectionPass.ts'
import { capsuleLightMask, capsuleSkyShadows, encodeCapsuleSunMasks } from './host.ts'
import { castingSession } from './castingSession.fixture.ts'

// What the body shadows prepare for an image whose objects cast them — the casters listed, their
// shapes and light records written, the sky's pass and the lights' mask handed to the passes that
// call them back — is written into the session's records, nothing made: where each image filtered
// and summed the objects into new lists, made the shapes' ranges, a translation, a record's
// position, the frame's sources and a closure for the sky and for the lights.

const NO_LIGHTS: readonly PagedShadowProjectionLight[] = []

test("an image's body shadows are prepared allocating nothing, the session's passes handed again", () => {
  const { rt, cam, encoder } = castingSession()
  const sky = capsuleSkyShadows(rt, cam),
    mask = capsuleLightMask(rt, cam)
  assert.ok(sky && mask, 'both shadows cast')
  assert.deepEqual([capsuleSkyShadows(rt, cam), capsuleLightMask(rt, cam)], [sky, mask])
  const sunMask = {} as GPUTextureView
  let other = 0
  const bytes = grown(() => {
    if (capsuleSkyShadows(rt, cam) !== sky || capsuleLightMask(rt, cam) !== mask) other++
    encodeCapsuleSunMasks(rt, cam, encoder, NO_LIGHTS, 0, sunMask)
  }, [capsuleSkyShadows, capsuleLightMask, encodeCapsuleSunMasks])
  assert.equal(other, 0, 'the same passes at every image')
  assert.ok(bytes < SAMPLES, `${bytes} bytes over ${SAMPLES} images`)
})

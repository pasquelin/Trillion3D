// The allocation measure first, alone in its process: it sets the optimiser's flags before any code here is compiled.
import { grown, SAMPLES } from '../../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { objectShadowHeldDrawn, objectShadowHoldKey } from './objectShadowHold.ts'
import type { ObjectShadowFrame } from '../../../modules/shadows/engine.ts'

// The hold of the translucent object shadows walks a frame's tuple into numbers held and written
// by index: an image that asks its key and whether the drawn tuple is held allocates nothing, where
// each walk made a closure and the subjects' walk another.

const subject = (lightId: number) => ({
  lightId,
  primitiveId: 7,
  place: 0,
  fade: 0.5,
  projection: {
    resolutionX: 64,
    resolutionY: 32,
    border: 4,
    maxScreenPercent: 1,
    invMaxSubjectDepth: 0.25,
    fadeStart: 0,
    invFadeLength: 0,
    minSubjectZ: 0,
    maxSubjectZ: 1.5,
    directional: true,
    translatedWorldToClipInner: Float64Array.from({ length: 16 }, (_, i) => i * 0.5),
    preShadowTranslation: [0.25, 0, 3],
  },
})

const frame = {
  drawn: true,
  hold: { tuple: [] as number[], epoch: 0 },
  settings: { maxResolution: 2048, perObject: true },
  subjects: [subject(1), subject(2)],
  atlases: {
    slots: [{ atlas: 0, x: 0, y: 0 }, null],
    atlases: [{ side: 256 }],
  },
} as unknown as ObjectShadowFrame

test('an image asks the hold its key and its drawn tuple allocating nothing', () => {
  const epoch = objectShadowHoldKey(frame)
  let moved = 0
  const image = () => {
    if (!objectShadowHeldDrawn(frame) || objectShadowHoldKey(frame) !== epoch) moved++
  }
  const bytes = grown(image, [objectShadowHeldDrawn, objectShadowHoldKey])
  assert.equal(moved, 0, 'the same tuple held at every image')
  assert.ok(bytes < SAMPLES, `${bytes} bytes over ${SAMPLES} images`)
})

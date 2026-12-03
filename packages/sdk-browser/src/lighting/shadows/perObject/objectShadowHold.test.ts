import test from 'node:test'
import assert from 'node:assert/strict'
import { objectShadowHeldDrawn, objectShadowHoldKey } from './objectShadowHold.ts'
import type { ObjectShadowFrame } from '../../../modules/shadows/engine.ts'

test('the hold key moves with the pairs the subjects are, their slots and sizes, the settings and whether the atlases were drawn, and is a tuple compared whole', () => {
  const hold = { tuple: [] as number[], epoch: 0 }
  const frame = (
    drawn: boolean,
    ids: [number, number][],
    { x = 0, resolution = 64, fade = 1, maxResolution = 2048 } = {},
  ) =>
    ({
      drawn,
      hold,
      settings: { maxResolution, perObject: true },
      subjects: ids.map(([lightId, primitiveId]) => ({
        lightId,
        primitiveId,
        place: 0,
        fade,
        projection: {
          resolutionX: resolution,
          resolutionY: resolution,
          border: 4,
          maxScreenPercent: 1,
          invMaxSubjectDepth: 1,
          fadeStart: 0,
          invFadeLength: 0,
          minSubjectZ: 0,
          maxSubjectZ: 1,
          directional: true,
          translatedWorldToClipInner: new Float64Array(16),
          preShadowTranslation: [0, 0, 0],
        },
      })),
      atlases: { slots: ids.map(() => ({ atlas: 0, x, y: 0 })), atlases: [{ side: 256 }] },
    }) as unknown as ObjectShadowFrame
  const base = objectShadowHoldKey(frame(true, [[1, 2]]))
  assert.equal(objectShadowHoldKey(frame(true, [[1, 2]])), base, 'the same tuple holds')
  const moved = (f: ObjectShadowFrame) => {
    const before = objectShadowHoldKey(frame(true, [[1, 2]]))
    const after = objectShadowHoldKey(f)
    assert.notEqual(after, before)
    return after
  }
  moved(frame(false, [[1, 2]]))
  moved(frame(true, [[1, 3]]))
  moved(
    frame(true, [
      [1, 2],
      [4, 5],
    ]),
  )
  moved(frame(true, [[1, 2]], { x: 8 }))
  moved(frame(true, [[1, 2]], { resolution: 128 }))
  moved(frame(true, [[1, 2]], { fade: 0.5 }))
  moved(frame(true, [[1, 2]], { maxResolution: 1024 }))
  // Asked without touching the hold: the drawn tuple is the one kept, another pair is another, and the epoch never moves by the question.
  const epoch = objectShadowHoldKey(frame(true, [[1, 2]]))
  assert.equal(objectShadowHeldDrawn(frame(true, [[1, 3]])), false)
  assert.equal(objectShadowHeldDrawn(frame(true, [[1, 2]])), true)
  assert.equal(objectShadowHoldKey(frame(true, [[1, 2]])), epoch)
})

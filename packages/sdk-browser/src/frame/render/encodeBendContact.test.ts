// The lights the wavefront march serves in an image (`encodeBendContactShadows`): the suns first, in
// the plan's order, then the local lights nearest the eye, `contactShadowMaxLights` at most, a layer
// each, their ranks written for the lit passes in the order of the layers.
import test from 'node:test'
import assert from 'node:assert/strict'
import { bendTargetFor } from '../../lighting/contactShadow/bendTarget.ts'
import { encodeBendContactShadows } from './encodeBendContact.ts'
import { bendScene, RANKS } from './encodeBendContact.fixture.ts'

const NO_RANK = 0xffffffff

// Fails where the local lights are kept in the plan's order or past the most the setting allows,
// or where a rank of an image before is left in a layer no light holds.
test('the suns first, then the nearest local lights, the most the setting allows', () => {
  const scene = bendScene(3)
  scene.hold()
  try {
    const { rt, device, encoder, cam, marched } = scene
    assert.equal(encodeBendContactShadows(rt, device, encoder, cam), 3, 'three marched')
    assert.deepEqual(marched, [0, 1, 2], 'a layer each')
    const { rankWords } = bendTargetFor(rt, device, 64, 32, 1)
    assert.deepEqual(
      [...rankWords.slice(0, 4)],
      [RANKS.sun, RANKS.near, RANKS.mid, NO_RANK],
      'the sun, then the nearest two',
    )
  } finally {
    scene.restore()
  }
})

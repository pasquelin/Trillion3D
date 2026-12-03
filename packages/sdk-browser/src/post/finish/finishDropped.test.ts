// The settings a view's image was finished with are what the view shows once that image is
// submitted (`commitOnSubmit`): a film or blur setting written in the frame a glass first asks its
// shadow, that frame dropped, leaves the view drawn again in it — where the settings recorded as the
// frame was encoded held the view at rest on the image before.
import test from 'node:test'
import assert from 'node:assert/strict'
import { EffectChain } from '../../../../sdk-core/src/world/effect/chain.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { commitSubmitted, dropSubmitted } from '../../gpu/core/frameRetire.ts'
import { drawing, input } from '../../frame/render/encodeEffects.fixture.ts'
import { exposureSettings } from '../exposure/frame.ts'
import { beginFinishScene, encodeFinish, finishMoving } from './frame.ts'

test('a film or blur setting whose frame is dropped draws the view again: it never rests on the settings before', () => {
  const { device } = fakeDevice()
  const rt = drawing(new EffectChain())
  /** An image of the view finished, then submitted or dropped. */
  function image(submitted: boolean) {
    const encoder = device.createCommandEncoder()
    const scene = beginFinishScene(rt, device, encoder, input.color, [8, 4], false)
    encodeFinish(rt, device, encoder, scene, exposureSettings(rt))
    if (submitted) commitSubmitted(encoder)
    else dropSubmitted(encoder)
  }
  image(true)
  assert.equal(finishMoving(rt), false, 'at rest on what it shows')
  for (const moved of [{ vignetteSoftness: 3 }, { gaussianSampleScale: 0.6 }]) {
    Object.assign(rt.context, moved)
    image(false)
    assert.equal(finishMoving(rt), true, `${Object.keys(moved)}: never shown, drawn again`)
    image(true)
    assert.equal(finishMoving(rt), false, `${Object.keys(moved)}: shown`)
  }
})

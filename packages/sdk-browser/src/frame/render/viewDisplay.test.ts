// The vignette and sharpening the drawn view shows: the world's, the camera's blended over them
// where its post-process sets them — written into the finishing's uniform and the lighting's words
// of that view's image alone.
import test from 'node:test'
import assert from 'node:assert/strict'
import { EffectChain } from '../../../../sdk-core/src/world/effect/chain.ts'
import { Camera } from '../../../../sdk-core/src/world/camera/camera.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { drawing, encoder, framed } from './encodeEffects.fixture.ts'
import { finishedGroup } from '../../post/finish/frame.ts'
import { FINISH } from '../../post/finish/finishLayout.ts'
import { fillDirectParams } from './encodeLights.ts'
import { directParams } from './directTiles.ts'
import { DIRECT_AT } from '../../lighting/deferred/view.ts'
import { cameraContext } from './cameraPost.ts'
import type { ViewCamera } from '../../camera/world.ts'

test('the finishing and the lighting take the vignette and sharpening of the drawn view’s camera', () => {
  const { device, buffers } = fakeDevice()
  const rt = drawing(new EffectChain())
  const vignette = () => {
    const { data } = buffers.find(({ label }) => label === 'Trillion3D display finish')!
    return new Float32Array(data.buffer, data.byteOffset, data.byteLength / 4)[FINISH.at.look]
  }
  const { environment } = rt.lights.store
  const sharpness = () => (
    fillDirectParams(rt, rt.run.gate.cam, environment, encoder),
    directParams[DIRECT_AT.sharpness]
  )
  finishedGroup(rt, framed(rt, device), undefined)
  assert.equal(vignette(), Math.fround(0.4), 'the world’s')
  assert.equal(sharpness(), 0)
  const page = new Camera('perspective')
  page.postProcessSettings = { vignette: 1, sharpness: 4 }
  rt.context = cameraContext(rt.context, { drawnFrom: page } as unknown as ViewCamera)
  finishedGroup(rt, framed(rt, device), undefined)
  assert.equal(vignette(), 1, 'the camera’s')
  assert.equal(sharpness(), 4)
})

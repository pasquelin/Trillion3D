// The sky's readers while it is not shown (`skyShown`): the fog lit by no sky light and the bounce
// waiting for no cube — the image of a world whose sky is off —, then the sky's once it lands; and
// the sky's own capture, which warms meanwhile, reading the light and the shade a shown sky's does.
import test from 'node:test'
import assert from 'node:assert/strict'
import { noteFirstImage } from '../../lighting/deferred/compileLedger.ts'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { DEFAULT_SKY_QUALITY } from '../../../../sdk-core/src/modules/sky/engine.ts'
import { skyAtQuality } from '../../../../sdk-core/src/modules/sky/descriptor.ts'
import { cloudShadowStateOf } from '../../frame/render/encodeCloudShadow.ts'
import { readyLight, word } from '../../frame/render/skyFollow.fixture.ts'
import { captureCloudsOf } from './frame/captureCloudsState.ts'
import { skyLightFogOf } from '../../frame/render/skyLightFog.ts'
import { skyLightPending } from '../../frame/render/skyLightState.ts'
import { landSky, skyShown } from './shown.ts'

/** A runtime whose sky light has a cube ready, past its first image: its sky not shown. */
function hiddenLight() {
  const light = readyLight()
  const device = {} as GPUDevice
  noteFirstImage(device)
  Object.assign(light.rt.gpu, { device })
  assert.equal(skyShown(light.rt), false)
  return light
}

test('the fog reads no sky light while the sky is not shown, its light once it is', () => {
  const { rt, state } = hiddenLight()
  const ready = { ...state.capture!.read()!, cubes: [{}] }
  state.capture = { read: () => ready } as never
  const fog = { skyLightScattering: { strength: 1, roughness: 0 } } as never
  assert.equal(skyLightFogOf(rt, fog, { fogReadsSkyLight: true }), undefined, 'none hidden')
  landSky(rt)
  assert.notEqual(skyLightFogOf(rt, fog, { fogReadsSkyLight: true }), undefined, 'lit once shown')
})

test("the bounce waits for no cube of a sky not shown, for its real-time capture's once it is", () => {
  const { rt, state } = hiddenLight()
  state.capture = { read: () => undefined } as never
  assert.equal(skyLightPending(rt), false, 'the image of no sky draws its probes')
  landSky(rt)
  assert.equal(skyLightPending(rt), true, 'shown, its probes wait for its first cube')
})

test("the sky's capture reads the sky light and the clouds' shade whether or not the sky is shown", () => {
  installGpuGlobals()
  const { device } = fakeDevice()
  const { rt, state } = readyLight()
  noteFirstImage(device)
  Object.assign(rt.gpu, { device, deferred: { placeholders: { vsmBlueNoise: {} } } })
  state.params = {} as GPUBuffer
  const shade = { maps: [] } as never
  cloudShadowStateOf(rt).set = shade
  assert.equal(skyShown(rt), false)
  const part = skyAtQuality(word({ clouds: true }), DEFAULT_SKY_QUALITY).clouds!
  const capture = captureCloudsOf(rt, part, [])
  assert.equal(capture.cloudShadow, shade, 'the maps built, not the stand-in')
  assert.equal(
    capture.skyLight.cube,
    state.capture!.read()!.cube,
    "the light's cube, not the stand-in",
  )
})

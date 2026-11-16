// The sky's readers while it is not shown (`skyShown`): the fog lit by no sky light and the bounce
// waiting for no cube — the image of a world whose sky is off —, then the sky's once it lands.
import test from 'node:test'
import assert from 'node:assert/strict'
import { noteFirstImage } from '../../lighting/deferred/compileLedger.ts'
import { readyLight } from '../../frame/render/skyFollow.fixture.ts'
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

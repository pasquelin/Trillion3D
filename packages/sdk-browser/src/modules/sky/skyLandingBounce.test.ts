// The bounce and a sky that lands after the session's first image: while it is not shown the probes
// follow no sky light (`followGlobalLighting` reads none), and its landing is a change of the light
// they hold — the sky's epoch rises once, so the bounce begins its light again. Which images read
// the sky's parts for its landing at all (`skyAwaitsLanding`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { noteFirstImage } from '../../lighting/deferred/compileLedger.ts'
import { followGlobalLighting } from '../../frame/prepare/globalLighting.ts'
import { runtime, SCENE, word } from '../../frame/render/skyFollow.fixture.ts'
import { skyLightStateOf } from '../../frame/render/skyLightState.ts'
import { applySkyToRuntime, skyStateOf } from './frame/encodeCloudsSky.ts'
import { landDueSky, skyAwaitsLanding } from './landing.ts'
import { landSky, skyShown } from './shown.ts'

/** A runtime past its first image, its bounce's colours and loss as an image leaves them. */
function shownOnce() {
  const rt = runtime({})
  const device = {} as GPUDevice
  noteFirstImage(device)
  Object.assign(rt.gpu, { device })
  Object.assign(rt.bounce, { sunColour: 0, skyColour: 0, historyLost: false })
  return rt
}

test('the probes follow no sky light while the sky is not shown, its whole light once it is', () => {
  const rt = shownOnce()
  skyLightStateOf(rt).source = { part: word({ skyLight: true }).skyLight!, position: [0, 0, 0] }
  let discarded = 0
  const probes = { discard: () => void discarded++ }
  assert.equal(skyShown(rt), false)
  followGlobalLighting(rt, probes)
  assert.equal(rt.bounce.skyColour, 0, 'no sky light while hidden')
  landSky(rt)
  followGlobalLighting(rt, probes)
  assert.ok(rt.bounce.skyColour > 0, 'its light once shown')
  assert.equal(
    discarded,
    rt.bounce.historyLost ? 1 : 0,
    'a big change of the lighting, where the setting allows',
  )
})

test("the landing taken at the frame's entry raises the sky's epoch once", () => {
  const rt = shownOnce()
  applySkyToRuntime(rt, word({ skyLight: true, clouds: false }), SCENE)
  assert.equal(skyShown(rt), false, 'given after the first image: not shown')
  const epoch = rt.bounce.skyEpoch
  landDueSky(rt)
  assert.equal(rt.bounce.skyEpoch, epoch, 'none due, nothing moves')
  skyStateOf(rt)!.landingDue = true
  landDueSky(rt)
  assert.equal(skyShown(rt), true, 'shown')
  assert.equal(rt.bounce.skyEpoch, epoch + 1, 'the bounce begins its light again')
  landDueSky(rt)
  assert.equal(rt.bounce.skyEpoch, epoch + 1, 'once')
})

test('a new word given to a sky not shown takes back the landing found due for the word before', () => {
  const rt = shownOnce()
  applySkyToRuntime(rt, word({ skyLight: true, clouds: false }), SCENE)
  skyStateOf(rt)!.landingDue = true
  // A word of its own (`word` resolves a new object), its parts read by no image yet.
  applySkyToRuntime(rt, word({ skyLight: true, clouds: false }), SCENE)
  landDueSky(rt)
  assert.equal(skyShown(rt), false, 'the new word lands only once its own parts are ready')
})

test("only the main view's image of a word followed reads the sky's parts for its landing, until it is due", () => {
  const rt = shownOnce()
  const main = {},
    mirror = {}
  Object.assign(rt, { views: { main, active: main } })
  assert.equal(skyAwaitsLanding(rt), false, 'no word given')
  applySkyToRuntime(rt, word({ skyLight: true, clouds: false }), SCENE)
  assert.equal(skyAwaitsLanding(rt), true, "the main view's image")
  rt.views.active = mirror as never
  assert.equal(skyAwaitsLanding(rt), false, 'a view drawn beside it')
  rt.views.active = main as never
  skyStateOf(rt)!.landingDue = true
  assert.equal(skyAwaitsLanding(rt), false, 'due: no image reads them again')
})

// The clouds of a still view drift and flash by the world's clock: a paused world's stand, as they
// do while a reference stands its clock; their rebuilding after a cut draws on whatever the clock,
// and so do the programs they wait for (`cloudDrawnWith`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { skyAtQuality } from '../../../../sdk-core/src/modules/sky/descriptor.ts'
import { DEFAULT_SKY_QUALITY } from '../../../../sdk-core/src/modules/sky/quality.ts'
import { cloudsMoved } from './encodeClouds.ts'
import { STANDING_ASKS } from '../../diagnostic/why/names.ts'
import { applySkyToRuntime, skyStateOf } from './encodeCloudsSky.ts'
import { runtime, SCENE, word } from './skyFollow.fixture.ts'

test('the clouds drift and flash by the world’s clock: a paused world with wind or a storm reaches a held frame, a running one is drawn on', () => {
  const rt = runtime({})
  applySkyToRuntime(rt, word({ clouds: true }), SCENE)
  skyStateOf(rt)!.sky = skyAtQuality(word({ clouds: true }), DEFAULT_SKY_QUALITY)
  // The view's last image drawn at the world's time 5, long since settled; the hold reads the world's time now.
  Object.assign(rt.gpu, { clouds: { last: { drawn: true, images: 99 } } })
  let now = 5
  Object.assign(rt.run, { drawnTime: 5 })
  Object.assign(rt.context, { worldClock: () => now })
  assert.equal(cloudsMoved(rt), false, 'the world is paused: the wind drifts nothing')
  now = 5.5
  assert.equal(
    cloudsMoved(rt),
    true,
    'the clock moved since the view’s last image: the clouds drifted',
  )
  // A storm flashes by the world's clock too: paused, it stands.
  const material = skyStateOf(rt)!.sky!.clouds!.material as unknown as {
    wind: number[]
    stormAmount: number
  }
  material.wind = [0, 0, 0, 0]
  material.stormAmount = 1
  assert.equal(cloudsMoved(rt), true, 'the storm flashes while the world runs')
  now = 5
  assert.equal(cloudsMoved(rt), false, 'a paused world’s storm stands')
  // A cut leaves the rebuilding unfinished whatever the clock.
  rt.gpu.clouds!.last.images = 3
  assert.equal(cloudsMoved(rt), true)
})

test('while a reference stands the world’s clock, the clouds’ drift leaves the view held, their rebuilding after a cut does not', () => {
  const rt = runtime({})
  applySkyToRuntime(rt, word({ clouds: true }), SCENE)
  skyStateOf(rt)!.sky = skyAtQuality(word({ clouds: true }), DEFAULT_SKY_QUALITY)
  Object.assign(rt.gpu, { clouds: { last: { drawn: true, images: 99 } } })
  Object.assign(rt.run, { drawnTime: 5, gate: { hold: { asks: STANDING_ASKS } } })
  Object.assign(rt.context, { worldClock: () => 5.5 })
  assert.equal(cloudsMoved(rt), false, 'the drift is the clock’s alone')
  rt.gpu.clouds!.last.images = 3
  assert.equal(cloudsMoved(rt), true, 'a cut’s rebuilding is work')
})

test('a view whose cloud programs compile, started after the first image, is drawn on until they land', () => {
  const rt = runtime({})
  Object.assign(rt.gpu, { clouds: { last: { drawn: false, images: 0, waits: true } } })
  assert.equal(cloudsMoved(rt), true, 'no cloud drawn yet: drawn on for them')
  rt.gpu.clouds!.last.waits = false
  assert.equal(cloudsMoved(rt), false, 'nothing waited for, nothing drawn: at rest')
})

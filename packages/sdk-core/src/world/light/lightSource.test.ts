// What a light carries of its classic shadow's filter (`shadowBias`, `shadowSlopeBias`, `shadowSharpen`), of its fade before its draw
// distance (`maxDistanceFadeRange`) and of its source (a rect's barn doors and picture, a point or spot's light profile): each at its
// default, written to the light's record only where it differs and on the kinds that have it, kept by a copy and by a light built from
// a record, and a write heard by the world — a picture's own writes too.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Light } from './light.ts'
import { lampRecord, lightFromRecord } from './lightRecord.ts'
import { Group } from '../object/object3d.ts'
import { countingLink } from '../object/sceneLink.fixture.ts'
import { Texture } from '../texture/texture.ts'
import { validateSceneLight } from '../../scene/light/validate.ts'

const record = (light: Light) => {
  light.updateMatrixWorld(true)
  return lampRecord(light, 'l', () => 10)!
}

test('a light’s filter, fade and source sit at their defaults, and a light at them records none of them', () => {
  const lamp = new Light('point')
  assert.deepEqual(
    [lamp.shadowBias, lamp.shadowSlopeBias, lamp.shadowSharpen, lamp.maxDistanceFadeRange],
    [0.5, 0.5, 0, 0],
  )
  assert.deepEqual([lamp.barnDoorAngle, lamp.barnDoorLength], [88, 0.2])
  assert.deepEqual(
    [
      lamp.iesProfile,
      lamp.useIesBrightness,
      lamp.iesBrightnessScale,
      lamp.iesBrightness,
      lamp.sourceTexture,
    ],
    [null, false, 1, 0, null],
  )
  const fields = [
    'shadowBias',
    'shadowSlopeBias',
    'shadowSharpen',
    'maxDistanceFadeRange',
    'barnDoorAngle',
    'barnDoorLength',
    'iesProfile',
    'sourceTexture',
  ]
  for (const kind of ['point', 'spot', 'rectArea', 'directional']) {
    const held = record(new Light(kind))
    assert.deepEqual(
      fields.filter((field) => field in held),
      [],
      kind,
    )
  }
})

test('a light’s classic filter and its fade reach its record, its doors a rect’s alone', () => {
  const lamp = new Light('point', {
    shadowBias: 1,
    shadowSlopeBias: 2,
    shadowSharpen: 0.3,
    maxDrawDistance: 50,
    maxDistanceFadeRange: 10,
  })
  const held = record(lamp)
  assert.deepEqual(
    [
      held.shadowBias,
      held.shadowSlopeBias,
      held.shadowSharpen,
      held.maxDrawDistance,
      held.maxDistanceFadeRange,
    ],
    [1, 2, 0.3, 50, 10],
  )
  lamp.barnDoorAngle = 20
  assert.equal(record(lamp).barnDoorAngle, undefined, 'a point has no door')
  const panel = new Light('rectArea', { barnDoorAngle: 30, barnDoorLength: 0.4 })
  assert.deepEqual([record(panel).barnDoorAngle, record(panel).barnDoorLength], [30, 0.4])
  validateSceneLight(record(panel))
  validateSceneLight(held)
})

test('a profile is read toward the light’s target and round its node’s up, a point’s as a spot’s; its brightness switches ride with it', () => {
  for (const kind of ['point', 'spot']) {
    const lamp = new Light(kind, {
      position: [0, 3, 0],
      target: [0, 0, 0],
      iesProfile: 'light-profile-0123456789abcdef.bin',
    })
    lamp.rotation.x = Math.PI / 2
    const held = record(lamp)
    assert.equal(held.iesProfile, 'light-profile-0123456789abcdef.bin')
    assert.deepEqual(held.direction, [0, -1, 0])
    assert.ok(Math.abs(held.emitterAxis![2]! - 1) < 1e-9, `${held.emitterAxis}`)
    validateSceneLight(held)
  }
  // A node whose up is the way it shines reads the profile round its right instead.
  const straight = new Light('point', { position: [0, 3, 0], target: [0, 6, 0], iesProfile: 'p' })
  assert.deepEqual(record(straight).emitterAxis, [1, 0, 0])
  validateSceneLight(record(straight))
  straight.useIesBrightness = true
  straight.iesBrightnessScale = 2
  straight.iesBrightness = 1200
  const bright = record(straight)
  assert.deepEqual(
    [bright.useIesBrightness, bright.iesBrightnessScale, bright.iesBrightness],
    [true, 2, 1200],
  )
  straight.iesProfile = null
  assert.equal(record(straight).iesProfile, undefined)
  assert.throws(
    () => (straight.iesProfile = ''),
    /^TypeError: light\.iesProfile: must be a string of at least one character/,
  )
  assert.equal(
    record(new Light('rectArea', { iesProfile: 'p' })).iesProfile,
    undefined,
    'a rect has none',
  )
})

test('a rect’s picture is its texture’s, named by the texture’s id while it has an image', () => {
  const picture = new Texture({ width: 4, height: 2 })
  const panel = new Light('rectArea', { sourceTexture: picture })
  assert.equal(panel.sourceTexture, picture)
  assert.equal(record(panel).sourceTexture, picture.id)
  assert.equal(
    record(new Light('rectArea', { sourceTexture: new Texture() })).sourceTexture,
    undefined,
    'no image, no picture',
  )
  assert.equal(
    record(new Light('spot', { sourceTexture: picture })).sourceTexture,
    undefined,
    'a spot has no face',
  )
  assert.throws(() => (panel.sourceTexture = {} as Texture), /sourceTexture expects a texture/)
})

test('a copy and a light built from a record keep the filter, the doors and the profile', () => {
  const picture = new Texture({ width: 4, height: 2 })
  const panel = new Light('rectArea', {
    barnDoorAngle: 10,
    shadowSharpen: 0.5,
    sourceTexture: picture,
  })
  const copied = new Light('rectArea').copy(panel)
  assert.deepEqual(
    [copied.barnDoorAngle, copied.shadowSharpen, copied.sourceTexture],
    [10, 0.5, picture],
  )
  const lamp = new Light('spot', {
    position: [0, 3, 0],
    iesProfile: 'p',
    useIesBrightness: true,
    iesBrightness: 900,
    shadowBias: 2,
  })
  const rebuilt = lightFromRecord(record(lamp))
  assert.deepEqual(
    [rebuilt.iesProfile, rebuilt.useIesBrightness, rebuilt.iesBrightness, rebuilt.shadowBias],
    ['p', true, 900, 2],
  )
  const door = lightFromRecord(record(panel))
  assert.deepEqual([door.barnDoorAngle, door.shadowSharpen], [10, 0.5])
})

test('a write of them reaches the world, and so does a write of the picture while the light is in one', () => {
  const picture = new Texture({ width: 4, height: 2 })
  const panel = new Light('rectArea', { sourceTexture: picture })
  const scene = new Group(),
    { link, heard } = countingLink()
  scene._link = link
  scene.add(panel)
  for (const write of [
    () => (panel.shadowSharpen = 0.2),
    () => (panel.barnDoorLength = 0.3),
    () => (panel.useIesBrightness = true),
    () => (panel.iesProfile = 'p'),
    () => (picture.needsUpdate = true),
  ]) {
    const before = heard.length
    write()
    assert.equal(heard.length, before + 1)
  }
  const other = new Texture({ width: 1, height: 1 })
  panel.sourceTexture = other
  const before = heard.length
  picture.needsUpdate = true
  assert.equal(heard.length, before, 'the picture it no longer holds is no longer heard')
  other.needsUpdate = true
  assert.equal(heard.length, before + 1)
  scene.remove(panel)
  other.needsUpdate = true
  assert.equal(heard.length, before + 1, 'out of a world, no picture is heard')
})

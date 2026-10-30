import test from 'node:test'
import assert from 'node:assert/strict'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { light } from '../../../../sdk-core/src/world/light/light.ts'
import { sceneWithLoads } from './savedScene.fixture.ts'
import { offsetSwitchesSet } from '../../../../sdk-core/src/world/object/offsetSwitches.ts'
import { wearOffsets } from './offsets.ts'

test('the air a directional light lights is saved: its index, and whether it is a candidate', async () => {
  const scene = sceneWithLoads([])
  scene.add(
    light.directional({ atmosphereSunIndex: 1 }),
    light.directional({ atmosphereSun: false }),
    light.directional(),
  )
  const saved = JSON.parse(JSON.stringify(scene.toJSON()))
  const again = sceneWithLoads([])
  await again.fromJSON(saved)
  const lamps = again.children as ReturnType<typeof light.directional>[]
  const air = lamps.flatMap((lamp) => [lamp.atmosphereSunIndex, lamp.atmosphereSun])
  assert.deepEqual(air, [1, true, 0, false, 0, true], 'each light’s index, then whether it is one')
  assert.deepEqual(again.toJSON(), saved)
})

test('a light’s temperature, fall-off and shares, and a sun’s disk tint and air switches, are saved', async () => {
  const scene = sceneWithLoads([])
  const sun = light.directional({
    useTemperature: true,
    temperatureKelvin: 4200,
    shadowsAir: true,
    transmittancePerPixel: true,
    forwardShadingPriority: 2,
    sunDiskTint: [1, 0.5, 0.25],
  })
  const lamp = light.point({ inverseSquared: false, radialExponent: 3, diffuseShare: 0.5 })
  scene.add(sun, light.directional(), lamp)
  const saved = JSON.parse(JSON.stringify(scene.toJSON()))
  const again = sceneWithLoads([])
  await again.fromJSON(saved)
  const [back, plain, own] = again.children as ReturnType<typeof light.directional>[]
  assert.deepEqual(
    [back.useTemperature, back.temperatureKelvin, back.shadowsAir, back.transmittancePerPixel],
    [true, 4200, true, true],
  )
  assert.deepEqual(back.sunDiskTint.toArray(), [1, 0.5, 0.25])
  assert.equal(back.forwardShadingPriority, 2)
  assert.deepEqual(
    [plain.useTemperature, plain.temperatureKelvin, plain.shadowsAir, plain.sunDiskTint.r],
    [false, 6500, false, 1],
    'a light that sets none is saved with none',
  )
  assert.deepEqual([own.inverseSquared, own.radialExponent, own.diffuseShare], [false, 3, 0.5])
  assert.equal('inverseSquared' in saved.children[1].light, false, 'the default is not written')
  assert.deepEqual(again.toJSON(), saved)
})

test('an object that lets the contact shadow rays through is saved with the world, one that stops them saves nothing of it', async () => {
  const scene = sceneWithLoads([])
  const ghost = object.mesh(geometry.box(1, 1, 1))
  ghost.name = 'ghost'
  ghost.castContactShadow = false
  const floor = object.mesh(geometry.box(1, 1, 1))
  floor.name = 'floor'
  scene.add(ghost, floor)
  const saved = JSON.parse(JSON.stringify(scene.toJSON()))
  const [savedGhost, savedFloor] = saved.children
  assert.equal(savedGhost.castContactShadow, false)
  assert.equal('castContactShadow' in savedFloor, false, 'the default is not written')
  const again = sceneWithLoads([])
  await again.fromJSON(saved)
  assert.deepEqual(
    again.children.map((child: { castContactShadow: boolean }) => child.castContactShadow),
    [false, true],
  )
})

test('an object that leaves the distance fields’ scene is saved with the world, one that is in it saves nothing of it', async () => {
  const scene = sceneWithLoads([])
  const out = object.mesh(geometry.box(1, 1, 1))
  out.affectDistanceFieldLighting = false
  scene.add(out, object.mesh(geometry.box(1, 1, 1)))
  const saved = JSON.parse(JSON.stringify(scene.toJSON()))
  assert.equal(saved.children[0].affectDistanceFieldLighting, false)
  assert.equal(
    'affectDistanceFieldLighting' in saved.children[1],
    false,
    'the default is not written',
  )
  const again = sceneWithLoads([])
  await again.fromJSON(saved)
  assert.deepEqual(
    again.children.map(
      (child: { affectDistanceFieldLighting: boolean }) => child.affectDistanceFieldLighting,
    ),
    [false, true],
  )
})

test('an object’s lighting channels and owner switches, and a light’s channels, are saved with the world, the defaults not written', async () => {
  const scene = sceneWithLoads([])
  const hands = object.mesh(geometry.box(1, 1, 1))
  hands.name = 'hands'
  hands.lightingChannels = { channel0: false, channel1: true, channel2: true }
  hands.onlyOwnerSee = true
  const body = object.mesh(geometry.box(1, 1, 1))
  body.name = 'body'
  body.ownerNoSee = true
  const floor = object.mesh(geometry.box(1, 1, 1))
  floor.name = 'floor'
  const lamp = light.point()
  lamp.lightingChannels = { channel0: true, channel1: true, channel2: false }
  scene.add(hands, body, floor, lamp)
  const saved = JSON.parse(JSON.stringify(scene.toJSON()))
  const [savedHands, savedBody, savedFloor, savedLamp] = saved.children
  assert.deepEqual(savedHands.lightingChannels, { channel0: false, channel1: true, channel2: true })
  assert.equal(savedHands.onlyOwnerSee, true)
  assert.equal(savedBody.ownerNoSee, true)
  for (const key of ['lightingChannels', 'ownerNoSee', 'onlyOwnerSee'])
    assert.equal(key in savedFloor, false, `${key}: the default is not written`)
  assert.deepEqual(savedLamp.lightingChannels, { channel0: true, channel1: true, channel2: false })
  const again = sceneWithLoads([])
  await again.fromJSON(saved)
  const [h, b, f, l] = again.children as (typeof hands)[]
  assert.deepEqual(h.lightingChannels, hands.lightingChannels)
  assert.deepEqual(
    [h.onlyOwnerSee, h.ownerNoSee, b.ownerNoSee, f.ownerNoSee],
    [true, false, true, false],
  )
  assert.deepEqual(l.lightingChannels, lamp.lightingChannels)
  assert.deepEqual(again.toJSON(), saved)
})

test('a node given a saved switch it refuses keeps every switch it had, the first and the last alike', () => {
  const node = object.mesh(geometry.box(1, 1, 1))
  node.holdout = true
  node.lightingChannels = { channel0: false, channel1: true, channel2: false }
  const before = { ...offsetSwitchesSet(node) }
  for (const bad of [
    { worldPositionOffsetDisableDistance: -1 },
    { shadowCacheInvalidation: 'sometimes' },
    { lightingChannels: { channel0: true } },
    { firstPerson: true, firstPersonWorldSpaceRepresentation: true },
    { ownerNoSee: 1 },
  ])
    assert.throws(
      () => wearOffsets(node, { evaluateWorldPositionOffset: false, ...bad } as never),
      RangeError,
    )
  assert.deepEqual(offsetSwitchesSet(node), before, 'a refused set writes none of its switches')
})

test('an object held out of the image’s alpha is saved with the world, one that is not saves nothing of it', async () => {
  const scene = sceneWithLoads([])
  const wall = object.mesh(geometry.box(1, 1, 1))
  wall.name = 'wall'
  wall.holdout = true
  const floor = object.mesh(geometry.box(1, 1, 1))
  floor.name = 'floor'
  scene.add(wall, floor)
  const saved = JSON.parse(JSON.stringify(scene.toJSON()))
  const [savedWall, savedFloor] = saved.children
  assert.equal(savedWall.holdout, true)
  assert.equal('holdout' in savedFloor, false)
  const again = sceneWithLoads([])
  await again.fromJSON(saved)
  assert.deepEqual(
    again.children.map((child: { holdout: boolean }) => child.holdout),
    [true, false],
  )
})

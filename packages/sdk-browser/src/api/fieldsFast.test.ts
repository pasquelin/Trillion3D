// What a write by name reaches — a mesh, a light, a material, an effect pass — holds what its twin
// written through its typed members holds: the same own members, on one V8 map, fast; a world and
// its physics, the members they held. The fields family writes through the members a page's code writes and installs
// nothing on the object: a member of its own, or an accessor, would part the two maps; a member
// deleted would make the object a dictionary, every read of it a lookup by name. On a world
// `createWorld` made, which its calls by name reach. An object its maker made with options holds
// what its twin made bare and written after holds, in any order.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { geometry } from '../../../sdk-core/src/world/geometry/index.ts'
import { light } from '../../../sdk-core/src/world/light/light.ts'
import { material } from '../../../sdk-core/src/world/material/index.ts'
import { Mesh } from '../../../sdk-core/src/world/object/mesh.ts'
import { EffectChain, type EffectPass } from '../../../sdk-core/src/world/effect/index.ts'
import { fieldPasses } from '../../../sdk-core/src/world/fields/fieldOwners.ts'
import { FIELD_KINDS } from '../../../sdk-core/src/world/fields/fieldTables.ts'
import type { FieldTarget } from '../../../sdk-core/src/world/fields/fieldTypes.ts'
import { installGpuGlobals } from '../../../../tests/kit/fakeDevice/globals.ts'
import { BACKEND } from '../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { fakeDevice } from '../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { dictionaries, sameMap } from '../../../math/src/fastProperties.fixture.ts'
import { canvasOf } from '../session/world/engineWorld.fixture.ts'
import { createWorld } from '../session/world/world.ts'
import { worldPartsOf } from '../session/world/session.ts'
import { fields } from './fieldsFamily.ts'
import { fieldMakers } from './fieldMakers.fixture.ts'

/** A world `createWorld` makes on a mock device, its page leading it, disposed after `t`. */
function madeWorld(t: TestContext) {
  t.mock.method(console, 'error', () => {})
  t.mock.method(console, 'warn', () => {})
  installGpuGlobals()
  t.mock.method(globalThis, 'fetch', async () => new Response('', { status: 404 }))
  const gpu = fakeDevice(BACKEND)
  const world = createWorld(canvasOf(gpu.device), { interactive: false, device: gpu.device })
  t.after(() => world.dispose())
  return world
}

/** Each own member of `object`, by its key, as a descriptor says it — a value or an accessor, and
 *  its flags —, never its value: what a twin made the same way holds alike. */
const layoutOf = (object: object) =>
  Reflect.ownKeys(object).map((key) => {
    const { writable, enumerable, configurable, get, set } = Reflect.getOwnPropertyDescriptor(
      object,
      key,
    )!
    return [String(key), writable, enumerable, configurable, typeof get, typeof set]
  })

type Type = keyof typeof FIELD_KINDS
type Fields = Awaited<ReturnType<typeof fields>>

/** Writes `field` of `twin` as a page's code does, the value as it came: assigned — none spelt
 *  `undefined`, as a page's code unsets a field, where a write by name spells it JSON's `null`. A
 *  light's or an outline's colour is left out: its member holds it and has no setter, so a page
 *  sets it in place, which adds nothing to the object's own members — what the twin, left as it
 *  was, stands for. */
function pageWrite(type: Type, twin: FieldTarget, field: string, value: unknown) {
  const kinds: Readonly<Record<string, unknown>> = FIELD_KINDS[type]
  if (type !== 'Material' && kinds[field] === 'color') return
  ;(twin as unknown as Record<string, unknown>)[field] = value ?? undefined
}

/** Writes `field` of `named` by name and of `twin` as a page's code does, one value. */
function bothWrite(
  byName: Fields,
  type: Type,
  [named, twin]: FieldTarget[],
  field: string,
  value: unknown,
) {
  byName.set(named!, field, value)
  pageWrite(type, twin!, field, value)
}

test('a write by name installs nothing: a mesh, a light, a material and each effect pass hold what their twin a page wrote holds, on one map; the running physics and the world’s switches what they held', async (t) => {
  const world = madeWorld(t)
  const byName = await fields()
  const paints = [material.meshPhysical(), material.meshPhysical()]
  const lamps = [light.spot(), light.spot()]
  const meshes = paints.map((paint) => new Mesh(geometry.box(1, 1, 1), paint))
  world.scene.add(meshes[0]!, meshes[1]!, lamps[0]!, lamps[1]!)
  // Each pass twice, every one in a chain, as `world.effects` holds them.
  const made = fieldPasses()
  const passes = {
    Bloom: [made.Bloom(), made.Bloom()],
    DepthOfField: [made.DepthOfField(), made.DepthOfField()],
    MotionBlur: [made.MotionBlur(), made.MotionBlur()],
    Outline: [made.Outline(), made.Outline()],
  } as const
  new EffectChain(() => {}, Object.values(passes).flat() as EffectPass[])
  // What a world's settings and physics by name write: its physics handle, and its switches — a
  // placed setting through its member (`pixelError`, `bounce`, `temporalAntialiasing`).
  const written = { physics: world.physics, switches: worldPartsOf(world)!.switches }
  const layouts = () =>
    Object.values(written).map((one) => [layoutOf(one), layoutOf(Object.getPrototypeOf(one))])
  const before = layouts()
  const pairs: [Type, FieldTarget[]][] = [
    ['Material', paints],
    ['Light', lamps],
    ['Mesh', meshes],
    ...Object.entries(passes).map(([type, pair]): [Type, FieldTarget[]] => [
      type as Type,
      [...pair],
    ]),
  ]
  // Every field as it reads — a field only declared written too —, then new values, `null` among them.
  for (const [type, pair] of pairs)
    for (const field of Object.keys(FIELD_KINDS[type]))
      bothWrite(byName, type, pair, field, byName.get(pair[0]!, field))
  bothWrite(byName, 'Material', paints, 'translucentDirectionalLightShadowQuality', 1)
  bothWrite(byName, 'Material', paints, 'sheenColor', [1, 0, 0])
  bothWrite(byName, 'Material', paints, 'albedo', null)
  bothWrite(byName, 'Light', lamps, 'intensity', 8)
  bothWrite(byName, 'Light', lamps, 'color', [1, 0.5, 0])
  bothWrite(byName, 'Mesh', meshes, 'castShadow', false)
  const channels = { channel0: false, channel1: true, channel2: true }
  bothWrite(byName, 'Mesh', meshes, 'lightGroups', channels)
  bothWrite(byName, 'Light', lamps, 'lightGroups', channels)
  bothWrite(byName, 'Bloom', [...passes.Bloom], 'intensity', 1.5)
  bothWrite(byName, 'DepthOfField', [...passes.DepthOfField], 'petzvalExclusionBox', [0.25, 0.5])
  bothWrite(byName, 'MotionBlur', [...passes.MotionBlur], 'motionBlurTargetFrameRate', 60)
  bothWrite(byName, 'Outline', [...passes.Outline], 'thickness', 6)
  byName.set(passes.Outline[0], 'color', '#00ff00')
  byName.physics.set(world, 'timeScale', 0.5)
  byName.physics.set(world, 'simulationRange', 80)
  for (const [family, field, value] of [
    ['cut', 'pixelError', 2],
    ['indirectLight', 'bounce', false],
    ['temporal', 'temporalAntialiasing', 'low'],
  ] as const) {
    byName.settings.set(world, family, field, value)
    assert.equal(byName.settings.get(world, family, field), value, `${field} written`)
    byName.settings.set(world, family, field, null)
  }
  assert.deepEqual(
    [byName.get(paints[0]!, 'sheenColor'), lamps[0]!.color.toArray(), world.physics.timeScale],
    [[1, 0, 0], [1, 0.5, 0], 0.5],
    'written',
  )
  assert.deepEqual(
    [meshes[0]!.lightGroups, passes.DepthOfField[0].petzvalExclusionBox],
    [channels, [0.25, 0.5]],
    'written',
  )
  const twins: Record<string, readonly [object, object]> = {
    mesh: [meshes[0]!, meshes[1]!],
    light: [lamps[0]!, lamps[1]!],
    material: [paints[0]!, paints[1]!],
    ...passes,
  }
  for (const [name, [named, typed]] of Object.entries(twins)) {
    assert.deepEqual(layoutOf(named), layoutOf(typed), `${name}: the same own members`)
    assert.ok(sameMap(named, typed), `${name}: one map`)
  }
  assert.deepEqual(layouts(), before, 'the physics and the switches: the members they held')
  const named = Object.entries(twins).map(([name, [one]]) => [name, one])
  assert.deepEqual(dictionaries({ ...Object.fromEntries(named), ...written }), [])
})

test('a world createWorld made is read and written by name at the call, and refused once disposed', async (t) => {
  const world = madeWorld(t)
  const byName = await fields()
  byName.settings.set(world, 'film', 'filmGrainIntensity', 0.25)
  assert.equal(world.film.filmGrainIntensity, 0.25, 'the family’s own accessor reads it')
  world.film = { filmGrainIntensity: 0.5 }
  assert.equal(byName.settings.get(world, 'film', 'filmGrainIntensity'), 0.5)
  byName.physics.set(world, 'paused', true)
  assert.equal(world.physics.paused, true)
  world.dispose()
  assert.throws(() => byName.settings.set(world, 'film', 'filmGrainIntensity', 1), /World disposed/)
  assert.throws(() => byName.physics.set(world, 'paused', false), /World disposed/)
  assert.equal(world.physics.paused, true, 'nothing written')
})

/** The options every maker is given, each its own fields of them alone, and a twin it made bare is
 *  written, in reverse order: a material's own fields, those it only declares and its kinds'
 *  parameters; a light's numbers and switches; each pass's numbers. */
const MADE_WITH: Readonly<Record<string, unknown>> = {
  roughness: 0.5,
  opacityMaskClipValue: 0.2,
  density: 3,
  ior: 1.4,
  size: 2,
  physics: 'wood',
  intensity: 3,
  outerConeAngle: 0.3,
  shadowBias: 1,
  castShadow: false,
  mobility: 'movable',
  threshold: 0.5,
  focusDistance: 3,
  amount: 0.5,
  max: 10,
  thickness: 4,
}

test('an object made with options holds what its twin made bare and written after holds, in any order, on one map', () => {
  const makers = fieldMakers()
  for (const [name, make, type] of makers) {
    const own = Object.entries(MADE_WITH).filter(([field]) =>
      Object.hasOwn(FIELD_KINDS[type], field),
    )
    const [made, twin] = [make(Object.fromEntries(own)), make()]
    for (const [field, value] of own.reverse())
      (twin as unknown as Record<string, unknown>)[field] = value
    assert.deepEqual(layoutOf(made), layoutOf(twin), `${name}: the same own members`)
    assert.ok(sameMap(made, twin), `${name}: one map`)
    assert.deepEqual(dictionaries({ made, twin }), [], name)
  }
  assert.ok(makers.length > 25, `${makers.length} makers`)
})

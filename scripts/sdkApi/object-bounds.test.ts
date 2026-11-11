// Every bound the LLM kit publishes of an object's numbers (`OBJECT_DEFAULTS_SCHEMA.fields`) is one
// the engine's own checks hold: a light's validation (`validateSceneLight`) or a node's switch takes
// a value at each bound, or just inside an open one, and refuses one just past it — the bounds read
// from the rules those checks read (`FIELD_RANGES`, `WORLD_PHYSICS_RULES`, the physics budget's
// `PHYSICS_BUDGET_RULES`), never a copy of them. A material's are its declared rules', which its
// write by name refuses past; an effect pass's the ones its members resolve each write by, a list's
// numbers each.
import test from 'node:test'
import assert from 'node:assert/strict'
import { OBJECT_DEFAULTS_SCHEMA } from '../../packages/sdk-core/src/llm/objectDefaultsSchema.ts'
import type { ObjectFieldSchema } from '../../packages/sdk-core/src/llm/types.ts'
import type { SceneLight } from '../../packages/sdk-core/src/scene/light/contracts.ts'
import { validateSceneLight } from '../../packages/sdk-core/src/scene/light/validate.ts'
import { LIGHT_NUMBER_RULES } from '../../packages/sdk-core/src/scene/light/lightNumberRules.ts'
import { OBJECT_SWITCH_RULES } from '../../packages/sdk-core/src/world/object/offsetSwitches.ts'
import { OBJECT_CAPSULE_SHADOW_RULES } from '../../packages/sdk-core/src/contracts/capsuleShadowOptions.ts'
import { light } from '../../packages/sdk-core/src/world/light/light.ts'
import { Mesh } from '../../packages/sdk-core/src/world/object/mesh.ts'
import { geometry } from '../../packages/sdk-core/src/world/geometry/index.ts'
import { material } from '../../packages/sdk-core/src/world/material/index.ts'
import { resolveVolumeMaterial } from '../../packages/sdk-core/src/contracts/volumeMaterial.ts'
import { fields } from '../../packages/sdk-browser/src/api/fieldsFamily.ts'
import { physicsState } from '../../packages/sdk-browser/src/physics/worldPhysicsState.ts'
import { createWorldPhysics } from '../../packages/sdk-browser/src/physics/worldPhysics.ts'
import { Camera } from '../../packages/sdk-core/src/world/camera/camera.ts'
import { DEFAULT_PHYSICS_BUDGET } from '../../packages/sdk-core/src/physics/options.ts'
import { Object3D } from '../../packages/sdk-core/src/world/object/object3d.ts'
import { WorldClock } from '../../packages/sdk-browser/src/session/world/frames/worldClock.ts'
import { WorldListener } from '../../packages/sdk-browser/src/audio/listener.ts'
import { fieldPasses } from '../../packages/sdk-core/src/world/fields/fieldOwners.ts'
import { FIELD_RANGES, mergedRules } from '../../packages/sdk-core/src/world/fields/fieldRanges.ts'

/** Each effect pass, by the type its table names, made of no option. */
const PASSES = fieldPasses()

/** A type whose bounds are tried. */
type Bounded =
  | 'Light'
  | 'Mesh'
  | 'Material'
  | 'WorldPhysicsOptions'
  | 'PhysicsFields'
  | 'WorldClock'
  | 'WorldListener'
  | keyof typeof PASSES

/** What a value is tried as, and whether the check should take it. */
type Probe = readonly [value: number, takes: boolean]

/** The values that try `schema`'s bounds: each closed end taken and refused just past, each open
 *  end refused and taken just inside, a whole number refused between two. */
function probes(schema: ObjectFieldSchema): Probe[] {
  const whole = schema.type === 'integer'
  const step = (at: number) => (whole ? 1 : Math.max(Math.abs(at) * 1e-9, 1e-9))
  const { minimum, exclusiveMinimum, maximum, exclusiveMaximum } = schema
  const out: Probe[] = []
  if (minimum !== undefined) out.push([minimum, true], [minimum - step(minimum), false])
  if (exclusiveMinimum !== undefined)
    out.push([exclusiveMinimum, false], [exclusiveMinimum + step(exclusiveMinimum), true])
  if (maximum !== undefined) out.push([maximum, true], [maximum + step(maximum), false])
  if (exclusiveMaximum !== undefined)
    out.push([exclusiveMaximum, false], [exclusiveMaximum - step(exclusiveMaximum), true])
  const low = minimum ?? exclusiveMinimum ?? (maximum ?? exclusiveMaximum)! - 2
  if (whole) out.push([low + 0.5, false])
  return out
}

/** The bounded fields `type` publishes, by name. */
const bounded = (type: Bounded) =>
  Object.entries(OBJECT_DEFAULTS_SCHEMA.fields[type]).filter(([, schema]) =>
    [schema.minimum, schema.exclusiveMinimum, schema.maximum, schema.exclusiveMaximum].some(
      (bound) => bound !== undefined,
    ),
  ) as [string, ObjectFieldSchema][]

/** Whether `run` passes, not throwing. */
function passes(run: () => void) {
  try {
    run()
    return true
  } catch {
    return false
  }
}

/** The lights a field of the record is tried on, each whole as the validation takes it: a field is
 *  checked on the first that takes a value inside its bounds. */
const BASE = { id: 'l', color: [1, 1, 1], intensity: 1, castsShadow: false }
const AT = { position: [0, 0, 0], range: 10 }
const LIGHTS = [
  { ...BASE, kind: 'directional', direction: [0, -1, 0] },
  { ...BASE, ...AT, kind: 'point' },
  { ...BASE, ...AT, kind: 'spot', direction: [0, -1, 0], outerConeAngle: 1 },
  { ...BASE, ...AT, kind: 'rect', direction: [0, 0, -1], right: [1, 0, 0], size: [1, 1] },
].flatMap((one) => [
  one,
  { ...one, lightFunction: 'm' },
  { ...one, iesProfile: 'p', emitterAxis: [1, 0, 0] },
]) as unknown as SceneLight[]

/** `field` written `value` into `record`: a rectangle's sides are its `size`. */
const written = (record: SceneLight, field: string, value: number): SceneLight =>
  field === 'width' || field === 'height'
    ? { ...record, size: field === 'width' ? [value, 1] : [1, value] }
    : ({ ...record, [field]: value } as SceneLight)

/** Whether the light's validation takes `value` for `field`, on the first light that takes `inside`. */
function lightTakes(field: string, inside: number) {
  const base = LIGHTS.find((one) => passes(() => validateSceneLight(written(one, field, inside))))
  assert.ok(base, `${field}: no light takes ${inside}`)
  return (value: number) => passes(() => validateSceneLight(written(base, field, value)))
}

/** Whether a node's switch `field` takes `value`, written on a fresh `make()`. */
const switchTakes = (make: () => object, field: string) => (value: number) =>
  passes(() => void ((make() as Record<string, unknown>)[field] = value))

/** A value inside `schema`'s bounds. */
const insideOf = (schema: ObjectFieldSchema) => {
  const low = schema.minimum ?? schema.exclusiveMinimum
  const high = schema.maximum ?? schema.exclusiveMaximum
  const middle = low !== undefined && high !== undefined ? (low + high) / 2 : (low ?? high!) + 1
  return schema.type === 'integer' ? Math.ceil(middle) : middle
}

/** Each wrong probe of `type`'s bounded fields, `takes` the engine's check of a field. */
function wrongProbes(
  type: Bounded,
  takes: (field: string, schema: ObjectFieldSchema) => (value: number) => boolean,
) {
  const wrong: string[] = []
  for (const [field, schema] of bounded(type)) {
    const check = takes(field, schema)
    for (const [value, expected] of probes(schema))
      if (check(value) !== expected)
        wrong.push(`${type}.${field} ${expected ? 'refuses' : 'takes'} ${value}`)
  }
  return wrong
}

/** A node's switches that are numbers: what a light's record does not carry. */
const NODE_SWITCHES = new Set<string>(
  [...Object.values(OBJECT_SWITCH_RULES), ...Object.values(OBJECT_CAPSULE_SHADOW_RULES)].flatMap(
    (rule) => (rule.kind === 'int' || rule.kind === 'float' ? [rule.field] : []),
  ),
)

test('a light’s published bounds are the ones its validation and its switches hold it to', () => {
  const lightTaken = (field: string, schema: ObjectFieldSchema) =>
    NODE_SWITCHES.has(field) && !(field in LIGHT_NUMBER_RULES)
      ? switchTakes(() => light.point(), field)
      : lightTakes(field, insideOf(schema))
  assert.ok(bounded('Light').length >= 40, 'every number a light’s checks bound')
  assert.deepEqual(wrongProbes('Light', lightTaken), [])
})

test('a mesh’s published bounds are the ones its switches hold it to', () => {
  const mesh = () => new Mesh(geometry.box(1, 1, 1), material.meshStandard())
  assert.deepEqual(
    bounded('Mesh')
      .map(([field]) => field)
      .sort(),
    [...NODE_SWITCHES].sort(),
  )
  assert.deepEqual(
    wrongProbes('Mesh', (field) => switchTakes(mesh, field)),
    [],
  )
})

/** Whether a fresh volume material takes `value` for `field`, written through its member: the
 *  material's own check. */
const materialTakes = (field: string) => (value: number) =>
  passes(() => void ((material.volume() as unknown as Record<string, unknown>)[field] = value))

test('a material’s published bounds are the ones its members and a volume’s outputs hold it to', () => {
  const ruled = bounded('Material')
  assert.ok(ruled.some(([field]) => field === 'translucentShadowDensityScale'))
  assert.deepEqual(wrongProbes('Material', materialTakes), [])
  // A volume's extinction, as what it draws resolves it (`volumeOutputs`) from any source.
  const [, extinction] = ruled.find(([field]) => field === 'extinction')!
  for (const [value, takes] of probes(extinction))
    assert.equal(
      passes(() => resolveVolumeMaterial({ extinction: value })),
      takes,
      `${value}`,
    )
})

test('the physics world’s published bounds are the ones its options and its running fields are held to', () => {
  const made = (field: string) => (value: number) =>
    passes(() => physicsState(() => {}, new Object3D(), { [field]: value }))
  assert.deepEqual(
    bounded('WorldPhysicsOptions').map(([field]) => field),
    ['simulationRange', 'step', 'restitutionThreshold'],
  )
  assert.deepEqual(wrongProbes('WorldPhysicsOptions', made), [])
  // The running physics' fields by name, through the members of a fresh world's handle.
  const runtime = { invalidate() {}, explorer: null }
  const running = (field: string) => (value: number) =>
    passes(() => {
      const { handle } = createWorldPhysics(
        runtime,
        new Object3D(),
        () => new Camera('perspective'),
      )
      ;(handle as unknown as Record<string, unknown>)[field] = value
    })
  assert.deepEqual(
    bounded('PhysicsFields').map(([field]) => field),
    ['timeScale', 'simulationRange', 'fixedStep', 'restitutionThreshold'],
  )
  assert.deepEqual(wrongProbes('PhysicsFields', running), [])
})

test('the world clock’s and listener’s published bounds are the ones their members hold them to', () => {
  assert.deepEqual(
    bounded('WorldClock').map(([field]) => field),
    ['timeDilation'],
    'Unreal’s dilations',
  )
  assert.deepEqual(
    wrongProbes('WorldClock', (field) => switchTakes(() => new WorldClock(() => 0), field)),
    [],
  )
  assert.deepEqual(
    bounded('WorldListener').map(([field]) => field),
    ['volume', 'timeScale', 'maxVoices', 'occlusionTraces'],
  )
  assert.deepEqual(
    wrongProbes('WorldListener', (field) =>
      switchTakes(() => new WorldListener({} as never), field),
    ),
    [],
  )
})

test('the physics budget is published whole, each envelope its default and the bounds its writes hold', () => {
  const runtime = { invalidate() {}, explorer: null }
  const handle = () =>
    createWorldPhysics(runtime, new Object3D(), () => new Camera('perspective')).handle
  // An option the world is made with, and the live member a write by name reaches.
  const writes = {
    WorldPhysicsOptions: (budget: object) => physicsState(() => {}, new Object3D(), { budget }),
    PhysicsFields: (budget: object) => void (handle().budget = budget),
  }
  for (const [type, write] of Object.entries(writes)) {
    const { properties = {} } = OBJECT_DEFAULTS_SCHEMA.fields[type as Bounded].budget!
    const keys = Object.keys(DEFAULT_PHYSICS_BUDGET)
    assert.deepEqual(Object.keys(properties), keys, `${type}: every envelope, in its order`)
    for (const key of keys) {
      const schema = properties[key]!
      assert.equal(
        schema.default,
        DEFAULT_PHYSICS_BUDGET[key as keyof typeof DEFAULT_PHYSICS_BUDGET],
      )
      assert.equal(schema.type, 'integer', `${type}.budget.${key}: a whole number`)
      for (const [value, expected] of probes(schema))
        assert.equal(
          passes(() => write({ [key]: value })),
          expected,
          `${type}.${key} at ${value}`,
        )
    }
    assert.equal(properties.memoryBytes!.unit, 'bytes')
  }
})

test('a light’s cone by name is its member’s: one past a right angle taken, as its record clamps it, published so', async () => {
  const byName = await fields()
  const spot = light.spot()
  byName.set(spot, 'outerConeAngle', 2)
  byName.set(spot, 'innerConeAngle', -0.1)
  assert.deepEqual([spot.outerConeAngle, spot.innerConeAngle], [2, -0.1])
  assert.throws(
    () => byName.set(spot, 'outerConeAngle', 0),
    /light\.outerConeAngle/,
    'no cone at all',
  )
  const { outerConeAngle, innerConeAngle } = OBJECT_DEFAULTS_SCHEMA.fields.Light
  assert.deepEqual(
    [outerConeAngle?.exclusiveMinimum, outerConeAngle?.exclusiveMaximum, innerConeAngle?.minimum],
    [0, undefined, undefined],
  )
})

test('each effect pass’s published bounds are the ones its members hold it to, a list’s each of its numbers', () => {
  for (const [type, make] of Object.entries(PASSES) as [keyof typeof PASSES, () => object][]) {
    assert.deepEqual(
      wrongProbes(type, (field) => switchTakes(make, field)),
      [],
    )
    // Every field of a number its rules bound is published bounded, read off the one table of
    // them (the box's width and height are its options', the pass's field the pair).
    const ruled = Object.values(mergedRules(FIELD_RANGES[type])).flatMap((rule) =>
      (rule.kind === 'int' || rule.kind === 'float') &&
      rule.field in OBJECT_DEFAULTS_SCHEMA.fields[type]
        ? [rule.field]
        : [],
    )
    assert.deepEqual(
      bounded(type)
        .map(([field]) => field)
        .sort(),
      ruled.sort(),
      type,
    )
  }
  assert.deepEqual(
    Object.fromEntries(Object.keys(PASSES).map((type) => [type, bounded(type as Bounded).length])),
    { Bloom: 4, DepthOfField: 14, MotionBlur: 3, Outline: 1 },
  )
  const { thickness } = OBJECT_DEFAULTS_SCHEMA.fields.Outline
  assert.deepEqual([thickness?.exclusiveMinimum, thickness?.maximum], [0, 32])
  // The swirl's box: each of its two numbers, written with the other at its default.
  const items = OBJECT_DEFAULTS_SCHEMA.fields.DepthOfField.petzvalExclusionBox?.items
  assert.deepEqual([items?.minimum, items?.maximum], [0, 1])
  for (const [value, takes] of probes(items!))
    for (const box of [
      [value, 0],
      [0, value],
    ])
      assert.equal(
        switchTakes(PASSES.DepthOfField, 'petzvalExclusionBox')(box as never),
        takes,
        `${box}`,
      )
})

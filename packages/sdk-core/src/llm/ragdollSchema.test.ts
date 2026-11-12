import test from 'node:test'
import assert from 'node:assert/strict'
import { RAGDOLL_SCHEMA } from './ragdollSchema.ts'
import { RAGDOLL_STAGING_DOCS, RAGDOLL_TUNING_DOCS } from './ragdollTuningDocs.ts'
import { RAGDOLL_STAGING } from '../physics/ragdoll/ragdollStaging.ts'
import { RAGDOLL_ACT_NAMES, RAGDOLL_ACTS } from '../physics/ragdoll/ragdollActs.ts'
import { ragdollOption } from './ragdollOptionSchema.ts'
import type { RagdollPart } from '../physics/ragdoll/ragdollAsset.ts'
import type { JsonSchemaProperty } from './types.ts'
import {
  boundedReflex,
  RAGDOLL_CENTRE_BOUNDS,
  RAGDOLL_CONTROLS,
  RAGDOLL_DAMPING,
  RAGDOLL_EVENTS,
  RAGDOLL_GRIP,
  RAGDOLL_GUIDE_COLOURS,
  RAGDOLL_PART_BOUNDS,
  RAGDOLL_REFLEXES,
  RAGDOLL_SHOT,
  RAGDOLL_SHOT_ARM_MODES,
  RAGDOLL_SOFT_BOUNDS,
} from '../physics/ragdoll/ragdollSpec.ts'
import { RAGDOLL_BEHAVIOURS, RAGDOLL_STATES } from '../physics/ragdoll/ragdollBehaviours.ts'
import {
  RAGDOLL_TUNING_NAMES,
  tuningSpec,
  type RagdollTuningSpec,
} from '../physics/ragdoll/ragdollTuning.ts'
import { checkRagdollAsset } from '../physics/ragdoll/ragdollCheck.ts'
import { part } from '../physics/ragdoll/ragdollAsset.fixture.ts'
import { DEFAULT_PHYSICS_BUDGET } from '../physics/options.ts'

/** A skeleton of one bone, the root. */
const ROOT = (rank: number) => rank === 0

/** A part of every field: the contract's whole shape. */
const PART: RagdollPart = part(0, -1, { role: 'pelvis', boneName: 'pelvis' })

test('the ragdoll schema names every field of a part and of its joint', () => {
  assert.deepEqual(Object.keys(RAGDOLL_SCHEMA.part).sort(), Object.keys(PART).sort())
  assert.deepEqual(
    Object.keys(RAGDOLL_SCHEMA.part.joint.properties!).sort(),
    Object.keys(PART.joint).sort(),
  )
  for (const [name, field] of [
    ...Object.entries(RAGDOLL_SCHEMA.part),
    ...Object.entries(RAGDOLL_SCHEMA.part.joint.properties!),
  ])
    assert.ok(field.description.length > 20, `${name} says what it means`)
})

test('the schema gives the bounds the runtime refuses past, and the defaults it starts with', () => {
  for (const [name, bound] of Object.entries(RAGDOLL_PART_BOUNDS)) {
    const field =
      name in RAGDOLL_SCHEMA.part
        ? RAGDOLL_SCHEMA.part[name as 'mass']
        : RAGDOLL_SCHEMA.part.joint.properties![name]
    assert.deepEqual(
      { ...bound },
      Object.fromEntries(Object.entries(field).filter(([k]) => k in bound)),
    )
    // Past each bound, the check names the field.
    const past =
      'maximum' in bound
        ? bound.maximum + 1
        : 'exclusiveMinimum' in bound
          ? bound.exclusiveMinimum
          : bound.minimum - 1
    const joint = name in PART.joint ? { ...PART.joint, [name]: past } : PART.joint
    const beyond = { ...PART, ...(name in PART.joint ? {} : { [name]: past }), joint }
    const [first] = checkRagdollAsset({ parts: [beyond] }, ROOT)
    assert.equal(first?.field, name in PART.joint ? `joint.${name}` : name, name)
  }
  assert.deepEqual(checkRagdollAsset({ parts: [PART] }, ROOT), [])
  // At the bounds: no mass, no radius refused; a capsule of no cylinder is a sphere.
  for (const [field, refused] of [
    ['mass', true],
    ['radius', true],
    ['halfHeight', false],
  ] as const) {
    const found = checkRagdollAsset({ parts: [{ ...PART, [field]: 0 }] }, ROOT)
    assert.deepEqual(
      found.map((problem) => problem.field),
      refused ? [field] : [],
      field,
    )
  }
  const { ragdoll, partControl, recover, budget } = RAGDOLL_SCHEMA
  assert.equal(ragdoll.strength.default, RAGDOLL_CONTROLS.strength.default)
  assert.equal(ragdoll.hold.maximum, RAGDOLL_CONTROLS.hold.maximum)
  assert.equal(partControl.blend.default, RAGDOLL_CONTROLS.blend.default)
  assert.equal(partControl.strength.maximum, RAGDOLL_CONTROLS.partStrength.maximum)
  assert.equal(recover.seconds.default, RAGDOLL_CONTROLS.recover.default)
  assert.equal(budget.ragdolls.default, DEFAULT_PHYSICS_BUDGET.ragdolls)
})

test('the schema gives every reflex its bounds and default, every event, the get-up clips', () => {
  const { reflexes, getUpClips, on } = RAGDOLL_SCHEMA
  assert.deepEqual(Object.keys(reflexes), Object.keys(RAGDOLL_REFLEXES))
  for (const [name, bound] of Object.entries(RAGDOLL_REFLEXES)) {
    const field = reflexes[name as keyof typeof reflexes]
    assert.deepEqual([field.minimum, field.maximum, field.default], [0, 1, bound.default], name)
    assert.ok(field.description.length > 60, `${name} says its control law`)
    assert.throws(() => boundedReflex(name as keyof typeof reflexes, 1.5), RangeError, name)
  }
  assert.deepEqual(on.event.enum, RAGDOLL_EVENTS)
  assert.deepEqual(Object.keys(getUpClips), ['faceUp', 'faceDown'])
})

test("the schema gives the settings a ragdoll is fitted with and its guides' colours", () => {
  const { fit, guides } = RAGDOLL_SCHEMA
  const unitless = JSON.parse(
    JSON.stringify(fit.ragdoll.anyOf, (key, value) => (key === 'unit' ? undefined : value)),
  )
  assert.deepEqual(unitless, ragdollOption.anyOf, "a compile's ragdoll option, its units aside")
  const settings = fit.ragdoll.anyOf![1]!.properties!
  assert.deepEqual(
    [settings.minBoneSize!.unit, settings.minWeldSize!.unit, settings.mass!.unit],
    ['metres', 'metres', 'kilograms'],
  )
  // Every number of the fit's laws a setting too, its angles and its joints' bounds in degrees.
  assert.deepEqual(
    [settings.boneSnap!.unit, settings.thighLimits!.unit, settings.minRadius!.unit],
    ['degrees', 'degrees', 'metres'],
  )
  assert.ok(settings.solePercentile!.description!.includes('(default 0.99)'))
  assert.ok(!JSON.stringify(ragdollOption).includes('"unit"'), "a compile tool's parameter, plain")
  assert.deepEqual(Object.keys(guides), Object.keys(RAGDOLL_GUIDE_COLOURS))
  for (const [name, colour] of Object.entries(RAGDOLL_GUIDE_COLOURS))
    assert.equal(guides[name as keyof typeof guides].default, colour, name)
})

test("the schema gives a joint's cone middle and soft limit the bounds the check refuses past", () => {
  const joint = RAGDOLL_SCHEMA.part.joint.properties!
  for (const [name, bound] of Object.entries(RAGDOLL_CENTRE_BOUNDS)) {
    assert.deepEqual(
      [joint[name].minimum, joint[name].maximum, joint[name].default],
      [bound.minimum, bound.maximum, 0],
    )
    const past = { ...PART, joint: { ...PART.joint, [name]: bound.maximum + 1 } }
    assert.deepEqual(
      checkRagdollAsset({ parts: [past] }, ROOT).map((p) => p.field),
      [`joint.${name}`],
    )
  }
  const soft = joint.soft.properties!
  assert.deepEqual(Object.keys(soft), Object.keys(RAGDOLL_SOFT_BOUNDS))
  for (const [name, bound] of Object.entries(RAGDOLL_SOFT_BOUNDS))
    assert.deepEqual(Object.fromEntries(Object.entries(soft[name]).filter(([k]) => k in bound)), {
      ...bound,
    })
})

test("the schema gives the damping, a shot's reactions and a grab's options the runtime's own", () => {
  const { damping, shot, grab } = RAGDOLL_SCHEMA
  const same = (field: JsonSchemaProperty, bound: object) =>
    Object.fromEntries(Object.entries(field).filter(([k]) => k in bound))
  for (const [table, fields] of [
    [RAGDOLL_DAMPING, damping],
    [RAGDOLL_SHOT, shot],
    [RAGDOLL_GRIP, grab],
  ] as [Record<string, object>, Record<string, JsonSchemaProperty>][])
    for (const [name, bound] of Object.entries(table))
      assert.deepEqual(same(fields[name], bound), bound, name)
  assert.deepEqual([shot.arms.enum, shot.arms.default], [RAGDOLL_SHOT_ARM_MODES, 'wound'])
})

test('the schema lists the tuning by behaviour, each value by its bounds and unit, in its order', () => {
  const { tuning } = RAGDOLL_SCHEMA
  const names = Object.entries(tuning).flatMap(([group, { properties }]) =>
    Object.keys(properties!).map((name) => `${group}.${name}`),
  )
  assert.deepEqual(names, RAGDOLL_TUNING_NAMES)
  for (const name of RAGDOLL_TUNING_NAMES) {
    const [group, value] = name.split('.'),
      spec = tuningSpec(name)
    const field = tuning[group].properties![value]
    assert.deepEqual(
      [field.default, field.minimum, field.maximum],
      [spec.default, spec.minimum, spec.maximum],
    )
    // Its meaning its own documentation in the table, the editor's line for it: the text itself.
    assert.ok((RAGDOLL_TUNING_DOCS[name] ?? '').length > 10, `${name} says what it means`)
    assert.ok(field.description.startsWith(`${RAGDOLL_TUNING_DOCS[name]} In `), field.description)
  }
  for (const group of Object.keys(tuning))
    assert.equal(tuning[group].description, RAGDOLL_TUNING_DOCS[group], `${group}'s own words`)
  assert.match(tuning.teeter.properties!.drop.description, /legs/)
})

test('the schema lists how a row is staged, each value by its default, bounds, unit and own words', () => {
  const { staging } = RAGDOLL_SCHEMA
  assert.deepEqual(Object.keys(staging), Object.keys(RAGDOLL_STAGING))
  for (const [group, values] of Object.entries(RAGDOLL_STAGING)) {
    assert.equal(staging[group].description, RAGDOLL_STAGING_DOCS[group], `${group}'s own words`)
    for (const [name, spec] of Object.entries<RagdollTuningSpec>(values)) {
      const field = staging[group].properties![name],
        doc = RAGDOLL_STAGING_DOCS[`${group}.${name}`] ?? ''
      assert.deepEqual(
        [field.default, field.minimum, field.maximum],
        [spec.default, spec.minimum, spec.maximum],
      )
      assert.ok(doc.length > 10, `${group}.${name} says what it means`)
      assert.ok(field.description.startsWith(`${doc} In `), field.description)
    }
  }
  assert.match(staging.start.properties!.throwAt.description, /chest/)
})

test('the schema gives every act its options, each with its kind, bounds, default, unit and meaning, and the collision controls', () => {
  const { acts, ragdoll, partControl, on } = RAGDOLL_SCHEMA
  const carry = acts.options.properties!.carry.properties!
  assert.deepEqual(Object.keys(carry).sort(), ['object', 'value', 'weight'])
  const { value } = RAGDOLL_ACTS.carry
  assert.deepEqual(
    [carry.value.default, carry.value.minimum, carry.value.maximum],
    [value.default, value.minimum, value.maximum],
  )
  assert.ok(carry.value.description.includes(value.means), 'its own number says what it is')
  assert.deepEqual(Object.keys(acts.options.properties!), [...RAGDOLL_ACT_NAMES])
  assert.ok(acts.options.properties!.hop.properties!.random, 'a way of its own for a hop')
  for (const field of [
    ragdoll.collision,
    ragdoll.selfCollision,
    ragdoll.struckBy,
    partControl.collision,
  ])
    assert.ok(field.description.length > 40, field.description)
  assert.match(on.event.description, /'torn' a part torn off/)
})

test('the schema lists the catalogue’s behaviours by id and the states a ragdoll is read in', () => {
  assert.deepEqual(
    RAGDOLL_SCHEMA.behaviours.id.enum,
    RAGDOLL_BEHAVIOURS.map((row) => row.id),
  )
  assert.deepEqual(RAGDOLL_SCHEMA.behaviours.state.enum, RAGDOLL_STATES)
  for (const row of RAGDOLL_BEHAVIOURS)
    assert.ok(RAGDOLL_SCHEMA.behaviours.state.enum.includes(row.ends), `${row.id}: ${row.ends}`)
})

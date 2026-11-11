import test from 'node:test'
import assert from 'node:assert/strict'
import { RAGDOLL_SCHEMA } from './ragdollSchema.ts'
import { ragdollOption } from './ragdollOptionSchema.ts'
import type { RagdollPart } from '../physics/ragdoll/ragdollAsset.ts'
import {
  boundedReflex,
  RAGDOLL_CONTROLS,
  RAGDOLL_EVENTS,
  RAGDOLL_GUIDE_COLOURS,
  RAGDOLL_PART_BOUNDS,
  RAGDOLL_REFLEXES,
} from '../physics/ragdoll/ragdollSpec.ts'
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
  assert.ok(!JSON.stringify(ragdollOption).includes('"unit"'), "a compile tool's parameter, plain")
  assert.deepEqual(Object.keys(guides), Object.keys(RAGDOLL_GUIDE_COLOURS))
  for (const [name, colour] of Object.entries(RAGDOLL_GUIDE_COLOURS))
    assert.equal(guides[name as keyof typeof guides].default, colour, name)
})

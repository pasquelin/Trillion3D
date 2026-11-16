// The GPU timing names a timed pass by its label, or else by the method that began it
// (`encoder.ts`), and the profile files a span by that label alone (`../stage/passTable.ts`).
// Every label a pass begins with is a constant of a label module, and every one of them is declared
// once, with its stage and block, in that module (`../stage/passDeclaration.ts`); the passes whose
// labels carry their chunk, set or kernel — the paged shadow maps' among them — are declared by
// family, their labels filed by the family's prefix (`../../../modules/stats/passFamilies.test.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { WEBGPU_STAGES } from '../stage/passDeclaration.ts'
import { passRowOf } from '../stage/passTable.ts'
import * as engineLabels from '../stage/passLabels.ts'
import * as mipsLabels from '../../../materials/texture/mipsPass.ts'
import { deformationLabels } from '../../../modules/deformation/kit.fixture.ts'
import { DECLARED_PASSES, ofFamily } from '../stage/passFamilies.fixture.ts'

const { PAGED_SHADOW_PASS_PREFIX } = engineLabels

/**
 * The labels a label module gives the passes to begin with: each of its `…_PASS` constants, but a
 * family's labels (`pagedShadow.…` among them), filed by their family's prefix with no declaration of their
 * own (the third test).
 */
const labelsOf = (labelModule: object) =>
  Object.entries(labelModule).flatMap(([name, value]) =>
    name.endsWith('_PASS') && typeof value === 'string' && !ofFamily(value) ? [value] : [],
  )

/** The labels the engine's passes begin with, as the label modules give them. */
const BEGUN = [...labelsOf(engineLabels), ...labelsOf(deformationLabels), ...labelsOf(mipsLabels)]

test('the declarations and the labels the passes begin with are one to one', () => {
  const declared = DECLARED_PASSES.map((pass) => pass.label).sort()
  assert.equal(new Set(BEGUN).size, BEGUN.length, 'no two passes share a label')
  assert.deepEqual(declared, [...BEGUN].sort(), 'each label is declared once, and nothing else')
  for (const label of BEGUN) assert.ok(passRowOf(label), `${label}: the table files its pass`)
})

test('every declaration files its pass on a stage the engine profiles, at its index', () => {
  for (const { label, stage, block } of DECLARED_PASSES)
    assert.deepEqual(passRowOf(label), { stage, at: WEBGPU_STAGES.indexOf(stage), block }, label)
  assert.ok(DECLARED_PASSES.every(({ stage }) => WEBGPU_STAGES.includes(stage)))
})

test('the paged shadow maps are one declared family, which no declared label repeats', () => {
  assert.equal(passRowOf(`${PAGED_SHADOW_PASS_PREFIX}render.cull 3`)?.stage, 'shadows')
  assert.equal(passRowOf(`${PAGED_SHADOW_PASS_PREFIX}render.cull 3`)?.block, 'other')
  assert.deepEqual(
    DECLARED_PASSES.filter(({ label }) => label.startsWith(PAGED_SHADOW_PASS_PREFIX)),
    [],
  )
  assert.deepEqual(
    DECLARED_PASSES.filter(({ stage }) => stage === 'shadows'),
    [],
    'the family is the one rule: no declared pass joins the Shadows stage',
  )
})

test('a label no declaration names has no row', () => {
  assert.equal(passRowOf('beginComputePass'), undefined)
  assert.equal(passRowOf('Trillion3D pass invented tomorrow'), undefined)
})

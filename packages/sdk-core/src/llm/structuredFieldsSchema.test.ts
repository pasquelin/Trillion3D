import test from 'node:test'
import assert from 'node:assert/strict'
import { STRUCTURED_FIELDS_SCHEMA } from './structuredFieldsSchema.ts'
import { ObjectPhysics } from '../physics/objectPhysics.ts'
import { Group } from '../world/object/object3d.ts'
import { isCustomDepthStencilWriteMask } from '../contracts/customDepthAbi.ts'
import type { JsonSchemaProperty } from './types.ts'

const { body, object } = STRUCTURED_FIELDS_SCHEMA

/** The default each member of an object property states. */
const memberDefaults = (property: JsonSchemaProperty) =>
  Object.fromEntries(
    Object.entries(property.properties ?? {}).map(([name, member]) => [name, member.default]),
  )

test('the table states the defaults a body is made with', () => {
  const plain = new ObjectPhysics('dynamic')
  assert.deepEqual(memberDefaults(body.damping), plain.damping)
  for (const name of ['centerOfMassOffset', 'inertiaScale'] as const) {
    assert.deepEqual(body[name].default, plain[name], name)
    assert.deepEqual([body[name].minItems, body[name].maxItems], [3, 3])
  }
  // What the table says a value may be, the body takes; what it bars, the body refuses.
  assert.equal(body.inertiaScale.items?.exclusiveMinimum, 0)
  assert.throws(() => new ObjectPhysics({ inertiaScale: [1, 0, 1] }), RangeError)
  assert.doesNotThrow(
    () => new ObjectPhysics({ damping: { linear: 0, angular: 2 }, centerOfMassOffset: [-1, 0, 1] }),
  )
})

test('the table states the defaults and values of an object’s own structured fields', () => {
  const node = new Group()
  assert.deepEqual(memberDefaults(object.lightingChannels), node.lightingChannels)
  // Written whole: the table asks the three channels, as the object refuses a set naming fewer.
  assert.deepEqual(object.lightingChannels.required, Object.keys(node.lightingChannels))
  assert.throws(() => (node.lightingChannels = { channel0: true } as never), /lightingChannels/)
  assert.equal(object.customDepthStencilWriteMask.default, node.customDepthStencilWriteMask)
  const masks = object.customDepthStencilWriteMask.anyOf!.flatMap((kind) => kind.enum ?? [])
  assert.ok(masks.every(isCustomDepthStencilWriteMask), 'each mask listed is one the object takes')
  assert.equal(masks.length, 10, "'default', 255 and the eight bits")
  assert.ok(!isCustomDepthStencilWriteMask(3))
  assert.deepEqual(node.shadowCapsules, [])
  const shape = object.shadowCapsules.items!
  assert.deepEqual(shape.required, ['bone', 'kind', 'center', 'radius'])
  node.shadowCapsules = [{ bone: 'spine', kind: 'sphere', center: [0, 0.1, 0], radius: 0.2 }]
  assert.equal(node.shadowCapsules.length, 1, 'a shape with the required fields alone is taken')
})

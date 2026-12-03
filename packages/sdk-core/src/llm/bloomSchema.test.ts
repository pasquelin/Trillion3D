// The bloom pass's convolution and dirt mask are published, each setting by its rule with a meaning,
// its default and its bounds, as a page writes them (`effect.bloom({ convolution, dirtMask })`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { BLOOM_SCHEMA } from './bloomSchema.ts'
import * as kit from './index.ts'
import { BLOOM_CONVOLUTION_RULES } from '../contracts/bloomConvolutionOptions.ts'
import { BLOOM_DIRT_RULES } from '../contracts/bloomDirtOptions.ts'

test('the bloom publishes its convolution and its dirt mask, every setting by its rule', () => {
  assert.equal(kit.BLOOM_SCHEMA, BLOOM_SCHEMA)
  const parts = { convolution: BLOOM_CONVOLUTION_RULES, dirtMask: BLOOM_DIRT_RULES }
  for (const [part, rules] of Object.entries(parts)) {
    const { properties } = BLOOM_SCHEMA[part as keyof typeof parts]
    assert.deepEqual(Object.keys(properties), Object.keys(rules), part)
    for (const [field, rule] of Object.entries(rules)) {
      const property = properties[field as keyof typeof properties] as {
        default: unknown
        description: string
        minimum?: number
      }
      assert.equal(property.default, rule.default, `${part}.${field}`)
      assert.ok(property.description.length > 20, `${part}.${field} has a meaning`)
    }
  }
  assert.equal(BLOOM_SCHEMA.convolution.properties.bufferScale.minimum, 0)
  assert.equal(BLOOM_SCHEMA.dirtMask.properties.intensity.minimum, 0)
  assert.equal('kernel' in BLOOM_SCHEMA.convolution.properties, false, 'the kernel is no setting')
})

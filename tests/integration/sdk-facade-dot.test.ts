// The facades' public vectors: one dot product, on three components.
import test from 'node:test'
import assert from 'node:assert/strict'
import * as common from '../../packages/sdk/index.ts'
import * as core from '../../packages/sdk-core/src/index.ts'
import * as browser from '../../packages/sdk/browser.ts'

test('one dot product is public, on three components: no N-dimensional one beside it', () => {
  for (const entry of [common, core, browser] as Record<string, unknown>[])
    assert.equal(entry.dot, undefined)
})

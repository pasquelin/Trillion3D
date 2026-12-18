// A test that sets the same variable twice gets back, after it, the value it found: the first one
// seen, not the one its first setting left.
import test from 'node:test'
import assert from 'node:assert/strict'
import { envFor } from './env.fixture.ts'

const NAME = 'TRILLION3D_ENV_FIXTURE_TEST'

test('a variable set twice by one test is given back as the test found it', async (t) => {
  process.env[NAME] = 'found'
  t.after(() => delete process.env[NAME])
  await t.test('sets it twice', (inner) => {
    envFor(inner, NAME, undefined)
    envFor(inner, NAME, 'second')
    assert.equal(process.env[NAME], 'second')
  })
  assert.equal(process.env[NAME], 'found')
})

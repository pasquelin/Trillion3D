// The engine's one way to say an error it goes on past (`thrown.ts`): reported to the page as an
// uncaught error is, the browser refusing an allocation by the engine's name for it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { EngineError } from '../../../../sdk-core/src/contracts/cache.ts'
import { reportUncaught } from './thrown.ts'
import { reportsIn } from './thrown.fixture.ts'

test('a refused allocation is reported as MEMORY_REFUSED, its cause kept; another error as it is', (t) => {
  const { reported, said } = reportsIn(t)
  const refused = new RangeError('Array buffer allocation failed')
  reportUncaught('A frame failed; the next one draws again', refused)
  const [named] = reported
  assert.ok(named instanceof EngineError)
  assert.equal(named.code, 'MEMORY_REFUSED')
  assert.match(
    named.message,
    /^A frame failed; the next one draws again: the browser refused its memory \(Array buffer allocation failed\)/,
  )
  assert.equal(named.details.cause, refused)
  const other = new Error('a handler threw')
  reportUncaught('A handler threw', other)
  assert.equal(reported[1], other, 'any other error reported as it is')
  assert.equal(said(), 2, 'both said on the console')
})

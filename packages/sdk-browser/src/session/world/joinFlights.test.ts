// The joins handed to a session, counted as they end: what tells a wait for them that goes on.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createDeferred } from '../../../../sdk-core/src/runtime/deferred.ts'
import { createJoinFlights } from './joinFlights.ts'

test('a join in flight is waited for, and counted once it ended, never as it is asked', async () => {
  const flights = createJoinFlights(),
    [first, second] = [createDeferred<void>(), createDeferred<void>()]
  assert.equal(flights.flying, undefined)
  flights.fly(first.promise)
  flights.fly(second.promise)
  assert.equal(flights.ended, 0, 'asked: nothing ended')
  first.resolve()
  await first.promise
  await null
  assert.equal(flights.ended, 1)
  assert.ok(flights.flying, 'the second flies still')
  second.resolve()
  await flights.flying
  assert.deepEqual([flights.ended, flights.flying], [2, undefined])
})

test('a join refused has ended too: counted, waited for no more, its refusal thrown to no one', async () => {
  const flights = createJoinFlights(),
    join = createDeferred<void>()
  flights.fly(join.promise)
  const { flying } = flights
  join.reject(new Error('the class did not compile'))
  await flying
  assert.deepEqual([flights.ended, flights.flying], [1, undefined])
})

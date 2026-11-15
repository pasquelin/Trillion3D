// The engine's door to the stores it makes (`madeAt`): the size checked first, an absurd one the
// engine's defect; then a throw of the constructor at a sane size is the browser refusing it,
// `MEMORY_REFUSED` with its bytes and door — decided where it asked, never by an error's words.
import test from 'node:test'
import assert from 'node:assert/strict'
import { madeAt } from './allocation.ts'

const DOOR = 'A store'

/** What a refusal of `bytes` at `DOOR`, its cause `thrown`, is. */
const refusedWith = (bytes: number, thrown: unknown) => (error: Record<string, unknown>) =>
  error.code === 'MEMORY_REFUSED' &&
  (error.details as Record<string, unknown>).bytes === bytes &&
  (error.details as Record<string, unknown>).cause === thrown &&
  String(error.message).startsWith(`${DOOR}: the browser refused its ${bytes} bytes;`)

test('a constructor that throws at a sane size is the refusal, its words never read', async () => {
  for (const thrown of [new RangeError('any words'), 'a bare word']) {
    assert.throws(
      () =>
        madeAt(DOOR, 8, 4, () => {
          throw thrown
        }),
      refusedWith(32, thrown),
    )
    await assert.rejects(
      madeAt(DOOR, 2, 65536, () => Promise.reject(thrown)),
      refusedWith(131072, thrown),
    )
  }
  assert.equal(
    madeAt(DOOR, 3, 4, () => 'made'),
    'made',
  )
})

test('an error that is no want of memory goes on as it is', () => {
  for (const thrown of [new TypeError('a feature absent'), new SyntaxError('a defect')])
    assert.throws(
      () =>
        madeAt(DOOR, 1, 1, () => {
          throw thrown
        }),
      (error) => error === thrown,
    )
})

test("a size no store may ask is the engine's defect, told before anything is asked", () => {
  for (const [count, unit] of [
    [2 ** 30 + 1, 4],
    [Number.NaN, 4],
    [4.5, 4],
    [-1, 4],
    [8, 0],
    [8, 0.5],
  ]) {
    let asked = 0
    assert.throws(
      () => madeAt(DOOR, count, unit, () => asked++),
      (error: Record<string, unknown>) =>
        error.code === 'INTERNAL' &&
        String(error.message).startsWith(`${DOOR} asked ${count * unit} bytes`),
      String(count),
    )
    assert.equal(asked, 0, `${count}: nothing made`)
  }
  assert.equal(
    madeAt(DOOR, 2 ** 30, 4, () => 'the ceiling itself'),
    'the ceiling itself',
  )
})

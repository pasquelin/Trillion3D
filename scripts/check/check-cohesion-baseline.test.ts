import test from 'node:test'
import assert from 'node:assert/strict'
import { judgeExceptions, type OverFunction } from './check-cohesion-baseline.ts'

const FILE = 'packages/sdk-core/src/wide.ts'
const BOUND = { lines: 60, complexity: 20 }
const over = (name: string, lines: number, complexity = 1, touched = true): OverFunction => ({
  key: `${FILE}::${name}`,
  file: FILE,
  name,
  line: 1,
  lines,
  complexity,
  touched,
})
const allow = (
  name: string,
  lines: number,
  complexity = 1,
  reason = 'one shader in one piece',
) => ({
  function: `${FILE}::${name}`,
  lines,
  complexity,
  reason,
})
const judge = (measured: OverFunction[], entries = [allow('a', 80)], read = (_: string) => true) =>
  judgeExceptions(measured, entries, BOUND, read)

test('a function named at its size holds, one past its entry has grown', () => {
  assert.deepEqual(judge([over('a', 80)]).grown, [])
  assert.deepEqual(
    judge([over('a', 81)]).grown.map(({ fn, entry }) => [fn.lines, entry.lines]),
    [[81, 80]],
  )
})

test('a measure under the bound may move inside it: the entry holds it to the bound, not to itself', () => {
  assert.deepEqual(judge([over('a', 80, 19)]).grown, [])
  assert.equal(judge([over('a', 80, 21)]).grown.length, 1)
})

test('a changed function over the bound that no exception names is fresh, an unchanged one is not', () => {
  assert.equal(judge([over('b', 70)], []).fresh.length, 1)
  assert.deepEqual(judge([over('b', 70, 1, false)], []).fresh, [])
})

test('an entry whose function shrank, came under the bound or went is stale, in a file read only', () => {
  const entries = [allow('shrank', 90), allow('gone', 70), allow('simpler', 50, 30)]
  const measured = [over('shrank', 75), over('simpler', 50, 25)]
  assert.deepEqual(
    judge(measured, entries).stale.map((entry) => entry.function),
    entries.map((entry) => entry.function),
  )
  assert.deepEqual(judge([], entries, () => false).stale, [])
  // Read, unchanged, at its size: not stale.
  assert.deepEqual(judge([over('a', 80, 1, false)]).stale, [])
})

test('an entry with no reason, a size that is not a number, or a function without a name of its own is refused', () => {
  const refused = (entry: ReturnType<typeof allow>) =>
    judge([over('a', 80)], [entry]).refused.map(({ why }) => why)
  assert.deepEqual(refused(allow('a', 80, 1, '  ')), ['it gives no reason'])
  assert.deepEqual(refused({ ...allow('a', 80), lines: undefined as unknown as number }), [
    'its size is not two numbers',
  ])
  for (const name of ['run~2', 'line 12'])
    assert.match(refused(allow(name, 80))[0]!, /no name of its own/)
  // A refused entry holds nothing: the function it named is fresh.
  assert.equal(judge([over('a', 80)], [allow('a', 80, 1, '')]).fresh.length, 1)
})

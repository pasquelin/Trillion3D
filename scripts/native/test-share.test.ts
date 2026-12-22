import test from 'node:test'
import assert from 'node:assert/strict'
import { listedTests, readShare, shareOf } from './test-share.ts'

// Behaviour: the shares of a list, put together, hold every test exactly once, whatever their number.
test('the shares hold every test exactly once', () => {
  const names = Array.from({ length: 11 }, (_, at) => `module::test_${at}`)
  for (const count of [1, 2, 4, 11, 13]) {
    const shares = Array.from({ length: count }, (_, at) =>
      shareOf(names, { index: at + 1, count }),
    )
    assert.deepEqual(shares.flat().sort(), [...names].sort(), `${count} shares`)
  }
})

// Behaviour: the names are read from Cargo's listing, each once; what would pass unrun is refused.
test('the listing gives each test name once, and refuses what no share would run', () => {
  const output = ['a::first: test', 'b::timing: benchmark', '', 'a::first: test'].join('\n')
  assert.deepEqual(listedTests(output), ['a::first'])
  assert.throws(() => listedTests('0 tests, 0 benchmarks'), /no test/)
  assert.throws(() => listedTests('src/lib.rs - scale (line 3): test'), /cannot be shared/)
})

// Behaviour: no share asks for every test; a share that names no runner is refused.
test('a share is read as index over count, and a wrong one is refused', () => {
  assert.equal(readShare(undefined), undefined)
  assert.equal(readShare(''), undefined)
  assert.deepEqual(readShare('2/4'), { index: 2, count: 4 })
  for (const wrong of ['0/4', '5/4', '2', 'a/b', '1/0'])
    assert.throws(() => readShare(wrong), /TRILLION3D_TEST_SHARD/, wrong)
})

// Whether two plays reached one world: a capture is held to its reference's poses and to the first
// play's; a run whose plays did not is refused by name; a digest missing differs from none.
import test from 'node:test'
import assert from 'node:assert/strict'
import { poseMismatches, refuseOtherWorlds } from './samePoses.ts'
import type { TruthRecord } from './record.ts'

const capture = (shot: string, poses?: string) => ({ shot, path: `${shot}.png`, poses })
const references = new Map([
  ['walk-f00010', { poses: '9:aa' }],
  ['walk-f00011', { poses: '9:bb' }],
]) as unknown as Map<string, TruthRecord>

test('a capture of another world than its reference’s, or the first play’s, is named', () => {
  const plays = [
    [capture('walk-f00010', '9:aa'), capture('walk-f00011', '9:bb')],
    [capture('walk-f00010', '9:aa'), capture('walk-f00011', '9:cc')],
  ]
  assert.deepEqual(poseMismatches(plays, references), [
    'play 2, walk-f00011: 9:cc, the reference 9:bb',
    'play 2, walk-f00011: 9:cc, play 1 9:bb',
  ])
  assert.deepEqual(poseMismatches([plays[0], plays[0]], references), [])
  assert.deepEqual(
    poseMismatches(plays),
    ['play 2, walk-f00011: 9:cc, play 1 9:bb'],
    'two live plays, no reference',
  )
})

test('a digest missing — a run file older than it — differs from none', () => {
  assert.deepEqual(poseMismatches([[capture('walk-f00010')], [capture('walk-f00010', '9:zz')]]), [])
})

test('plays of another world are refused by name, the captures listed', () => {
  assert.doesNotThrow(() => refuseOtherWorlds([[capture('walk-f00010', '9:aa')]], references))
  assert.throws(() => refuseOtherWorlds([[capture('walk-f00010', '8:aa')]], references), {
    message: /^BENCH_GHOST_POSES: 1 captures .*\nplay 1, walk-f00010: 8:aa, the reference 9:aa$/,
  })
})

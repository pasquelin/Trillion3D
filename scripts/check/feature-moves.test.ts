// A file moved out of a feature the core must never hold into what the core holds is refused unless
// its feature holds it as core by nature (`feature-moves.ts`): a move satisfies a folder, never the
// feature. A held entry the core no longer holds is stale, `coreSources`' to refuse
// (`check-bundle-size.test.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { featureMoves } from './feature-moves.ts'

const MOVED = [
  'packages/sdk-browser/src/diagnostic/events/thrown.ts',
  'packages/sdk-browser/src/session/thrown.ts',
] as const

/** The instruments' group, holding `held`. */
const instruments = (held: string[] = []) => [
  { name: 'the instruments', under: ['sdk-browser/src/diagnostic/'], held },
]

test('a move out of a feature into the core is refused by name, unless its feature holds it by nature', () => {
  const holds = new Set(['sdk-browser/src/session/thrown.js'])
  const [refused] = featureMoves([MOVED], holds, instruments())
  assert.match(refused!, /session\/thrown\.js, moved out of the instruments/)
  const byNature = instruments(['sdk-browser/src/session/thrown.js'])
  assert.deepEqual(featureMoves([MOVED], holds, byNature), [], 'held, with what needs it')
})

test('a move the core does not hold, or within its feature, or out of none, is none of its business', () => {
  assert.deepEqual(featureMoves([MOVED], new Set(), instruments()), [], 'out of the core')
  const within = [MOVED[0], 'packages/sdk-browser/src/diagnostic/thrown.ts'] as const
  const kept = new Set(['sdk-browser/src/diagnostic/thrown.js'])
  assert.deepEqual(featureMoves([within], kept, instruments()), [], 'within its feature')
  const plain = [
    'packages/sdk-browser/src/frame/a.ts',
    'packages/sdk-browser/src/session/a.ts',
  ] as const
  const held = new Set(['sdk-browser/src/session/a.js'])
  assert.deepEqual(featureMoves([plain], held, instruments()), [], 'out of no feature')
})

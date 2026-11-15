// A file moved out of a feature the core must never hold into what the core holds is refused unless
// named core by nature (`feature-moves.ts`): a move satisfies a folder, never the feature.
import test from 'node:test'
import assert from 'node:assert/strict'
import { featureMoves } from './feature-moves.ts'

const MOVED = [
  'packages/sdk-browser/src/diagnostic/events/thrown.ts',
  'packages/sdk-browser/src/session/thrown.ts',
] as const

test('a move out of a feature into the core is refused by name, unless the core holds it by nature', () => {
  const holds = new Set(['sdk-browser/src/session/thrown.js'])
  const [refused] = featureMoves([MOVED], holds, {})
  assert.match(refused!, /session\/thrown\.js, moved out of the instruments/)
  const byNature = { 'sdk-browser/src/session/thrown.js': 'called by the frame scheduler' }
  assert.deepEqual(featureMoves([MOVED], holds, byNature), [], 'named, with what needs it')
})

test('a move the core does not hold, or within its feature, or out of none, is none of its business', () => {
  assert.deepEqual(featureMoves([MOVED], new Set(), {}), [], 'out of the core')
  const within = [MOVED[0], 'packages/sdk-browser/src/diagnostic/thrown.ts'] as const
  const kept = new Set(['sdk-browser/src/diagnostic/thrown.js'])
  assert.deepEqual(featureMoves([within], kept, {}), [], 'within its feature')
  const plain = [
    'packages/sdk-browser/src/frame/a.ts',
    'packages/sdk-browser/src/session/a.ts',
  ] as const
  const held = new Set(['sdk-browser/src/session/a.js'])
  assert.deepEqual(featureMoves([plain], held, {}), [], 'out of no feature')
})

test('a core-by-nature entry the core no longer holds is stale', () => {
  const [stale] = featureMoves([], new Set(), { 'sdk-core/src/gone.js': 'cut since' })
  assert.match(stale!, /no longer holds sdk-core\/src\/gone\.js/)
})

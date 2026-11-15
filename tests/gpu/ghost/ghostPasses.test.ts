// Which law reads a ghost chart (`ghostPasses.ts`, `PassLaw.spreads`), with no GPU: a pass that
// carries its mover past its boxes — the screen probes' bounce — is read against worlds that always
// stood at its poses, and so is a chart of every pass at once, where any spreads; the image's
// history, a shadow map's cache and the reflections keep their mover inside its boxes, beside a
// twin. The store the image's history rounds its pixels into is read where the smoothing runs and
// the pass under test keeps a history, none elsewhere.
import test from 'node:test'
import assert from 'node:assert/strict'
import { lawOf, storeBits } from './ghostPasses.ts'

// Mutants: the bounce kept inside its boxes (`spreads: true` made `spreads: false`), red on the
// bounce and on every pass; every pass spreading only where each does (`all.some(` made
// `all.every(`), red on every pass.
test('the bounce, and every pass at once, carry the mover past its boxes; the others keep it in', () => {
  assert.equal(lawOf('bounce').spreads, true, 'the bounce')
  assert.equal(lawOf('every').spreads, true, 'every pass')
  for (const history of ['temporal', 'shadowMaps', 'reflections'] as const)
    assert.equal(lawOf(history).spreads, false, history)
})

// Mutants: the smoothing off given the rounding (`world.temporalAntialiasing === 'off' ||` dropped),
// red on the world without it; a pass that keeps no history given it (`forget === 0 ||` dropped),
// red on the shadow maps'.
test('the store the history rounds into is read where the smoothing runs and the pass keeps a history', () => {
  const packed = { gpu: { temporal: { shape: { formats: { color: 'rg11b10ufloat' as const } } } } }
  const core = { gpu: { temporal: { shape: { formats: { color: 'rgba16float' as const } } } } }
  const on = { temporalAntialiasing: 'medium' as const }
  assert.deepEqual(storeBits(10, packed, on), [6, 6, 5], 'the 11-11-10 floats')
  assert.deepEqual(storeBits(10, core, on), [10, 10, 10], 'half floats')
  assert.equal(storeBits(10, packed, { temporalAntialiasing: 'off' }), null, 'no smoothing')
  assert.equal(storeBits(0, packed, on), null, 'a pass that keeps no history')
  assert.equal(storeBits(10, { gpu: { temporal: undefined } }, on), null, 'no history made')
})

// Which law reads a ghost chart (`ghostPasses.ts`, `PassLaw.spreads`), with no GPU: a pass that
// carries its mover past its boxes — the screen probes' bounce — is read against worlds that always
// stood at its poses, and so is a chart of every pass at once, where any spreads; the image's
// history, a shadow map's cache and the reflections keep their mover inside its boxes, beside a
// twin.
import test from 'node:test'
import assert from 'node:assert/strict'
import { lawOf } from './ghostPasses.ts'

// Mutants: the bounce kept inside its boxes (`spreads: true` made `spreads: false`), red on the
// bounce and on every pass; every pass spreading only where each does (`all.some(` made
// `all.every(`), red on every pass.
test('the bounce, and every pass at once, carry the mover past its boxes; the others keep it in', () => {
  assert.equal(lawOf('bounce').spreads, true, 'the bounce')
  assert.equal(lawOf('every').spreads, true, 'every pass')
  for (const history of ['temporal', 'shadowMaps', 'reflections'] as const)
    assert.equal(lawOf(history).spreads, false, history)
})

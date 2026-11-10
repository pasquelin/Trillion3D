// The shadow projection answers a window from the pool's edge bounds only where the sixteen taps would answer the
// same, to the bit (`traceFilteredWgsl.ts`, `vsmPcfEdge`): on generated scenes — a soft edge, a lit concave
// crease, a floor across the clipmap's levels, a local light — the masks drawn with the edge test and with the
// taps alone (`edgeProof.fixture.ts`, the proof's switch) are the same word for word, and the test answered pixels
// (those its swapped answers move), whose share each scene prints.
//
//   node bench/dawn/proofs.ts tests/gpu/lighting/shadow-edge.gpu.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { loadPage, runOnDawn } from '../../kit/device/onDawn.ts'

test('the masks with the edge test are the taps’ word for word, and it answers pixels without a tap', async () => {
  const page = (await loadPage(
    resolve(import.meta.dirname, 'shadowEdgePage.ts'),
    'shadowEdge',
  )) as typeof import('./shadowEdgePage.ts')
  const pageErrors: string[] = []
  const readings = await runOnDawn(page.read, undefined, pageErrors)
  for (const reading of readings) console.log(JSON.stringify(reading))
  assert.deepEqual(pageErrors, [])
  for (const { scene, sizes, differing, answered } of readings) {
    const [suns, tapsSuns, locals, tapsLocals] = sizes
    assert.ok(suns! > 0 && suns === tapsSuns && locals === tapsLocals, `${scene}: ${sizes}`)
    assert.equal(differing.suns, 0, `${scene}: the suns’ mask`)
    assert.equal(differing.locals, 0, `${scene}: the local lights’ mask`)
    // A proof by a test that never answers proves nothing.
    const own = scene === 'localLight' ? answered.locals : answered.suns
    assert.ok(own > 0, `${scene}: no pixel answered without its taps`)
  }
})

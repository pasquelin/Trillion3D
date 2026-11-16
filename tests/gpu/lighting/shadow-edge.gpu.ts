// The shadow projection answers a sun's window from the pool's edge bounds only where the sixteen taps would answer the
// same, to the bit (`traceFilteredWgsl.ts`, `pagedShadowPcfEdge`), and a local light's never: on generated scenes — a soft
// edge, a lit concave crease, a floor across the clipmap's levels, a local light, a ring of eight shadowed lamps over
// pebbles — the masks drawn with the edge test and with the taps alone (`edgeProof.fixture.ts`, the proof's switch) are
// the same word for word, the test answered suns' pixels (those its swapped answers move), whose share each scene
// prints, and no local light's: the local lights' pass reads every tap (`projectionWgsl.ts`, `traceDeps`).
//
//   node bench/dawn/proofs.ts tests/gpu/lighting/shadow-edge.gpu.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { loadPage, runOnDawn } from '../../kit/device/onDawn.ts'

/** The scenes the local lights' pass shades: a spot's shadow, the ring of lamps. */
const LOCAL_SCENES = new Set(['localLight', 'lampRing'])

test('the masks with the edge test are the taps’ word for word, suns’ pixels answered without a tap, no local light’s', async () => {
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
    if (!LOCAL_SCENES.has(scene)) {
      // A proof by a test that never answers proves nothing.
      assert.ok(answered.suns > 0, `${scene}: no pixel answered without its taps`)
      continue
    }
    assert.ok(locals! > 0, `${scene}: no local lights’ mask`)
    assert.equal(answered.locals, 0, `${scene}: a local light’s window answered from the bounds`)
  }
  // Several shadowed lamps at a pixel: the local lights' mask packs two shares or more there.
  const ring = readings.find(({ scene }) => scene === 'lampRing')
  assert.ok(ring && ring.twoLights > 0, `lampRing: no pixel two lamps reach (${ring?.twoLights})`)
})

// A reference image taken as meshes arrive (`EngineContext.reference`, `arrivalDither.ts`), on the
// device: a world in reference mode whose first image was shown, that a wall and a box then join, is
// captured right after `world.awaitPages()` and again a second later. The two images are the same, five
// times in a row: no mesh is left at the start of its arrival's dither, whose clock stands while a
// capture draws, nor any loading mist over the wall while a box is still on its way (#1726).
//
//   node bench/dawn/proofs.ts tests/gpu/frame/reference-arrival.gpu.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { runPageProof } from '../../kit/device/enginePageProof.ts'

/** The mean light, in display steps, a view the lit wall fills is well above; an empty one is black. */
const LIT = 40

// Two captures start from views held after different frames: a display step on some pixels is what the
// guide says of them (`captures-and-image-checks.md`); a mesh or a mist half shown is far more.
type World = { held: boolean; apart: [pixels: number, step: number]; first: number; later: number }

test('a reference captured right after awaitPages is the one captured a second later, five times in a row', async () => {
  const result = (await runPageProof(
    resolve(import.meta.dirname, 'referenceArrivalPage.ts'),
    'referenceArrival',
  )) as { worlds: World[]; error?: string; errors?: string[] }
  console.log(JSON.stringify(result.worlds))
  assert.equal(result.error, undefined)
  assert.deepEqual(result.errors ?? [], [])
  assert.equal(result.worlds.length, 5)
  for (const [k, { held, apart, first, later }] of result.worlds.entries()) {
    assert.ok(held, `world ${k} held its empty view`)
    assert.ok(later > LIT, `world ${k}: the wall is lit a second later, ${later}`)
    assert.ok(first > LIT, `world ${k}: and right after awaitPages, ${first}`)
    assert.ok(apart[1] <= 1, `world ${k}: ${apart[0]} px apart, at most ${apart[1]} steps`)
  }
})

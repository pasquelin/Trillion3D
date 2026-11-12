// A code-made mesh a running world joins is cut on its one level, drawn, cut on its refined levels,
// joined hidden and handed over to them once the pages its view asks have landed
// (`packages/sdk-browser/src/session/world/seats.ts`, `webgpuSourceAsked`): on the device, no image
// through it loses the mesh nor draws it coarser — eight balls added in one frame, a ball given
// another geometry, static or dynamic (`handOverPage.ts`). Each frame's red pixels are printed with
// the frames of the hand-overs; a play in which none fell proves nothing and fails.
//
//   node bench/dawn/proofs.ts tests/gpu/world/hand-over.gpu.ts
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import {
  assertSoundProof,
  runPageProof,
  type PageProofResult,
} from '../../kit/device/enginePageProof.ts'

type Played = { reds: number[]; handOvers: number[][]; settled: number }

/** Runs `method` of the page. */
const run = async (method: string) => {
  const result = await runPageProof(
    resolve(import.meta.dirname, 'handOverPage.ts'),
    'handOver',
    method,
  )
  assertSoundProof(result)
  type Case = Played & { dynamic: boolean; turning: boolean; prefetched: number }
  return result as PageProofResult & Played & { cases?: Case[] }
}

/**
 * From the first frame that draws them whole — 0.99 of the settled image's red pixels —, every
 * frame keeps 0.99 of them: a mesh lost costs it whole, a ball drawn from its coarsest level a few
 * per cent (a polygon of a few sides inscribed in its outline — a bound read, not measured); a ball
 * drawn at the level its view asks covers its settled pixels within one pixel of its outline. Each
 * mesh was handed over `least` times at least, every time past that first frame: inside the play.
 * Returns that first frame.
 */
function assertPlayed(
  t: TestContext,
  { reds, handOvers, settled }: Played,
  name: string,
  least: number,
) {
  t.diagnostic(`${name}: settled ${settled}, hand-overs ${JSON.stringify(handOvers)}, reds ${reds}`)
  const first = reds.findIndex((red) => red >= 0.99 * settled)
  assert.ok(settled > 0 && first >= 0, `${name}: never drawn whole (${reds}; settled ${settled})`)
  reds.forEach((red, at) =>
    assert.ok(
      at < first || red >= 0.99 * settled,
      `${name}: frame ${at} drew ${red} of ${settled}`,
    ),
  )
  for (const frames of handOvers) {
    assert.ok(
      frames.length >= least,
      `${name}: handed over at [${frames}]: the play proves nothing`,
    )
    assert.ok(frames[0]! > first, `${name}: handed over at [${frames}], drawn whole from ${first}`)
  }
  return first
}

test('eight balls added in one frame are drawn in every frame through their hand-overs', async (t) => {
  assertPlayed(t, await run('runBurst'), 'a burst of eight', 1)
})

/**
 * A ball given another geometry, the camera still, is handed over on the pages the camera asks of
 * its row; the camera moving, on every page of its source, those missing prefetched (`pagesOf`,
 * `packages/sdk-browser/src/placement/append/webgpuAppend.ts`): a prefetch played on the device,
 * which the moving case must make. The pages each case prefetched are printed.
 */
test('a ball given another geometry, static or dynamic, is drawn in every frame through its hand-overs', async (t) => {
  for (const played of (await run('runRegeometry')).cases!) {
    const name = `static to ${played.dynamic ? 'dynamic' : 'static'}${played.turning ? ', the camera moving' : ''}`
    t.diagnostic(`${name}: prefetched ${played.prefetched}`)
    // Drawn before the change: whole from its first frame on.
    assert.equal(assertPlayed(t, played, name, played.dynamic ? 1 : 2), 0, `${name}: frame 0`)
    if (played.turning) assert.ok(played.prefetched > 0, `${name}: nothing prefetched`)
  }
})

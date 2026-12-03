// A code-made mesh a running world joins is cut once, with its levels, and joined once; a mesh given
// another geometry has its new row joined hidden and handed over to it once the pages its view asks
// have landed (`packages/sdk-browser/src/session/world/seats.ts`, `webgpuSourceAsked`): on the
// device, no image through it loses the mesh, draws part of it, nor draws a row coarser at its swap
// than once its pages land — eight balls added in one frame, a ball given another geometry, static
// or dynamic (`handOverPage.ts`). The balls are painted unlit, so each frame's red pixels are what it drew of
// them; they are printed with the frames of the hand-overs and judged by `handOverJudge.ts`: every
// frame between two hand-overs draws what the last of them draws, the rows drawn last the settled
// image, and each mesh ends the play on the row the settled world draws it from.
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
import { brokenRule, endedAwry, firstWhole, lostAfterWhole, type Played } from './handOverJudge.ts'

/** What the page gives of a play (`handOverPage.ts`); a burst's, whether each mesh draws from its
 *  levels as it ends (`levels`). */
type Page = Played & { refinedAt: number[][]; ended: boolean[]; levels?: boolean[] }

/** Runs `method` of the page. */
const run = async (method: string) => {
  const result = await runPageProof(
    resolve(import.meta.dirname, 'handOverPage.ts'),
    'handOver',
    method,
  )
  assertSoundProof(result)
  type Case = Page & { dynamic: boolean; turning: boolean; prefetched: number }
  return result as PageProofResult & Page & { cases?: Case[] }
}

/** The pixels a mesh may gain or lose at its edges from one frame to the next under a camera nudged
 *  by a micrometre at each: some 3e-5 of a pixel, a pixel centre lying on an edge falling on either
 *  side — a pixel or two. None under a still camera, whose frames draw one cut. */
const NUDGED = 2

/**
 * `played` holds the hand-over's rule (`brokenRule`) — `slack` the pixels its camera's nudges may
 * move —, and each mesh was handed over inside the play to the row the settled world draws it from:
 * a row cut with its levels where `levels` (`endedAwry`). Returns the first frame that draws them whole.
 */
function assertPlayed(t: TestContext, played: Page, name: string, slack: number, levels: boolean) {
  const { settled, handOvers, refinedAt, reds } = played
  t.diagnostic(
    `${name}: settled ${settled}, hand-overs ${JSON.stringify(handOvers)}, to levels ${JSON.stringify(refinedAt)}, reds ${reds}`,
  )
  const broken = brokenRule(played, slack)
  assert.equal(broken, undefined, `${name}: ${broken}`)
  handOvers.forEach((frames, k) => {
    const awry = endedAwry(
      { handOvers: frames, refinedAt: refinedAt[k], ended: played.ended[k] },
      0,
      levels,
    )
    assert.equal(awry, undefined, `${name}: mesh ${k} ${awry}`)
  })
  return firstWhole(played)
}

// Each ball is cut once with its levels and joins once: no hand-over, and no frame loses a ball once
// they are drawn whole (`lostAfterWhole`). Where each was cut on one level first, it was handed over
// to its refined levels (#1606).
test('eight balls added in one frame are drawn in every frame, each joined once on its levels', async (t) => {
  const played = await run('runBurst')
  t.diagnostic(`a burst of eight: settled ${played.settled}, reds ${played.reds}`)
  const lost = lostAfterWhole(played)
  assert.equal(lost, undefined, `a burst of eight: ${lost}`)
  assert.deepEqual(
    played.handOvers,
    played.handOvers.map(() => []),
    'joined once: no hand-over',
  )
  assert.deepEqual(
    played.levels,
    played.handOvers.map(() => true),
    'each drawn from its levels',
  )
  assert.ok(played.ended.every(Boolean), 'the settled world draws each from the row it ended on')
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
    const slack = played.turning ? NUDGED * played.meshes : 0
    // Drawn before the change: whole from its first frame on.
    assert.equal(assertPlayed(t, played, name, slack, !played.dynamic), 0, `${name}: frame 0`)
    if (played.turning) assert.ok(played.prefetched > 0, `${name}: nothing prefetched`)
  }
})

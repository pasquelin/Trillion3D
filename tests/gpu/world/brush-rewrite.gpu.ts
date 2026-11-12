// A terrain chunk the editor rewrites during a brush stroke never stops being drawn
// (`brushRewritePage.ts`): declared dynamic as it joins the running world, or once drawn, its
// vertices are written in place; left static, it is cut again and draws from its old pages until
// the new ones are resident (`session/world/seats.ts`, `handOver`). Once drawn, no frame of the
// stroke loses it, and the settled image is a fresh open's — an edit made while its resource is
// cut, or while the session joins it, included (`session/world/dynamic/dynamic.ts`, `make`). Cut
// again ten times, it holds the pages of one cut: each old one leaves the pool once handed over
// (`placement/append/webgpuRelease.ts`), where develop held 51 pages more at each recut.
//
//   node bench/dawn/proofs.ts tests/gpu/world/brush-rewrite.gpu.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import {
  assertSoundProof,
  runPageProof,
  type PageProofResult,
} from '../../kit/device/enginePageProof.ts'
import { assertApart, type Apart } from './appendCases.ts'
import { endedAwry, type MeshPlay } from './handOverJudge.ts'

type Stroked = { reds: number[]; sessions: number; apart: Apart }

/** Runs `method` of the page. */
const run = async (method: string) => {
  const result = await runPageProof(
    resolve(import.meta.dirname, 'brushRewritePage.ts'),
    'brushRewrite',
    method,
  )
  assertSoundProof(result)
  return result as PageProofResult & Stroked & { cases?: (Stroked & { at: number })[] }
}

/** Once the chunk is drawn, every frame draws it whole — a hole of one page shows hundreds of
 *  pixels of floor —, the session never opened again, and the settled image is a fresh open's. */
function assertStroke({ reds, sessions, apart }: Stroked, name: string) {
  const first = reds.findIndex((red) => red > 0)
  assert.ok(first >= 0, `${name}: drawn (${reds})`)
  for (const red of reds.slice(first))
    assert.ok(red >= 0.99 * reds[first], `${name}: a frame lost the chunk (${reds})`)
  assert.equal(sessions, 1, `${name}: the session was never opened again`)
  assertApart(apart)
}

for (const [name, method] of [
  ['declared dynamic as it joins', 'runJoined'],
  ['declared dynamic once drawn', 'runBecomes'],
])
  test(`a chunk ${name} is drawn in every frame of a stroke`, async () => {
    assertStroke(await run(method), name)
  })

test('a chunk left static and cut again is drawn in every frame of a stroke, its last cut drawn from its refined levels inside the play', async (t) => {
  const stroked = (await run('runRecut')) as Stroked & MeshPlay & { refinedAfter: number }
  t.diagnostic(
    `hand-overs at ${stroked.handOvers}, to refined levels at ${stroked.refinedAt}, reds ${stroked.reds}`,
  )
  assertStroke(stroked, 'left static and cut again')
  // The play draws on past the last dab until its last cut's refined levels draw it — on its one
  // level first, or straight where both drew at one step (`seats.ts`, `handOver`: the newest row
  // that draws) — and as many frames again: none of them may lose the chunk, and the settled world
  // draws it from that row.
  const awry = endedAwry(stroked, stroked.refinedAfter, true)
  assert.equal(awry, undefined, `left static and cut again: ${awry}`)
})

test('a chunk edited once as it joins draws the edit', async () => {
  for (const stroked of (await run('runEditedOnce')).cases!)
    assertStroke(stroked, `edited ${stroked.at} frames after it joined`)
})

test('a chunk cut again ten times holds the pages of one cut', async () => {
  const { resident, reds, sessions } = (await run('runRecutsHeld')) as unknown as {
    resident: number[]
    reds: number[]
    sessions: number
  }
  console.log(JSON.stringify({ resident, reds }))
  assert.equal(sessions, 1)
  assert.ok(
    reds.every((red) => red >= 0.99 * reds[0]),
    `drawn whole: ${reds}`,
  )
  // Once its first recut settled, the pages it holds stay those of one cut, whatever the recuts.
  const [first] = resident
  assert.ok(first > 0)
  for (const held of resident) assert.ok(held <= first + 2, `resident pages: ${resident}`)
})

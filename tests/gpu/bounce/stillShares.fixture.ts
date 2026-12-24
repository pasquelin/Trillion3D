// What `still-shares.gpu.ts` and `still-shares-guided.gpu.ts` judge alike: the runs of `stillSharesPage.ts` beside its reference.
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { type PageProofResult, soundPageProof } from '../../kit/device/enginePageProof.ts'
import type { StillShares } from './stillSharesPage.ts'

/** The bounds, set before the first run: the mean light within 8 % of the exact mode's (`reference`), the grain at most twice that with both shares off, and
 *  the light of the last frames within 3 % of the first ones': a light that feeds on itself goes on rising. */
const LIGHT = 0.08
const GRAIN = 2
const DRIFT = 0.03

/** Runs the page's \`method\` and asserts each share keeps its bounds; every one that leaves them is named, with its numbers. Beside that
 *  mode, the light with both shares off is printed, not judged: it is the image as it is. */
export async function assertStillShares(method: string) {
  const { runs } = (await soundPageProof(
    resolve(import.meta.dirname, 'stillSharesPage.ts'),
    'stillShares',
    method,
  )) as PageProofResult & StillShares
  const { reference, off, ...shares } = runs
  const beside = (light: number, of: number) => Number((light / of - 1).toFixed(4))
  const left: string[] = []
  for (const [name, { held, frames, light, grain, halves }] of Object.entries(runs)) {
    assert.ok(held, name)
    assert.equal(frames, off!.frames, name)
    const read = {
      light: beside(light, reference!.light),
      besideOff: beside(light, off!.light),
      grain: grain / off!.grain,
      drift: beside(halves[1]!, halves[0]!),
    }
    console.log(name, JSON.stringify({ measured: light, ...read }))
    if (!(name in shares)) continue
    if (Math.abs(read.light) >= LIGHT) left.push(`${name}: light ${read.light}`)
    if (read.grain >= GRAIN) left.push(`${name}: grain ${read.grain}`)
    if (Math.abs(read.drift) >= DRIFT) left.push(`${name}: drift ${read.drift}`)
  }
  assert.ok(off!.light > 0 && off!.grain > 0, 'a wall lit by the bounce, with a grain')
  assert.equal(Object.keys(shares).length, 2)
  assert.deepEqual(left, [], 'every share within its bounds')
}

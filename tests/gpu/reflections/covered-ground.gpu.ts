// Sunlit ground covered with small things holds the sun's light in a mirror, near and far (#1868, `coveredGroundPage.ts`): a thing too small on
// the screen to hold an imprint was given the sky's light alone, never the sun's, and far ground was almost black in a mirror.
//
//   node bench/dawn/proofs.ts tests/gpu/reflections/covered-ground.gpu.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { runPageOnDawn } from '../../kit/device/onDawn.ts'

/** The most the ground in the mirror may lie from the ground the eye behind it sees, as a share of its level on the screen. */
const BOUND = 0.1
/** The least level of a ground the sun lights, of 255. */
const LIT = 60

test('the ground in a mirror is lit as the eye behind the mirror sees it, near and far', async () => {
  const { mirror, eye } = await runPageOnDawn(
    resolve(import.meta.dirname, 'coveredGroundPage.ts'),
    'coveredGround',
    (page: typeof import('./coveredGroundPage.ts')) => page.run(),
    undefined,
  )
  console.log(JSON.stringify({ mirror, eye }))
  for (const part of ['near', 'far'] as const) {
    assert.ok(eye[part] > LIT, `${part}: the sun lights the ground, ${eye[part]}`)
    assert.ok(
      Math.abs(mirror[part] - eye[part]) <= BOUND * eye[part],
      `${part}: ${mirror[part]} in the mirror, ${eye[part]} seen`,
    )
  }
})
